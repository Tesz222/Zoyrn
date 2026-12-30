use crate::db::{new_id, now_iso};
use crate::error::{Result, SloganError};
use crate::files;
use crate::paths::{normalize_posix_rel_path, resolve_under_root};
use regex::Regex;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionGroupView {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub members: Vec<VersionMemberView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionMemberView {
    pub id: String,
    pub file_ref_id: String,
    pub rel_path: String,
    pub version_label: String,
    pub is_final: bool,
}

fn extract_version_stem(rel_path: &str) -> (String, String) {
    let (dir, filename) = match rel_path.rsplit_once('/') {
        Some((d, f)) => (d, f),
        None => ("", rel_path),
    };
    let (base, ext) = match filename.rsplit_once('.') {
        Some((b, e)) => (b, format!(".{e}")),
        None => (filename, String::new()),
    };
    let re = Regex::new(
        r"(?i)(?:[_\-\s]+(?:v\d+(?:\.\d+)*|rev[_\-]?[a-z0-9]+|\d{6,8}|final|draft|ok|定稿|初稿|修改稿)|\s*\(\d+\))+$",
    )
    .unwrap();
    if let Some(m) = re.find(base) {
        let stem = &base[..m.start()];
        let label = m.as_str().trim_start_matches(['_', '-', ' ']).to_string();
        let key = if dir.is_empty() {
            format!("{stem}{ext}")
        } else {
            format!("{dir}/{stem}{ext}")
        };
        (key, label)
    } else {
        (rel_path.to_string(), "base".into())
    }
}

pub fn auto_group_versions(conn: &Connection, project_id: &str) -> Result<Vec<VersionGroupView>> {
    let all_files = files::list_file_refs(conn, project_id)?;
    let mut buckets: BTreeMap<String, Vec<(files::FileRef, String)>> = BTreeMap::new();
    for f in all_files.into_iter().filter(|f| !f.is_dir) {
        let (key, label) = extract_version_stem(&f.rel_path);
        buckets.entry(key).or_default().push((f, label));
    }

    let now = now_iso();
    let mut results = Vec::new();
    for (group_name, items) in buckets {
        if items.len() < 2 {
            continue;
        }
        let group_id: String = match conn.query_row(
            "SELECT id FROM version_groups WHERE project_id=?1 AND name=?2 AND deleted_at IS NULL",
            params![project_id, group_name],
            |r| r.get(0),
        ) {
            Ok(id) => id,
            Err(_) => {
                let id = new_id();
                conn.execute(
                    "INSERT INTO version_groups (id, project_id, name, created_at, updated_at) VALUES (?1,?2,?3,?4,?4)",
                    params![id, project_id, group_name, now],
                )?;
                id
            }
        };

        let mut members = Vec::new();
        for (idx, (f, label)) in items.into_iter().enumerate() {
            let member_id: String = match conn.query_row(
                "SELECT id FROM version_members WHERE group_id=?1 AND file_ref_id=?2 AND deleted_at IS NULL",
                params![group_id, f.id],
                |r| r.get(0),
            ) {
                Ok(mid) => mid,
                Err(_) => {
                    let mid = new_id();
                    conn.execute(
                        "INSERT INTO version_members (id, group_id, file_ref_id, version_label, is_final, sort_order, created_at) VALUES (?1,?2,?3,?4,0,?5,?6)",
                        params![mid, group_id, f.id, label, idx as f64, now],
                    )?;
                    mid
                }
            };
            let is_final: i64 = conn.query_row(
                "SELECT is_final FROM version_members WHERE id=?1",
                [&member_id],
                |r| r.get(0),
            )?;
            members.push(VersionMemberView {
                id: member_id,
                file_ref_id: f.id,
                rel_path: f.rel_path,
                version_label: label,
                is_final: is_final != 0,
            });
        }
        results.push(VersionGroupView {
            id: group_id,
            project_id: project_id.into(),
            name: group_name,
            members,
        });
    }
    Ok(results)
}

pub fn set_version_final(conn: &Connection, group_id: &str, file_ref_id: &str) -> Result<()> {
    conn.execute(
        "UPDATE version_members SET is_final = 0 WHERE group_id = ?1 AND deleted_at IS NULL",
        [group_id],
    )?;
    let affected = conn.execute(
        "UPDATE version_members SET is_final = 1 WHERE group_id = ?1 AND file_ref_id = ?2 AND deleted_at IS NULL",
        params![group_id, file_ref_id],
    )?;
    if affected == 0 {
        return Err(SloganError::NotFound(format!(
            "version member {file_ref_id} in group {group_id}"
        )));
    }
    files::set_file_meta(conn, file_ref_id, Some("frozen"), None, None, None)?;
    Ok(())
}

pub fn rename_file_ref(
    conn: &Connection,
    file_ref_id: &str,
    new_name: &str,
    sync_disk: bool,
    bound_root: Option<&Path>,
) -> Result<()> {
    let trimmed = new_name.trim();
    if trimmed.is_empty() || trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains("..") {
        return Err(SloganError::Invalid(format!("invalid new_name: {new_name}")));
    }
    if !sync_disk {
        files::set_file_meta(conn, file_ref_id, None, None, Some(trimmed), None)?;
        return Ok(());
    }

    let root = bound_root.ok_or_else(|| {
        SloganError::Invalid("sync_disk=true requires bound_root path".into())
    })?;
    let f = files::get_file_ref(conn, file_ref_id)?;
    let old_abs = resolve_under_root(root, &f.rel_path)?;
    let new_rel = match f.rel_path.rsplit_once('/') {
        Some((dir, _)) => normalize_posix_rel_path(&format!("{dir}/{trimmed}"))?,
        None => normalize_posix_rel_path(trimmed)?,
    };
    let new_abs = resolve_under_root(root, &new_rel)?;
    if new_abs.exists() {
        return Err(SloganError::Invalid(format!(
            "target file already exists on disk: {}",
            new_abs.display()
        )));
    }
    std::fs::rename(&old_abs, &new_abs)?;
    conn.execute(
        "UPDATE file_refs SET rel_path=?1, updated_at=?2 WHERE id=?3",
        params![new_rel, now_iso(), file_ref_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, files, projects};
    use tempfile::tempdir;

    #[test]
    fn test_auto_group_versions_and_mark_final_and_tamper() {
        let conn = db::open_in_memory().unwrap();
        let d = tempdir().unwrap();
        let p = projects::create_project(
            &conn,
            &projects::CreateProjectInput {
                code: "P3".into(),
                name: "Ver".into(),
                description: "".into(),
                archetype: "general_rd".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let r = projects::add_project_root(&conn, &p.id, "main", true, "m1", d.path()).unwrap();
        let _f1 = files::upsert_file_ref(
            &conn,
            &p.id,
            &r.id,
            "report/design_v1.md",
            false,
            10,
            None,
            Some("h1"),
        )
        .unwrap();
        let _f2 = files::upsert_file_ref(
            &conn,
            &p.id,
            &r.id,
            "report/design_v2.md",
            false,
            12,
            None,
            Some("h2"),
        )
        .unwrap();
        let f3 = files::upsert_file_ref(
            &conn,
            &p.id,
            &r.id,
            "report/design_final.md",
            false,
            15,
            None,
            Some("h3"),
        )
        .unwrap();

        let groups = auto_group_versions(&conn, &p.id).unwrap();
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].members.len(), 3);

        set_version_final(&conn, &groups[0].id, &f3.id).unwrap();
        let f3_after = files::upsert_file_ref(
            &conn,
            &p.id,
            &r.id,
            "report/design_final.md",
            false,
            20,
            None,
            Some("h3_modified"),
        )
        .unwrap();
        assert!(f3_after.frozen_tampered);
    }

    #[test]
    fn test_rename_alias_only_leaves_disk_untouched() {
        let conn = db::open_in_memory().unwrap();
        let d = tempdir().unwrap();
        let disk_file = d.path().join("orig.md");
        std::fs::write(&disk_file, "data").unwrap();
        let p = projects::create_project(
            &conn,
            &projects::CreateProjectInput {
                code: "P4".into(),
                name: "Ren".into(),
                description: "".into(),
                archetype: "general_rd".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let r = projects::add_project_root(&conn, &p.id, "main", true, "m1", d.path()).unwrap();
        let f = files::upsert_file_ref(&conn, &p.id, &r.id, "orig.md", false, 4, None, None).unwrap();

        rename_file_ref(&conn, &f.id, "主设计报告", false, Some(d.path())).unwrap();
        assert!(disk_file.exists());
    }
}
