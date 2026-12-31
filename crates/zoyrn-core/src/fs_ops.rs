//! Safe root-jailed physical filesystem operations triggered from the Mindmap canvas.
//!
//! Safety invariants:
//! 1. Every path is normalized via `normalize_posix_rel_path` and jailed under `root_dir` via `resolve_under_root`.
//! 2. Frozen baseline files (and directories containing frozen baselines) refuse move/rename/delete unless explicitly unlocked (`force_frozen = true`).
//! 3. Directory moves cascade-update every descendant's `rel_path` while preserving `file_refs.id`, keeping semantic `file_relations`, aliases, and notes 100% intact.
//! 4. Deletions always move targets to the OS Recycle Bin / Trash (never `rm -rf`) and soft-delete SQLite records with an audit trail in `change_logs`.

use crate::db::{new_id, now_iso, upsert_search_index};
use crate::error::{Result, ZoyrnError};
use crate::files::{get_file_ref, set_file_meta, upsert_file_ref, FileRef};
use crate::paths::{normalize_posix_rel_path, resolve_under_root};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

#[derive(Debug, Clone, Copy)]
pub struct StandardDirSpec {
    pub dir_name: &'static str,
    pub label: &'static str,
    pub default_role: &'static str,
}

/// Fixed 7-tier engineering directory skeleton enforced across every Zoyrn project.
pub const STANDARD_PROJECT_DIRS: &[StandardDirSpec] = &[
    StandardDirSpec {
        dir_name: "01_Spec",
        label: "01 · 需求与规格",
        default_role: "input_spec",
    },
    StandardDirSpec {
        dir_name: "02_Reference",
        label: "02 · 参考资料",
        default_role: "reference",
    },
    StandardDirSpec {
        dir_name: "03_Design",
        label: "03 · 工程设计",
        default_role: "design_code",
    },
    StandardDirSpec {
        dir_name: "04_Sim_Exp",
        label: "04 · 仿真与实验",
        default_role: "sim_exp",
    },
    StandardDirSpec {
        dir_name: "05_Test_Verify",
        label: "05 · 测试与验证",
        default_role: "test_report",
    },
    StandardDirSpec {
        dir_name: "06_Issue_Change",
        label: "06 · 问题与变更",
        default_role: "change_issue",
    },
    StandardDirSpec {
        dir_name: "07_Deliverable",
        label: "07 · 交付与归档",
        default_role: "deliverable",
    },
];

pub fn is_standard_root_dir(rel_path: &str) -> bool {
    STANDARD_PROJECT_DIRS
        .iter()
        .any(|spec| spec.dir_name == rel_path)
}

pub fn infer_role_from_standard_path(rel_path: &str) -> Option<&'static str> {
    let top = rel_path.split('/').next().unwrap_or("");
    STANDARD_PROJECT_DIRS
        .iter()
        .find(|spec| spec.dir_name == top)
        .map(|spec| spec.default_role)
}

pub fn validate_under_standard_skeleton(rel_path: &str, allow_exact_root: bool) -> Result<()> {
    let top = rel_path.split('/').next().unwrap_or("");
    if !is_standard_root_dir(top) {
        return Err(ZoyrnError::Invalid(format!(
            "规范目录骨架已锁定：顶级目录仅允许 01_Spec ~ 07_Deliverable，禁止在根目录新建或移出到「{top}」"
        )));
    }
    if !allow_exact_root && !rel_path.contains('/') {
        return Err(ZoyrnError::Invalid(
            "规范目录骨架已锁定：文件或移动目标必须归位到 01_Spec ~ 07_Deliverable 内部".into(),
        ));
    }
    Ok(())
}

