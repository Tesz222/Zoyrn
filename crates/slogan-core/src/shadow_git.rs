use crate::db::{new_id, now_iso, upsert_search_index};
use crate::error::{Result, SloganError};
use crate::files;
use crate::paths::{normalize_posix_rel_path, resolve_under_root};
use crate::watcher::should_ignore_rel_path;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use similar::TextDiff;
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShadowBkStatus {
    pub bk_dir: String,
    pub git_initialized: bool,
    pub synced_git_files: usize,
    pub manifest_large_files: usize,
    pub last_commit_hash: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LargeFileManifestEntry {
    pub rel_path: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub updated_at: String,
    pub last_change_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct LargeFileManifest {
    pub schema: u32,
    pub files: BTreeMap<String, LargeFileManifestEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChangeQueueItem {
    pub id: String,
    pub project_id: String,
    pub file_ref_id: String,
    pub rel_path: String,
    pub diff_preview: String,
    pub size_bytes: i64,
    pub is_large_binary: bool,
    pub status: String,
    pub detected_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChangeLogItem {
    pub id: String,
    pub project_id: String,
    pub file_ref_id: String,
    pub summary: String,
    pub diff_excerpt: String,
    pub bk_commit_hash: Option<String>,
    pub source: String,
    pub created_at: String,
}

fn sanitize_dir_name(name: &str) -> String {
    let base: String = name
        .trim()
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let stripped = base.trim_end_matches("_bk").trim_matches('_');
    if stripped.is_empty() {
        "project".into()
    } else {
        stripped.into()
    }
}

pub fn compute_sha256(path: &Path) -> Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

/// Compute enforced `<sanitized_name>_bk` directory and reject nesting inside source root.
pub fn resolve_bk_dir(
    project_name: &str,
    source_root: &Path,
    bk_root_override: Option<&Path>,
) -> Result<PathBuf> {
    let canon_src = std::fs::canonicalize(source_root)?;
    let base_dir = match bk_root_override {
        Some(p) => {
            if !p.exists() {
                std::fs::create_dir_all(p)?;
            }
            std::fs::canonicalize(p)?
        }
        None => canon_src
            .parent()
            .ok_or_else(|| SloganError::Invalid("source_root has no parent directory".into()))?
            .to_path_buf(),
    };

    if base_dir == canon_src || base_dir.starts_with(&canon_src) {
        return Err(SloganError::Security(
            "shadow backup root cannot be inside the source project directory".into(),
        ));
    }

    let bk_name = format!("{}_bk", sanitize_dir_name(project_name));
    let bk_dir = base_dir.join(bk_name);
    if bk_dir == canon_src || bk_dir.starts_with(&canon_src) {
        return Err(SloganError::Security(
            "shadow backup directory cannot be nested inside source project".into(),
        ));
    }
    Ok(bk_dir)
}

fn run_git(bk_dir: &Path, args: &[&str]) -> Result<String> {
    let mut cmd = Command::new("git");
    cmd.args(args).current_dir(bk_dir);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let output = cmd
        .output()
        .map_err(|e| SloganError::Git(format!("failed to invoke git: {e}")))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(SloganError::Git(format!(
            "git {:?} failed: {}",
            args,
            stderr.trim()
        )));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn ensure_git_repo(bk_dir: &Path) -> Result<()> {
    std::fs::create_dir_all(bk_dir)?;
    if !bk_dir.join(".git").exists() {
        run_git(bk_dir, &["init"])?;
        run_git(bk_dir, &["config", "user.name", "Slogan"])?;
        run_git(bk_dir, &["config", "user.email", "slogan@local"])?;
        run_git(bk_dir, &["config", "core.quotepath", "false"])?;
    }
    Ok(())
}

fn load_manifest(bk_dir: &Path) -> LargeFileManifest {
    let p = bk_dir.join(".slogan-manifest.json");
    if let Ok(raw) = std::fs::read_to_string(&p) {
        if let Ok(m) = serde_json::from_str::<LargeFileManifest>(&raw) {
            return m;
        }
    }
    LargeFileManifest {
        schema: 1,
        files: BTreeMap::new(),
    }
}

fn save_manifest(bk_dir: &Path, manifest: &LargeFileManifest) -> Result<()> {
    let p = bk_dir.join(".slogan-manifest.json");
    let json = serde_json::to_string_pretty(manifest).map_err(|e| SloganError::Invalid(e.to_string()))?;
    std::fs::write(p, json)?;
    Ok(())
}

fn commit_if_dirty(bk_dir: &Path, message: &str) -> Result<Option<String>> {
    run_git(bk_dir, &["add", "-A"])?;
    let status = run_git(bk_dir, &["status", "--porcelain"])?;
    if status.is_empty() {
        return Ok(run_git(bk_dir, &["rev-parse", "--short", "HEAD"]).ok());
    }
    run_git(bk_dir, &["commit", "-m", message])?;
    Ok(run_git(bk_dir, &["rev-parse", "--short", "HEAD"]).ok())
}

pub fn init_and_sync_shadow_bk(
    conn: &Connection,
    project_id: &str,
    source_root: &Path,
    root_alias: &str,
    bk_root_override: Option<&Path>,
    large_file_threshold_bytes: u64,
    commit_message: &str,
) -> Result<ShadowBkStatus> {
    let proj = crate::projects::get_project(conn, project_id)?;
    let bk_dir = resolve_bk_dir(&proj.name, source_root, bk_root_override)?;
    ensure_git_repo(&bk_dir)?;

    let mut manifest = load_manifest(&bk_dir);
    let mut synced_git_files = 0usize;
    let mut manifest_large_files = 0usize;
    let now = now_iso();

    let mut it = WalkDir::new(source_root).into_iter();
    while let Some(res) = it.next() {
        let entry = match res {
            Ok(e) => e,
            Err(_) => continue,
        };
        if entry.path() == source_root {
            continue;
        }
        let rel = match entry.path().strip_prefix(source_root) {
            Ok(r) => r,
            Err(_) => continue,
        };
        let posix = match normalize_posix_rel_path(&rel.to_string_lossy()) {
            Ok(p) => p,
            Err(_) => continue,
        };
        if should_ignore_rel_path(&posix, &[]) {
            if entry.file_type().is_dir() {
                it.skip_current_dir();
            }
            continue;
        }
        if entry.file_type().is_dir() {
            continue;
        }
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        let key = format!("{root_alias}/{posix}");
        if size <= large_file_threshold_bytes {
            let dest = bk_dir.join(root_alias).join(posix.replace('/', std::path::MAIN_SEPARATOR_STR));
            if let Some(parent) = dest.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::copy(entry.path(), &dest)?;
            synced_git_files += 1;
        } else {
            let sha = compute_sha256(entry.path())?;
            manifest.files.insert(
                key.clone(),
                LargeFileManifestEntry {
                    rel_path: key,
                    size_bytes: size,
                    sha256: sha,
                    updated_at: now.clone(),
                    last_change_note: commit_message.into(),
                },
            );
            manifest_large_files += 1;
        }
    }

    save_manifest(&bk_dir, &manifest)?;
    let commit_hash = commit_if_dirty(&bk_dir, &format!("[Slogan] {commit_message}"))?;

    conn.execute(
        "UPDATE projects SET bk_enabled=1, updated_at=?1 WHERE id=?2",
        params![now_iso(), project_id],
    )?;

    Ok(ShadowBkStatus {
        bk_dir: bk_dir.to_string_lossy().into_owned(),
        git_initialized: bk_dir.join(".git").exists(),
        synced_git_files,
        manifest_large_files,
        last_commit_hash: commit_hash,
    })
}

pub fn detect_living_file_change(
    conn: &Connection,
    project_id: &str,
    file_ref_id: &str,
    source_root: &Path,
    bk_dir: &Path,
    root_alias: &str,
    large_file_threshold_bytes: u64,
) -> Result<Option<ChangeQueueItem>> {
    let f = files::get_file_ref(conn, file_ref_id)?;
    if f.lifecycle != "living" {
        return Ok(None);
    }
    let abs = resolve_under_root(source_root, &f.rel_path)?;
    let size = std::fs::metadata(&abs)?.len();
    let new_fp = compute_sha256(&abs)?;
    if f.fingerprint.as_deref() == Some(new_fp.as_str()) {
        return Ok(None);
    }

    let is_large = size > large_file_threshold_bytes;
    let diff_preview = if is_large {
        format!("[Large binary {} bytes] sha256={}", size, &new_fp[..12])
    } else {
        let bk_file = bk_dir
            .join(root_alias)
            .join(f.rel_path.replace('/', std::path::MAIN_SEPARATOR_STR));
        let old_text = std::fs::read_to_string(&bk_file).unwrap_or_default();
        let new_text = std::fs::read_to_string(&abs).unwrap_or_default();
        let diff = TextDiff::from_lines(&old_text, &new_text);
        let mut out = String::new();
        for change in diff.iter_all_changes() {
            let sign = match change.tag() {
                similar::ChangeTag::Delete => "-",
                similar::ChangeTag::Insert => "+",
                similar::ChangeTag::Equal => " ",
            };
            if sign != " " {
                out.push_str(sign);
                out.push_str(&change.to_string());
                if out.len() > 8192 {
                    out.push_str("\n...[truncated]");
                    break;
                }
            }
        }
        out
    };

    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO change_queue (id, project_id, file_ref_id, diff_preview, old_fingerprint, new_fingerprint, size_bytes, is_large_binary, status, detected_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'pending',?9,?9)",
        params![
            id,
            project_id,
            file_ref_id,
            diff_preview,
            f.fingerprint,
            new_fp,
            size as i64,
            if is_large { 1 } else { 0 },
            now
        ],
    )?;

    Ok(Some(ChangeQueueItem {
        id,
        project_id: project_id.into(),
        file_ref_id: file_ref_id.into(),
        rel_path: f.rel_path,
        diff_preview,
        size_bytes: size as i64,
        is_large_binary: is_large,
        status: "pending".into(),
        detected_at: now,
    }))
}

#[allow(clippy::too_many_arguments)]
pub fn commit_change_queue_item(
    conn: &Connection,
    queue_id: &str,
    summary: &str,
    source: &str,
    source_root: &Path,
    bk_dir: &Path,
    root_alias: &str,
    large_file_threshold_bytes: u64,
) -> Result<ChangeLogItem> {
    if summary.trim().is_empty() {
        return Err(SloganError::Invalid("change summary cannot be empty".into()));
    }
    let (project_id, file_ref_id, diff_preview, new_fp): (String, String, String, String) = conn
        .query_row(
            "SELECT project_id, file_ref_id, diff_preview, new_fingerprint FROM change_queue WHERE id=?1",
            [queue_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(|_| SloganError::NotFound(format!("change_queue {queue_id}")))?;

    let f = files::get_file_ref(conn, &file_ref_id)?;
    let abs = resolve_under_root(source_root, &f.rel_path)?;
    let size = std::fs::metadata(&abs)?.len();
    ensure_git_repo(bk_dir)?;

    if size <= large_file_threshold_bytes {
        let dest = bk_dir
            .join(root_alias)
            .join(f.rel_path.replace('/', std::path::MAIN_SEPARATOR_STR));
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::copy(&abs, &dest)?;
    } else {
        let mut manifest = load_manifest(bk_dir);
        let key = format!("{root_alias}/{}", f.rel_path);
        manifest.files.insert(
            key.clone(),
            LargeFileManifestEntry {
                rel_path: key,
                size_bytes: size,
                sha256: new_fp.clone(),
                updated_at: now_iso(),
                last_change_note: summary.trim().into(),
            },
        );
        save_manifest(bk_dir, &manifest)?;
    }

    let commit_hash = commit_if_dirty(bk_dir, &format!("[Slogan] {}", summary.trim()))?;
    let log_id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO change_logs (id, project_id, file_ref_id, summary, diff_excerpt, bk_commit_hash, source, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        params![log_id, project_id, file_ref_id, summary.trim(), diff_preview, commit_hash, source, now],
    )?;
    conn.execute(
        "UPDATE change_queue SET status='committed', updated_at=?1 WHERE id=?2",
        params![now, queue_id],
    )?;
    conn.execute(
        "UPDATE file_refs SET fingerprint=?1, updated_at=?2 WHERE id=?3",
        params![new_fp, now, file_ref_id],
    )?;
    upsert_search_index(
        conn,
        "change_log",
        &log_id,
        Some(&project_id),
        &f.rel_path,
        summary.trim(),
    )?;

    Ok(ChangeLogItem {
        id: log_id,
        project_id,
        file_ref_id,
        summary: summary.trim().into(),
        diff_excerpt: diff_preview,
        bk_commit_hash: commit_hash,
        source: source.into(),
        created_at: now,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, files, projects};
    use tempfile::tempdir;

    #[test]
    fn test_bk_enforces_suffix_and_rejects_nested_dir() {
        let base = tempdir().unwrap();
        let src = base.path().join("ABC");
        std::fs::create_dir_all(&src).unwrap();

        let bk = resolve_bk_dir("ABC", &src, None).unwrap();
        assert_eq!(bk.file_name().unwrap().to_string_lossy(), "ABC_bk");

        assert!(resolve_bk_dir("ABC", &src, Some(&src)).is_err());
        let nested = src.join("sub");
        std::fs::create_dir_all(&nested).unwrap();
        assert!(resolve_bk_dir("ABC", &src, Some(&nested)).is_err());
    }

    #[test]
    fn test_tiered_sync_and_change_queue_commit_writes_change_log() {
        let conn = db::open_in_memory().unwrap();
        let base = tempdir().unwrap();
        let src = base.path().join("ABC");
        std::fs::create_dir_all(src.join("report")).unwrap();
        std::fs::write(src.join("report/design.md"), "line1\nline2\n").unwrap();
        std::fs::write(src.join("sim_dump.bin"), vec![0xABu8; 2048]).unwrap();

        let p = projects::create_project(
            &conn,
            &projects::CreateProjectInput {
                code: "ABC".into(),
                name: "ABC".into(),
                description: "".into(),
                archetype: "hardware_fpga".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let r = projects::add_project_root(&conn, &p.id, "main", true, "m1", &src).unwrap();
        let f = files::upsert_file_ref(
            &conn,
            &p.id,
            &r.id,
            "report/design.md",
            false,
            12,
            None,
            Some("init"),
        )
        .unwrap();
        files::set_file_meta(&conn, &f.id, Some("living"), Some("test_report"), None, None).unwrap();

        let status =
            init_and_sync_shadow_bk(&conn, &p.id, &src, "main", None, 1024, "initial sync")
                .unwrap();
        assert!(status.git_initialized);
        assert_eq!(status.synced_git_files, 1);
        assert_eq!(status.manifest_large_files, 1);
        let bk_path = PathBuf::from(&status.bk_dir);
        assert!(bk_path.join(".slogan-manifest.json").exists());
        assert!(!bk_path.join("main/sim_dump.bin").exists());
        assert!(!src.join(".git").exists(), "source dir must stay 100% clean");

        std::fs::write(src.join("report/design.md"), "line1\nline2\nline3_power_ok\n").unwrap();
        let q = detect_living_file_change(&conn, &p.id, &f.id, &src, &bk_path, "main", 1024)
            .unwrap()
            .expect("should enqueue living file change");
        assert!(q.diff_preview.contains("line3_power_ok"));

        let log = commit_change_queue_item(
            &conn,
            &q.id,
            "补充电源上电时序测试结论",
            "manual",
            &src,
            &bk_path,
            "main",
            1024,
        )
        .unwrap();
        assert!(log.bk_commit_hash.is_some());
        assert_eq!(log.summary, "补充电源上电时序测试结论");
    }
}
