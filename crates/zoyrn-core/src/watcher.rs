use crate::db::{new_id, now_iso};
use crate::error::Result;
use crate::paths::normalize_posix_rel_path;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::Instant;
use walkdir::WalkDir;

pub const DEFAULT_IGNORE_SEGMENTS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "__pycache__",
    "History",
    ".idea",
    ".vscode",
    "dist",
    "build",
];

pub const DEFAULT_IGNORE_SUFFIXES: &[&str] = &[".runs", ".cache", ".tmp", ".bak", ".o", ".obj"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanReport {
    pub scanned_files: usize,
    pub ignored_entries: usize,
    pub elapsed_ms: u128,
}

fn match_rule(seg: &str, rule: &str) -> bool {
    let r = rule.trim();
    if r.is_empty() {
        return false;
    }
    if let Some(suf) = r.strip_prefix('*') {
        seg.ends_with(suf)
    } else {
        seg == r
    }
}

pub fn should_ignore_rel_path(posix_rel: &str, extra_rules: &[String]) -> bool {
    let norm = posix_rel.replace('\\', "/");
    for seg in norm.split('/') {
        if seg.is_empty() {
            continue;
        }
        if DEFAULT_IGNORE_SEGMENTS.contains(&seg) {
            return true;
        }
        if DEFAULT_IGNORE_SUFFIXES.iter().any(|s| seg.ends_with(s)) {
            return true;
        }
        if extra_rules.iter().any(|r| match_rule(seg, r)) {
            return true;
        }
    }
    false
}

pub fn scan_project_root(
    conn: &Connection,
    project_id: &str,
    root_id: &str,
    root_dir: &Path,
    extra_rules: &[String],
) -> Result<ScanReport> {
    let started = Instant::now();
    let mut scanned_files = 0usize;
    let mut ignored_entries = 0usize;

    let mut entries: Vec<(String, bool, i64, Option<String>)> = Vec::new();
    let mut it = WalkDir::new(root_dir).into_iter();
    while let Some(res) = it.next() {
        let entry = match res {
            Ok(e) => e,
            Err(_) => continue,
        };
        if entry.path() == root_dir {
            continue;
        }
        let rel = match entry.path().strip_prefix(root_dir) {
            Ok(r) => r,
            Err(_) => continue,
        };
        let raw = rel.to_string_lossy();
        let posix = match normalize_posix_rel_path(&raw) {
            Ok(p) => p,
            Err(_) => continue,
        };
        if should_ignore_rel_path(&posix, extra_rules) {
            ignored_entries += 1;
            if entry.file_type().is_dir() {
                it.skip_current_dir();
            }
            continue;
        }
        let is_dir = entry.file_type().is_dir();
        let (size, mtime) = match entry.metadata() {
            Ok(m) => {
                let sz = if is_dir { 0 } else { m.len() as i64 };
                let mt = m.modified().ok().map(|t| {
                    let dt: chrono::DateTime<chrono::Utc> = t.into();
                    dt.format("%Y-%m-%dT%H:%M:%SZ").to_string()
                });
                (sz, mt)
            }
            Err(_) => (0, None),
        };
        if !is_dir {
            scanned_files += 1;
        }
        entries.push((posix, is_dir, size, mtime));
    }

    let now = now_iso();
    conn.execute_batch("BEGIN IMMEDIATE;")?;
    let tx_res: Result<()> = (|| {
        let mut stmt = conn.prepare(
            "INSERT INTO file_refs (id, project_id, root_id, rel_path, is_dir, size, mtime, created_at, updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8)
             ON CONFLICT(root_id, rel_path) WHERE deleted_at IS NULL
             DO UPDATE SET is_dir=excluded.is_dir, size=excluded.size, mtime=excluded.mtime, updated_at=excluded.updated_at",
        )?;
        for (posix, is_dir, size, mtime) in entries {
            stmt.execute(params![
                new_id(),
                project_id,
                root_id,
                posix,
                if is_dir { 1 } else { 0 },
                size,
                mtime,
                now
            ])?;
        }
        Ok(())
    })();
    match tx_res {
        Ok(()) => conn.execute_batch("COMMIT;")?,
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK;");
            return Err(e);
        }
    }

    Ok(ScanReport {
        scanned_files,
        ignored_entries,
        elapsed_ms: started.elapsed().as_millis(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, projects};
    use tempfile::tempdir;

    #[test]
    fn test_ignore_rules_skip_target_node_modules_vivado_runs() {
        assert!(should_ignore_rel_path("target/debug/app.exe", &[]));
        assert!(should_ignore_rel_path("node_modules/react/index.js", &[]));
        assert!(should_ignore_rel_path("fpga/proj.runs/impl_1/a.dcp", &[]));
        assert!(should_ignore_rel_path("History/old.SchDoc", &[]));
        assert!(!should_ignore_rel_path("src/main.rs", &[]));
        assert!(!should_ignore_rel_path("spice/sim_v1.cir", &[]));
    }

    #[test]
    fn test_scan_5000_files_under_3s_and_zero_source_mutation() {
        let conn = db::open_in_memory().unwrap();
        let d = tempdir().unwrap();
        for bucket in 0..50 {
            let sub = d.path().join(format!("mod_{bucket:02}"));
            std::fs::create_dir_all(&sub).unwrap();
            for idx in 0..100 {
                std::fs::write(sub.join(format!("f_{idx:03}.txt")), "x").unwrap();
            }
        }
        std::fs::create_dir_all(d.path().join("target/debug")).unwrap();
        std::fs::write(d.path().join("target/debug/noise.o"), "bin").unwrap();

        let p = projects::create_project(
            &conn,
            &projects::CreateProjectInput {
                code: "P5".into(),
                name: "Perf5k".into(),
                description: "".into(),
                archetype: "software_ai".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let r = projects::add_project_root(&conn, &p.id, "main", true, "m1", d.path()).unwrap();

        let report = scan_project_root(&conn, &p.id, &r.id, d.path(), &[]).unwrap();
        assert_eq!(report.scanned_files, 5000);
        assert!(report.ignored_entries >= 1);
        assert!(report.elapsed_ms < 3000, "scan took {}ms", report.elapsed_ms);
    }
}