/// Auto-create any missing standard 01_Spec..07_Deliverable folders on disk & register them in SQLite,
/// leaving pre-existing untidy legacy files completely untouched.
pub fn scaffold_standard_project_dirs(
    conn: &Connection,
    project_id: &str,
    root_id: &str,
    root_dir: &Path,
) -> Result<Vec<FileRef>> {
    std::fs::create_dir_all(root_dir)?;
    let now = now_iso();
    let mut created = Vec::with_capacity(STANDARD_PROJECT_DIRS.len());
    for spec in STANDARD_PROJECT_DIRS {
        let abs = resolve_under_root(root_dir, spec.dir_name)?;
        if !abs.exists() {
            std::fs::create_dir_all(&abs)?;
        }
        let f = upsert_file_ref(
            conn,
            project_id,
            root_id,
            spec.dir_name,
            true,
            0,
            Some(&now),
            None,
        )?;
        let updated = set_file_meta(
            conn,
            &f.id,
            None,
            Some(spec.default_role),
            Some(spec.label),
            None,
        )?;
        created.push(updated);
    }
    Ok(created)
}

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
    validate_under_standard_skeleton(&rel_path, true)?;
    let abs_path = resolve_under_root(root_dir, &rel_path)?;

    if abs_path.exists() && !abs_path.is_dir() {
        return Err(ZoyrnError::Invalid(format!(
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
    let std_spec = STANDARD_PROJECT_DIRS
        .iter()
        .find(|s| s.dir_name == rel_path);
    let f = if let Some(spec) = std_spec {
        set_file_meta(
            conn,
            &f.id,
            None,
            Some(spec.default_role),
            Some(spec.label),
            None,
        )?
    } else if let Some(role) = infer_role_from_standard_path(&rel_path) {
        set_file_meta(conn, &f.id, None, Some(role), None, None)?
    } else {
        f
    };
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
    validate_under_standard_skeleton(&rel_path, false)?;
    let abs_path = resolve_under_root(root_dir, &rel_path)?;

    if abs_path.exists() {
        return Err(ZoyrnError::Invalid(format!(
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
    let f = if let Some(role) = infer_role_from_standard_path(&rel_path) {
        set_file_meta(conn, &f.id, None, Some(role), None, None)?
    } else {
        f
    };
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
        return Err(ZoyrnError::Invalid("文件不属于当前项目".into()));
    }
    if is_standard_root_dir(&file.rel_path) {
        return Err(ZoyrnError::Invalid(format!(
            "标准根目录「{}」受规范骨架锁定，禁止重命名或移动",
            file.rel_path
        )));
    }

    if !force_frozen {
        if file.lifecycle == "frozen" {
            return Err(ZoyrnError::Invalid(
                "定稿基线文件已锁定，禁止直接移动或重命名，请先解除定稿锁定".into(),
            ));
        }
        if file.is_dir && has_frozen_descendant(conn, project_id, &file.root_id, &file.rel_path)? {
            return Err(ZoyrnError::Invalid(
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
    validate_under_standard_skeleton(&new_rel, false)?;

    if file.is_dir && new_rel.starts_with(&format!("{}/", file.rel_path)) {
        return Err(ZoyrnError::Invalid(
            "不能将文件夹移动到自身子目录内".into(),
        ));
    }

    let old_abs = resolve_under_root(root_dir, &file.rel_path)?;
    let new_abs = resolve_under_root(root_dir, &new_rel)?;

    if !old_abs.exists() {
        return Err(ZoyrnError::NotFound(format!(
            "磁盘路径不存在: {}",
            file.rel_path
        )));
    }
    let case_only_rename = file.rel_path.eq_ignore_ascii_case(&new_rel);
    if new_abs.exists() && !case_only_rename {
        return Err(ZoyrnError::Invalid(format!(
            "目标路径已存在，无法覆盖: {new_rel}"
        )));
    }

    if let Some(parent) = new_abs.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::rename(&old_abs, &new_abs)?;

    let now = now_iso();
    let inferred_role = infer_role_from_standard_path(&new_rel);
    if let Some(new_role) = inferred_role {
        conn.execute(
            "UPDATE file_refs SET rel_path = ?1, role = ?2, updated_at = ?3 WHERE id = ?4",
            params![new_rel, new_role, now, file.id],
        )?;
    } else {
        conn.execute(
            "UPDATE file_refs SET rel_path = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_rel, now, file.id],
        )?;
    }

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
                if let Some(child_role) = infer_role_from_standard_path(&updated_child_rel) {
                    conn.execute(
                        "UPDATE file_refs SET rel_path = ?1, role = ?2, updated_at = ?3 WHERE id = ?4",
                        params![updated_child_rel, child_role, now, cid],
                    )?;
                } else {
                    conn.execute(
                        "UPDATE file_refs SET rel_path = ?1, updated_at = ?2 WHERE id = ?3",
                        params![updated_child_rel, now, cid],
                    )?;
                }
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
        trash::delete(p).map_err(|e| ZoyrnError::Invalid(format!("移入系统回收站失败: {e}")))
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
        return Err(ZoyrnError::Invalid("文件不属于当前项目".into()));
    }
    if is_standard_root_dir(&file.rel_path) {
        return Err(ZoyrnError::Invalid(format!(
            "标准根目录「{}」受规范骨架保护，禁止删除",
            file.rel_path
        )));
    }

    if !force_frozen {
        if file.lifecycle == "frozen" {
            return Err(ZoyrnError::Invalid(
                "定稿基线文件已锁定，禁止删除，请先解除定稿锁定".into(),
            ));
        }
        if file.is_dir && has_frozen_descendant(conn, project_id, &file.root_id, &file.rel_path)? {
            return Err(ZoyrnError::Invalid(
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
        return Err(ZoyrnError::NotFound(format!("文件不存在: {rel_path}")));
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
        return Err(ZoyrnError::Invalid(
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
        return Err(ZoyrnError::NotFound(format!(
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
        return Err(ZoyrnError::NotFound(format!(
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
        scaffold_standard_project_dirs(&conn, &p.id, &r.id, &root_dir).unwrap();

        let dir_a = fs_create_dir(&conn, &p.id, &r.id, &root_dir, "01_Spec/rev_a").unwrap();
        let _dir_b = fs_create_dir(&conn, &p.id, &r.id, &root_dir, "03_Design/archive").unwrap();
        let f1 = fs_create_file(
            &conn,
            &p.id,
            &r.id,
            &root_dir,
            "01_Spec/rev_a/req.md",
            "# Requirements",
        )
        .unwrap();
        let f2 = fs_create_file(
            &conn,
            &p.id,
            &r.id,
            &root_dir,
            "03_Design/archive/report.md",
            "# Report",
        )
        .unwrap();
        create_relation(&conn, &p.id, &f1.id, &f2.id, "verifies", "验证关系").unwrap();

        // Reject duplicate file creation (no overwrite)
        assert!(fs_create_file(
            &conn,
            &p.id,
            &r.id,
            &root_dir,
            "01_Spec/rev_a/req.md",
            "boom"
        )
        .is_err());

        // Move folder 01_Spec/rev_a -> 03_Design/archive/rev_a
        let moved = fs_rename_or_move(
            &conn,
            &p.id,
            &root_dir,
            &dir_a.id,
            "03_Design/archive/rev_a",
            false,
        )
        .unwrap();
        assert_eq!(moved.file.rel_path, "03_Design/archive/rev_a");
        assert_eq!(moved.file.role, "design_code");
        assert_eq!(moved.cascaded_children, 1);
        assert!(root_dir.join("03_Design/archive/rev_a/req.md").exists());
        assert!(!root_dir.join("01_Spec/rev_a").exists());

        // Child path & role updated, semantic relation still intact
        let updated_f1 = get_file_ref(&conn, &f1.id).unwrap();
        assert_eq!(updated_f1.rel_path, "03_Design/archive/rev_a/req.md");
        assert_eq!(updated_f1.role, "design_code");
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
            "03_Design/archive/rev_a/nested",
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
        scaffold_standard_project_dirs(&conn, &p.id, &r.id, &root_dir).unwrap();

        let dir = fs_create_dir(&conn, &p.id, &r.id, &root_dir, "01_Spec/baseline_v1").unwrap();
        let f = fs_create_file(
            &conn,
            &p.id,
            &r.id,
            &root_dir,
            "01_Spec/baseline_v1/spec.md",
            "v1",
        )
        .unwrap();
        conn.execute(
            "UPDATE file_refs SET lifecycle = 'frozen', frozen_fingerprint = 'abc123' WHERE id = ?1",
            [&f.id],
        )
        .unwrap();

        // Direct move & delete of frozen file or its parent subfolder must be blocked
        assert!(fs_rename_or_move(
            &conn,
            &p.id,
            &root_dir,
            &f.id,
            "01_Spec/baseline_v1/spec2.md",
            false
        )
        .is_err());
        assert!(fs_rename_or_move(
            &conn,
            &p.id,
            &root_dir,
            &dir.id,
            "01_Spec/moved_dir",
            false
        )
        .is_err());
        assert!(fs_delete_with_handler(&conn, &p.id, &root_dir, &f.id, false, |_| Ok(())).is_err());
        assert!(fs_delete_with_handler(&conn, &p.id, &root_dir, &dir.id, false, |_| Ok(())).is_err());

        // Path traversal rejected
        assert!(fs_create_file(&conn, &p.id, &r.id, &root_dir, "../escape.txt", "x").is_err());

        // Unlocked (force_frozen = true) allows safe move of subfolder to trash
        let del = fs_delete_with_handler(&conn, &p.id, &root_dir, &dir.id, true, |p| {
            let dest = fake_trash.join(p.file_name().unwrap());
            std::fs::rename(p, dest)?;
            Ok(())
        })
        .unwrap();
        assert_eq!(del.cascaded_children, 1);
        assert!(fake_trash.join("baseline_v1").exists());
        // Only the 7 locked standard root directories remain
        assert_eq!(list_file_refs(&conn, &p.id).unwrap().len(), 7);
    }

    #[test]
    fn test_standard_7_tier_skeleton_enforcement_and_legacy_tidy_up() {
        let tmp = tempdir().unwrap();
        let root_dir = tmp.path().join("messy_project");
        std::fs::create_dir_all(&root_dir).unwrap();
        // Pre-existing untidy legacy file at project root
        std::fs::write(root_dir.join("tek0014_scope.png"), "png-bytes").unwrap();

        let conn = open_file(&tmp.path().join("skel.db")).unwrap();
        let p = sample_project(&conn, "P-SKEL", "SkelProj");
        let r = add_project_root(&conn, &p.id, "main", true, "m1", &root_dir).unwrap();

        let std_dirs = scaffold_standard_project_dirs(&conn, &p.id, &r.id, &root_dir).unwrap();
        assert_eq!(std_dirs.len(), 7);
        assert!(root_dir.join("01_Spec").is_dir());
        assert!(root_dir.join("07_Deliverable").is_dir());
        // Untidy legacy file is preserved untouched on disk
        assert!(root_dir.join("tek0014_scope.png").is_file());

        // Arbitrary top-level directory or loose root file must be rejected
        assert!(fs_create_dir(&conn, &p.id, &r.id, &root_dir, "random_misc").is_err());
        assert!(fs_create_file(&conn, &p.id, &r.id, &root_dir, "loose_notes.md", "hi").is_err());

        // Standard root dir cannot be renamed, moved, or deleted
        let spec_dir = &std_dirs[0];
        assert!(fs_rename_or_move(&conn, &p.id, &root_dir, &spec_dir.id, "01_Spec/sub", false).is_err());
        assert!(fs_delete_with_handler(&conn, &p.id, &root_dir, &spec_dir.id, true, |_| Ok(())).is_err());

        // Register legacy file (like scanner does) and tidy it into 05_Test_Verify
        let legacy = upsert_file_ref(
            &conn,
            &p.id,
            &r.id,
            "tek0014_scope.png",
            false,
            9,
            None,
            None,
        )
        .unwrap();
        let tidied = fs_rename_or_move(
            &conn,
            &p.id,
            &root_dir,
            &legacy.id,
            "05_Test_Verify/tek0014_scope.png",
            false,
        )
        .unwrap();
        assert_eq!(tidied.file.rel_path, "05_Test_Verify/tek0014_scope.png");
        assert_eq!(tidied.file.role, "test_report");
        assert!(root_dir.join("05_Test_Verify/tek0014_scope.png").is_file());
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
