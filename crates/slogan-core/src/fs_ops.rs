//! Safe root-jailed physical filesystem operations triggered from the Mindmap canvas.
//!
//! Safety invariants:
//! 1. Every path is normalized via `normalize_posix_rel_path` and jailed under `root_dir` via `resolve_under_root`.
//! 2. Frozen baseline files (and directories containing frozen baselines) refuse move/rename/delete unless explicitly unlocked (`force_frozen = true`).
//! 3. Directory moves cascade-update every descendant's `rel_path` while preserving `file_refs.id`, keeping semantic `file_relations`, aliases, and notes 100% intact.
//! 4. Deletions always move targets to the OS Recycle Bin / Trash (never `rm -rf`) and soft-delete SQLite records with an audit trail in `change_logs`.

use crate::db::{new_id, now_iso, upsert_search_index};
use crate::error::{Result, SloganError};
use crate::files::{get_file_ref, upsert_file_ref, FileRef};
use crate::paths::{normalize_posix_rel_path, resolve_under_root};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MoveResult {
    pub file: FileRef,
    pub cascaded_children: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeleteResult {
    pub deleted_id: String,
    pub rel_path: String,
    pub cascaded_children: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FilePreview {
    pub rel_path: String,
    pub kind: String, // "text" | "image" | "binary"
    pub size_bytes: u64,
    pub truncated: bool,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MigrateReport {
    pub moved_files: usize,
    pub skipped_existing: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScannedLibraryFile {
    pub rel_path: String,
    pub code: String,
    pub title: String,
    pub category: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScannedKnowledgeFile {
    pub rel_path: String,
    pub title: String,
    pub content: String,
}

fn sha256_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

fn record_fs_change_log(
    conn: &Connection,
    project_id: &str,
    file_ref_id: &str,
    summary: &str,
) -> Result<()> {
    conn.execute(
        "INSERT INTO change_logs (id, project_id, file_ref_id, summary, diff_excerpt, source, created_at) VALUES (?1, ?2, ?3, ?4, '', 'manual', ?5)",
        params![new_id(), project_id, file_ref_id, summary, now_iso()],
    )?;
    Ok(())
}

fn has_frozen_descendant(
    conn: &Connection,
    project_id: &str,
    root_id: &str,
    dir_rel: &str,
) -> Result<bool> {
    let prefix = format!("{dir_rel}/%");
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM file_refs WHERE project_id = ?1 AND root_id = ?2 AND deleted_at IS NULL AND lifecycle = 'frozen' AND rel_path LIKE ?3",
        params![project_id, root_id, prefix],
        |r| r.get(0),
    )?;
    Ok(count > 0)
}

/// Create a physical directory under `root_dir` and register it in `file_refs`.
pub fn fs_create_dir(
    conn: &Connection,
    project_id: &str,
    root_id: &str,
    root_dir: &Path,
    raw_rel_path: &str,
) -> Result<FileRef> {
    let rel_path = normalize_posix_rel_path(raw_rel_path)?;
    let abs_path = resolve_under_root(root_dir, &rel_path)?;

    if abs_path.exists() && !abs_path.is_dir() {
        return Err(SloganError::Invalid(format!(
            "目标路径已存在同名文件: {rel_path}"
        )));
    }

    std::fs::create_dir_all(&abs_path)?;
    let now = now_iso();
    let f = upsert_file_ref(
        conn,
        project_id,
        root_id,
        &rel_path,
        true,
        0,
        Some(&now),
        None,
    )?;
    record_fs_change_log(conn, project_id, &f.id, &format!("导图新建文件夹: {rel_path}"))?;
    Ok(f)
}

/// Create a new physical file under `root_dir` (refusing overwrite of existing paths) and register it in `file_refs`.
pub fn fs_create_file(
    conn: &Connection,
    project_id: &str,
    root_id: &str,
    root_dir: &Path,
    raw_rel_path: &str,
    content: &str,
) -> Result<FileRef> {
    let rel_path = normalize_posix_rel_path(raw_rel_path)?;
    let abs_path = resolve_under_root(root_dir, &rel_path)?;

    if abs_path.exists() {
        return Err(SloganError::Invalid(format!(
            "目标路径已存在，已阻止覆盖: {rel_path}"
        )));
    }

    if let Some(parent) = abs_path.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let bytes = content.as_bytes();
    std::fs::write(&abs_path, bytes)?;
    let fp = sha256_bytes(bytes);
    let now = now_iso();

    // Ensure parent folder chain is represented in file_refs if nested
    if let Some((parent_rel, _)) = rel_path.rsplit_once('/') {
        let _ = upsert_file_ref(
            conn,
            project_id,
            root_id,
            parent_rel,
            true,
            0,
            Some(&now),
            None,
        );
    }

    let f = upsert_file_ref(
        conn,
        project_id,
        root_id,
        &rel_path,
        false,
        bytes.len() as i64,
        Some(&now),
        Some(&fp),
    )?;
    record_fs_change_log(conn, project_id, &f.id, &format!("导图新建文件: {rel_path}"))?;
    Ok(f)
}

/// Rename or move a physical file or folder within `root_dir`, preserving `file_refs.id` and cascading descendant paths.
pub fn fs_rename_or_move(
    conn: &Connection,
    project_id: &str,
    root_dir: &Path,
    file_ref_id: &str,
    new_raw_rel_path: &str,
    force_frozen: bool,
) -> Result<MoveResult> {
    let file = get_file_ref(conn, file_ref_id)?;
    if file.project_id != project_id {
        return Err(SloganError::Invalid("文件不属于当前项目".into()));
    }

    if !force_frozen {
        if file.lifecycle == "frozen" {
            return Err(SloganError::Invalid(
                "定稿基线文件已锁定，禁止直接移动或重命名，请先解除定稿锁定".into(),
            ));
        }
        if file.is_dir && has_frozen_descendant(conn, project_id, &file.root_id, &file.rel_path)? {
            return Err(SloganError::Invalid(
                "该文件夹包含定稿基线文件，禁止直接移动或重命名，请先解除定稿锁定".into(),
            ));
        }
    }

    let new_rel = normalize_posix_rel_path(new_raw_rel_path)?;
    if new_rel == file.rel_path {
        return Ok(MoveResult {
            file,
            cascaded_children: 0,
        });
    }

    if file.is_dir && new_rel.starts_with(&format!("{}/", file.rel_path)) {
        return Err(SloganError::Invalid(
            "不能将文件夹移动到自身子目录内".into(),
        ));
    }

    let old_abs = resolve_under_root(root_dir, &file.rel_path)?;
    let new_abs = resolve_under_root(root_dir, &new_rel)?;

    if !old_abs.exists() {
        return Err(SloganError::NotFound(format!(
            "磁盘路径不存在: {}",
            file.rel_path
        )));
    }
    let case_only_rename = file.rel_path.eq_ignore_ascii_case(&new_rel);
    if new_abs.exists() && !case_only_rename {
        return Err(SloganError::Invalid(format!(
            "目标路径已存在，无法覆盖: {new_rel}"
        )));
    }

    if let Some(parent) = new_abs.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::rename(&old_abs, &new_abs)?;

    let now = now_iso();
    conn.execute(
        "UPDATE file_refs SET rel_path = ?1, updated_at = ?2 WHERE id = ?3",
        params![new_rel, now, file.id],
    )?;

    let mut cascaded_children = 0usize;
    if file.is_dir {
        let old_prefix = format!("{}/", file.rel_path);
        let like_pattern = format!("{old_prefix}%");
        let mut stmt = conn.prepare(
            "SELECT id, rel_path, display_alias FROM file_refs WHERE project_id = ?1 AND root_id = ?2 AND deleted_at IS NULL AND rel_path LIKE ?3",
        )?;
        let children: Vec<(String, String, Option<String>)> = stmt
            .query_map(params![project_id, file.root_id, like_pattern], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        drop(stmt);

        for (cid, crel, calias) in children {
            if let Some(rest) = crel.strip_prefix(&old_prefix) {
                let updated_child_rel = format!("{new_rel}/{rest}");
                conn.execute(
                    "UPDATE file_refs SET rel_path = ?1, updated_at = ?2 WHERE id = ?3",
                    params![updated_child_rel, now, cid],
                )?;
                let title = calias.as_deref().unwrap_or(&updated_child_rel);
                upsert_search_index(conn, "file", &cid, Some(project_id), title, &updated_child_rel)?;
                cascaded_children += 1;
            }
        }
    }

    let updated = get_file_ref(conn, &file.id)?;
    let title = updated.display_alias.as_deref().unwrap_or(&updated.rel_path);
    upsert_search_index(
        conn,
        "file",
        &updated.id,
        Some(project_id),
        title,
        &updated.rel_path,
    )?;
    record_fs_change_log(
        conn,
        project_id,
        &updated.id,
        &format!("导图移动/重命名: {} -> {}", file.rel_path, new_rel),
    )?;

    Ok(MoveResult {
        file: updated,
        cascaded_children,
    })
}

/// Move a physical file or folder to the OS Recycle Bin / Trash and soft-delete SQLite records.
pub fn fs_delete_to_trash(
    conn: &Connection,
    project_id: &str,
    root_dir: &Path,
    file_ref_id: &str,
    force_frozen: bool,
) -> Result<DeleteResult> {
    fs_delete_with_handler(conn, project_id, root_dir, file_ref_id, force_frozen, |p| {
        trash::delete(p).map_err(|e| SloganError::Invalid(format!("移入系统回收站失败: {e}")))
    })
}

pub(crate) fn fs_delete_with_handler<F>(
    conn: &Connection,
    project_id: &str,
    root_dir: &Path,
    file_ref_id: &str,
    force_frozen: bool,
    trash_fn: F,
) -> Result<DeleteResult>
where
    F: FnOnce(&Path) -> Result<()>,
{
    let file = get_file_ref(conn, file_ref_id)?;
    if file.project_id != project_id {
        return Err(SloganError::Invalid("文件不属于当前项目".into()));
    }

    if !force_frozen {
        if file.lifecycle == "frozen" {
            return Err(SloganError::Invalid(
                "定稿基线文件已锁定，禁止删除，请先解除定稿锁定".into(),
            ));
        }
        if file.is_dir && has_frozen_descendant(conn, project_id, &file.root_id, &file.rel_path)? {
            return Err(SloganError::Invalid(
                "该文件夹包含定稿基线文件，禁止删除，请先解除定稿锁定".into(),
            ));
        }
    }

    let abs_path = resolve_under_root(root_dir, &file.rel_path)?;
    if abs_path.exists() {
        trash_fn(&abs_path)?;
    }

    let now = now_iso();
    conn.execute(
        "UPDATE file_refs SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
        params![now, file.id],
    )?;

    let mut cascaded_children = 0usize;
    if file.is_dir {
        let like_pattern = format!("{}/%", file.rel_path);
        cascaded_children = conn.execute(
            "UPDATE file_refs SET deleted_at = ?1, updated_at = ?1 WHERE project_id = ?2 AND root_id = ?3 AND deleted_at IS NULL AND rel_path LIKE ?4",
            params![now, project_id, file.root_id, like_pattern],
        )?;
    }

    record_fs_change_log(
        conn,
        project_id,
        &file.id,
        &format!("导图移入回收站: {}", file.rel_path),
    )?;

    Ok(DeleteResult {
        deleted_id: file.id,
        rel_path: file.rel_path,
        cascaded_children,
    })
}

/// Safely read a bounded text/image/binary preview strictly within `root_dir`.
pub fn fs_read_preview(
    root_dir: &Path,
    raw_rel_path: &str,
    max_bytes: usize,
) -> Result<FilePreview> {
    let rel_path = normalize_posix_rel_path(raw_rel_path)?;
    let abs_path = resolve_under_root(root_dir, &rel_path)?;
    if !abs_path.exists() || abs_path.is_dir() {
        return Err(SloganError::NotFound(format!("文件不存在: {rel_path}")));
    }

    let meta = std::fs::metadata(&abs_path)?;
    let size_bytes = meta.len();
    let ext = abs_path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp") {
        return Ok(FilePreview {
            rel_path,
            kind: "image".into(),
            size_bytes,
            truncated: false,
            content: format!(
                "图像文件 ({} KB) · 本地绝对路径：{}",
                size_bytes / 1024,
                abs_path.display()
            ),
        });
    }

    let cap = max_bytes.clamp(1024, 256 * 1024);
    let raw = std::fs::read(&abs_path)?;
    let truncated = raw.len() > cap;
    let slice = if truncated { &raw[..cap] } else { &raw[..] };

    // Detect NUL bytes -> binary
    if slice.contains(&0) {
        return Ok(FilePreview {
            rel_path,
            kind: "binary".into(),
            size_bytes,
            truncated: false,
            content: format!(
                "二进制工程文件 ({:.1} KB) · SHA-256: {}",
                size_bytes as f64 / 1024.0,
                sha256_bytes(&raw)
            ),
        });
    }

    let text = String::from_utf8_lossy(slice).into_owned();
    Ok(FilePreview {
        rel_path,
        kind: "text".into(),
        size_bytes,
        truncated,
        content: text,
    })
}

/// Safely migrate all files from `old_dir` to `new_dir` without overwriting existing destination files.
pub fn migrate_directory_contents(old_dir: &Path, new_dir: &Path) -> Result<MigrateReport> {
    if !old_dir.exists() || !old_dir.is_dir() {
        std::fs::create_dir_all(new_dir)?;
        return Ok(MigrateReport {
            moved_files: 0,
            skipped_existing: 0,
        });
    }
    std::fs::create_dir_all(new_dir)?;
    let canon_old = std::fs::canonicalize(old_dir)?;
    let canon_new = std::fs::canonicalize(new_dir)?;
    if canon_old == canon_new {
        return Ok(MigrateReport {
            moved_files: 0,
            skipped_existing: 0,
        });
    }
    if canon_new.starts_with(&canon_old) {
        return Err(SloganError::Invalid(
            "新目录不能嵌套在原目录内部，已阻止迁移".into(),
        ));
    }

    let mut moved_files = 0usize;
    let mut skipped_existing = 0usize;

    for entry in walkdir::WalkDir::new(&canon_old).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let rel = match entry.path().strip_prefix(&canon_old) {
            Ok(r) => r,
            Err(_) => continue,
        };
        let dest = canon_new.join(rel);
        if dest.exists() {
            skipped_existing += 1;
            continue;
        }
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        if std::fs::rename(entry.path(), &dest).is_err() {
            std::fs::copy(entry.path(), &dest)?;
            let _ = std::fs::remove_file(entry.path());
        }
        moved_files += 1;
    }

    Ok(MigrateReport {
        moved_files,
        skipped_existing,
    })
}

fn infer_library_meta(rel_path: &str) -> (String, String, String, Vec<String>) {
    let fname = rel_path.rsplit('/').next().unwrap_or(rel_path);
    let stem = fname.rsplit_once('.').map(|(s, _)| s).unwrap_or(fname);
    let ext = fname
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    let lower = rel_path.to_ascii_lowercase();

    let category = if lower.contains("paper") || lower.contains("ieee") || lower.contains("论文") {
        "research_paper"
    } else if lower.contains("ipc") || lower.contains("gb") || lower.contains("iec") || lower.contains("标准") {
        "standard_spec"
    } else if lower.contains("guide") || lower.contains("规范") {
        "internal_guideline"
    } else if lower.contains("api") || lower.contains("sdk") || ext == "md" {
        "tool_api_doc"
    } else {
        "component_datasheet"
    };

    let code = stem
        .split(['_', '-', ' '])
        .find(|tok| tok.len() >= 3 && tok.chars().any(|c| c.is_ascii_digit()))
        .map(|s| s.to_ascii_uppercase())
        .unwrap_or_else(|| "REF-AUTO".into());

    let mut tags = Vec::new();
    if !ext.is_empty() {
        tags.push(ext.to_ascii_uppercase());
    }
    if let Some((folder, _)) = rel_path.split_once('/') {
        if !folder.is_empty() {
            tags.push(folder.to_string());
        }
    }

    (code, stem.replace('_', " "), category.into(), tags)
}

/// Manual on-demand scan of a Library folder (zero background polling).
pub fn scan_library_directory(dir: &Path) -> Result<Vec<ScannedLibraryFile>> {
    if !dir.exists() || !dir.is_dir() {
        return Err(SloganError::NotFound(format!(
            "资料库目录不存在: {}",
            dir.display()
        )));
    }
    let allowed = ["pdf", "md", "txt", "doc", "docx", "csv", "xlsx", "png", "jpg", "jpeg"];
    let mut out = Vec::new();
    for entry in walkdir::WalkDir::new(dir).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let ext = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !allowed.contains(&ext.as_str()) {
            continue;
        }
        let rel = match entry.path().strip_prefix(dir) {
            Ok(r) => r.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };
        let (code, title, category, tags) = infer_library_meta(&rel);
        out.push(ScannedLibraryFile {
            rel_path: rel,
            code,
            title,
            category,
            tags,
        });
    }
    Ok(out)
}

/// Manual on-demand scan of a Knowledge folder for Markdown documents (zero background polling).
pub fn scan_knowledge_directory(dir: &Path) -> Result<Vec<ScannedKnowledgeFile>> {
    if !dir.exists() || !dir.is_dir() {
        return Err(SloganError::NotFound(format!(
            "知识库目录不存在: {}",
            dir.display()
        )));
    }
    let mut out = Vec::new();
    for entry in walkdir::WalkDir::new(dir).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let ext = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if ext != "md" && ext != "markdown" {
            continue;
        }
        let rel = match entry.path().strip_prefix(dir) {
            Ok(r) => r.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };
        let title = entry
            .path()
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "未命名文档".into());
        let content = std::fs::read_to_string(entry.path()).unwrap_or_default();
        out.push(ScannedKnowledgeFile {
            rel_path: rel,
            title,
            content,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_file;
    use crate::files::{create_relation, list_file_refs, list_relations};
    use crate::projects::{add_project_root, create_project, CreateProjectInput};
    use tempfile::tempdir;

    fn sample_project(conn: &Connection, code: &str, name: &str) -> crate::projects::Project {
        create_project(
            conn,
            &CreateProjectInput {
                code: code.into(),
                name: name.into(),
                description: String::new(),
                archetype: "hardware_fpga".into(),
                domain_packs: vec![],
            },
        )
        .unwrap()
    }

    #[test]
    fn test_fs_create_move_folder_cascades_children_and_preserves_relations() {
        let tmp = tempdir().unwrap();
        let root_dir = tmp.path().join("project_root");
        std::fs::create_dir_all(&root_dir).unwrap();

        let conn = open_file(&tmp.path().join("s.db")).unwrap();
        let p = sample_project(&conn, "P-FS", "FSProj");
        let r = add_project_root(&conn, &p.id, "main", true, "m1", &root_dir).unwrap();

        let dir_a = fs_create_dir(&conn, &p.id, &r.id, &root_dir, "01_spec").unwrap();
        let _dir_b = fs_create_dir(&conn, &p.id, &r.id, &root_dir, "02_archive").unwrap();
        let f1 = fs_create_file(
            &conn,
            &p.id,
            &r.id,
            &root_dir,
            "01_spec/req.md",
            "# Requirements",
        )
        .unwrap();
        let f2 = fs_create_file(
            &conn,
            &p.id,
            &r.id,
            &root_dir,
            "02_archive/report.md",
            "# Report",
        )
        .unwrap();
        create_relation(&conn, &p.id, &f1.id, &f2.id, "verifies", "验证关系").unwrap();

        // Reject duplicate file creation (no overwrite)
        assert!(fs_create_file(&conn, &p.id, &r.id, &root_dir, "01_spec/req.md", "boom").is_err());

        // Move folder 01_spec -> 02_archive/01_spec
        let moved =
            fs_rename_or_move(&conn, &p.id, &root_dir, &dir_a.id, "02_archive/01_spec", false)
                .unwrap();
        assert_eq!(moved.file.rel_path, "02_archive/01_spec");
        assert_eq!(moved.cascaded_children, 1);
        assert!(root_dir.join("02_archive/01_spec/req.md").exists());
        assert!(!root_dir.join("01_spec").exists());

        // Child path updated & semantic relation still intact
        let updated_f1 = get_file_ref(&conn, &f1.id).unwrap();
        assert_eq!(updated_f1.rel_path, "02_archive/01_spec/req.md");
        let rels = list_relations(&conn, &p.id).unwrap();
        assert_eq!(rels.len(), 1);
        assert_eq!(rels[0].source_ref_id, f1.id);
        assert_eq!(rels[0].target_ref_id, f2.id);

        // Reject moving folder into itself
        assert!(fs_rename_or_move(
            &conn,
            &p.id,
            &root_dir,
            &dir_a.id,
            "02_archive/01_spec/nested",
            false
        )
        .is_err());
    }

    #[test]
    fn test_fs_frozen_baseline_blocks_move_and_delete_until_unlocked() {
        let tmp = tempdir().unwrap();
        let root_dir = tmp.path().join("project_root");
        let fake_trash = tmp.path().join("fake_trash");
        std::fs::create_dir_all(&root_dir).unwrap();
        std::fs::create_dir_all(&fake_trash).unwrap();

        let conn = open_file(&tmp.path().join("s.db")).unwrap();
        let p = sample_project(&conn, "P-FRZ", "FrozenProj");
        let r = add_project_root(&conn, &p.id, "main", true, "m1", &root_dir).unwrap();

        let dir = fs_create_dir(&conn, &p.id, &r.id, &root_dir, "01_spec").unwrap();
        let f = fs_create_file(&conn, &p.id, &r.id, &root_dir, "01_spec/spec.md", "v1").unwrap();
        conn.execute(
            "UPDATE file_refs SET lifecycle = 'frozen', frozen_fingerprint = 'abc123' WHERE id = ?1",
            [&f.id],
        )
        .unwrap();

        // Direct move & delete of frozen file or its parent dir must be blocked
        assert!(fs_rename_or_move(&conn, &p.id, &root_dir, &f.id, "01_spec/spec2.md", false).is_err());
        assert!(fs_rename_or_move(&conn, &p.id, &root_dir, &dir.id, "09_moved", false).is_err());
        assert!(fs_delete_with_handler(&conn, &p.id, &root_dir, &f.id, false, |_| Ok(())).is_err());
        assert!(fs_delete_with_handler(&conn, &p.id, &root_dir, &dir.id, false, |_| Ok(())).is_err());

        // Path traversal rejected
        assert!(fs_create_file(&conn, &p.id, &r.id, &root_dir, "../escape.txt", "x").is_err());

        // Unlocked (force_frozen = true) allows safe move to trash
        let del = fs_delete_with_handler(&conn, &p.id, &root_dir, &dir.id, true, |p| {
            let dest = fake_trash.join(p.file_name().unwrap());
            std::fs::rename(p, dest)?;
            Ok(())
        })
        .unwrap();
        assert_eq!(del.cascaded_children, 1);
        assert!(fake_trash.join("01_spec").exists());
        assert!(list_file_refs(&conn, &p.id).unwrap().is_empty());
    }

    #[test]
    fn test_fs_read_preview_text_truncation_binary_and_path_jail() {
        let tmp = tempdir().unwrap();
        let root_dir = tmp.path().join("project_root");
        std::fs::create_dir_all(&root_dir).unwrap();

        let long_text = "A".repeat(2048);
        std::fs::write(root_dir.join("notes.md"), &long_text).unwrap();
        std::fs::write(root_dir.join("fw.bin"), [0u8, 1, 2, 3]).unwrap();

        let txt = fs_read_preview(&root_dir, "notes.md", 1024).unwrap();
        assert_eq!(txt.kind, "text");
        assert!(txt.truncated);
        assert_eq!(txt.content.len(), 1024);

        let bin = fs_read_preview(&root_dir, "fw.bin", 1024).unwrap();
        assert_eq!(bin.kind, "binary");
        assert!(bin.content.contains("SHA-256"));

        assert!(fs_read_preview(&root_dir, "../outside.txt", 1024).is_err());
    }

    #[test]
    fn test_migrate_and_manual_scan_library_and_knowledge() {
        let tmp = tempdir().unwrap();
        let lib_old = tmp.path().join("lib_old");
        let lib_new = tmp.path().join("lib_new");
        let kb_dir = tmp.path().join("kb");
        std::fs::create_dir_all(lib_old.join("power")).unwrap();
        std::fs::create_dir_all(&kb_dir).unwrap();

        std::fs::write(lib_old.join("power/TPS7A4700_LDO.pdf"), "pdf").unwrap();
        std::fs::write(kb_dir.join("adc_notes.md"), "# ADC Notes\n$V=IR$").unwrap();

        let scanned_lib = scan_library_directory(&lib_old).unwrap();
        assert_eq!(scanned_lib.len(), 1);
        assert_eq!(scanned_lib[0].code, "TPS7A4700");
        assert!(scanned_lib[0].tags.contains(&"PDF".to_string()));

        let scanned_kb = scan_knowledge_directory(&kb_dir).unwrap();
        assert_eq!(scanned_kb.len(), 1);
        assert_eq!(scanned_kb[0].title, "adc_notes");

        // Reject migrating into nested subdirectory
        assert!(migrate_directory_contents(&lib_old, &lib_old.join("sub")).is_err());

        // Migrate safely
        let mig = migrate_directory_contents(&lib_old, &lib_new).unwrap();
        assert_eq!(mig.moved_files, 1);
        assert!(lib_new.join("power/TPS7A4700_LDO.pdf").exists());
    }
}
