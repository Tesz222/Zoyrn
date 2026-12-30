use crate::db::{new_id, now_iso, remove_search_index, upsert_search_index};
use crate::error::{Result, SloganError};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use walkdir::WalkDir;

pub const VALID_ARCHETYPES: &[&str] = &[
    "general_rd",
    "software_ai",
    "hardware_fpga",
    "research_academic",
    "mechanical_system",
    "custom",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub code: String,
    pub name: String,
    pub description: String,
    pub archetype: String,
    pub domain_packs: Vec<String>,
    pub bk_enabled: bool,
    pub bk_root_override: Option<String>,
    pub bk_large_file_mb: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateProjectInput {
    pub code: String,
    pub name: String,
    pub description: String,
    pub archetype: String,
    pub domain_packs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectRoot {
    pub id: String,
    pub project_id: String,
    pub alias: String,
    pub is_primary: bool,
    pub ignore_rules: Vec<String>,
    pub bound_abs_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectTemplate {
    pub id: String,
    pub name: String,
    pub archetype: String,
    pub structure_json: String,
    pub created_at: String,
}

fn row_to_project(r: &rusqlite::Row) -> rusqlite::Result<Project> {
    let packs_raw: String = r.get(5)?;
    let domain_packs: Vec<String> = serde_json::from_str(&packs_raw).unwrap_or_default();
    Ok(Project {
        id: r.get(0)?,
        code: r.get(1)?,
        name: r.get(2)?,
        description: r.get(3)?,
        archetype: r.get(4)?,
        domain_packs,
        bk_enabled: r.get::<_, i64>(6)? != 0,
        bk_root_override: r.get(7)?,
        bk_large_file_mb: r.get(8)?,
        created_at: r.get(9)?,
        updated_at: r.get(10)?,
    })
}

const PROJ_COLS: &str = "id, code, name, description, archetype, domain_packs_json, bk_enabled, bk_root_override, bk_large_file_mb, created_at, updated_at";

pub fn create_project(conn: &Connection, input: &CreateProjectInput) -> Result<Project> {
    if input.name.trim().is_empty() {
        return Err(SloganError::Invalid("project name cannot be empty".into()));
    }
    if !VALID_ARCHETYPES.contains(&input.archetype.as_str()) {
        return Err(SloganError::Invalid(format!(
            "unsupported archetype: {}",
            input.archetype
        )));
    }
    let id = new_id();
    let now = now_iso();
    let packs_json =
        serde_json::to_string(&input.domain_packs).map_err(|e| SloganError::Invalid(e.to_string()))?;
    conn.execute(
        "INSERT INTO projects (id, code, name, description, archetype, domain_packs_json, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?7)",
        params![id, input.code.trim(), input.name.trim(), input.description.trim(), input.archetype, packs_json, now],
    )?;
    upsert_search_index(
        conn,
        "project",
        &id,
        Some(&id),
        &format!("{} {}", input.code.trim(), input.name.trim()),
        input.description.trim(),
    )?;
    get_project(conn, &id)
}

pub fn get_project(conn: &Connection, id: &str) -> Result<Project> {
    conn.query_row(
        &format!("SELECT {PROJ_COLS} FROM projects WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        row_to_project,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => SloganError::NotFound(format!("project {id}")),
        other => SloganError::Db(other),
    })
}

pub fn list_projects(conn: &Connection) -> Result<Vec<Project>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {PROJ_COLS} FROM projects WHERE deleted_at IS NULL ORDER BY updated_at DESC"
    ))?;
    let rows = stmt.query_map([], row_to_project)?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn delete_project(conn: &Connection, id: &str) -> Result<()> {
    let now = now_iso();
    let affected = conn.execute(
        "UPDATE projects SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NULL",
        params![id, now],
    )?;
    if affected == 0 {
        return Err(SloganError::NotFound(format!("project {id}")));
    }
    remove_search_index(conn, "project", id)?;
    Ok(())
}

pub fn add_project_root(
    conn: &Connection,
    project_id: &str,
    alias: &str,
    is_primary: bool,
    machine_id: &str,
    abs_path: &Path,
) -> Result<ProjectRoot> {
    let _ = get_project(conn, project_id)?;
    if alias.trim().is_empty() {
        return Err(SloganError::Invalid("root alias cannot be empty".into()));
    }
    if !abs_path.exists() || !abs_path.is_dir() {
        return Err(SloganError::Invalid(format!(
            "root path does not exist or is not a directory: {}",
            abs_path.display()
        )));
    }
    let id = new_id();
    let now = now_iso();
    let default_ignores = vec![
        ".git",
        "node_modules",
        "target",
        "__pycache__",
        "*.runs",
        "*.cache",
        "History",
        "*.tmp",
    ];
    let ignore_json = serde_json::to_string(&default_ignores).unwrap();
    conn.execute(
        "INSERT INTO project_roots (id, project_id, alias, is_primary, ignore_rules_json, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)",
        params![id, project_id, alias.trim(), if is_primary { 1 } else { 0 }, ignore_json, now],
    )?;
    rebind_local_root(conn, &id, machine_id, abs_path)?;
    Ok(ProjectRoot {
        id,
        project_id: project_id.into(),
        alias: alias.trim().into(),
        is_primary,
        ignore_rules: default_ignores.into_iter().map(String::from).collect(),
        bound_abs_path: Some(abs_path.to_string_lossy().into_owned()),
    })
}

pub fn list_project_roots(
    conn: &Connection,
    project_id: &str,
    machine_id: &str,
) -> Result<Vec<ProjectRoot>> {
    let mut stmt = conn.prepare(
        "SELECT r.id, r.project_id, r.alias, r.is_primary, r.ignore_rules_json, b.abs_path
         FROM project_roots r
         LEFT JOIN local_root_bindings b ON b.root_id = r.id AND b.machine_id = ?2
         WHERE r.project_id = ?1 AND r.deleted_at IS NULL
         ORDER BY r.is_primary DESC, r.created_at ASC",
    )?;
    let rows = stmt.query_map(params![project_id, machine_id], |r| {
        let ignore_raw: String = r.get(4)?;
        let ignore_rules: Vec<String> = serde_json::from_str(&ignore_raw).unwrap_or_default();
        Ok(ProjectRoot {
            id: r.get(0)?,
            project_id: r.get(1)?,
            alias: r.get(2)?,
            is_primary: r.get::<_, i64>(3)? != 0,
            ignore_rules,
            bound_abs_path: r.get(5)?,
        })
    })?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn rebind_local_root(
    conn: &Connection,
    root_id: &str,
    machine_id: &str,
    new_abs_path: &Path,
) -> Result<()> {
    if !new_abs_path.exists() || !new_abs_path.is_dir() {
        return Err(SloganError::Invalid(format!(
            "rebind path does not exist or is not a directory: {}",
            new_abs_path.display()
        )));
    }
    let now = now_iso();
    let abs_str = new_abs_path.to_string_lossy().into_owned();
    conn.execute(
        "INSERT INTO local_root_bindings (root_id, machine_id, abs_path, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(root_id, machine_id) DO UPDATE SET abs_path = excluded.abs_path, updated_at = excluded.updated_at",
        params![root_id, machine_id, abs_str, now],
    )?;
    Ok(())
}

pub fn resolve_project_root(
    conn: &Connection,
    root_id: &str,
    machine_id: &str,
) -> Result<Option<String>> {
    let mut stmt = conn.prepare(
        "SELECT abs_path FROM local_root_bindings WHERE root_id = ?1 AND machine_id = ?2",
    )?;
    let mut rows = stmt.query_map(params![root_id, machine_id], |r| r.get::<_, String>(0))?;
    match rows.next() {
        Some(v) => Ok(Some(v?)),
        None => Ok(None),
    }
}

pub fn extract_template_from_dir(
    conn: &Connection,
    name: &str,
    archetype: &str,
    source_dir: &Path,
) -> Result<ProjectTemplate> {
    if !source_dir.exists() || !source_dir.is_dir() {
        return Err(SloganError::Invalid("source_dir must be an existing directory".into()));
    }
    let mut dirs: Vec<String> = Vec::new();
    for entry in WalkDir::new(source_dir).max_depth(3).into_iter().flatten() {
        if entry.path() == source_dir || !entry.file_type().is_dir() {
            continue;
        }
        if let Ok(rel) = entry.path().strip_prefix(source_dir) {
            let rel_posix = rel.to_string_lossy().replace('\\', "/");
            if rel_posix.starts_with('.') || rel_posix.contains("/.") {
                continue;
            }
            dirs.push(rel_posix);
        }
    }
    dirs.sort();
    let structure_json = serde_json::to_string(&dirs).unwrap_or_else(|_| "[]".into());
    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO project_templates (id, name, archetype, structure_json, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?5)",
        params![id, name.trim(), archetype, structure_json, now],
    )?;
    Ok(ProjectTemplate {
        id,
        name: name.trim().into(),
        archetype: archetype.into(),
        structure_json,
        created_at: now,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use tempfile::tempdir;

    #[test]
    fn test_create_project_with_archetype_and_domain_packs() {
        let conn = db::open_in_memory().unwrap();
        let proj = create_project(
            &conn,
            &CreateProjectInput {
                code: "PRJ-001".into(),
                name: "ADC_Board".into(),
                description: "Mixed-signal board and paper".into(),
                archetype: "hardware_fpga".into(),
                domain_packs: vec!["hardware_fpga".into(), "research_academic".into()],
            },
        )
        .unwrap();
        assert_eq!(proj.code, "PRJ-001");
        assert_eq!(proj.domain_packs.len(), 2);
        let all = list_projects(&conn).unwrap();
        assert_eq!(all.len(), 1);
    }

    #[test]
    fn test_extract_template_from_dir_zero_mutation() {
        let conn = db::open_in_memory().unwrap();
        let dir = tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("01_report")).unwrap();
        std::fs::create_dir_all(dir.path().join("02_spice")).unwrap();
        let f = dir.path().join("01_report/init.md");
        std::fs::write(&f, "hello").unwrap();
        let mtime_before = std::fs::metadata(&f).unwrap().modified().unwrap();

        let tpl =
            extract_template_from_dir(&conn, "LabStandard", "general_rd", dir.path()).unwrap();
        assert!(tpl.structure_json.contains("01_report"));
        assert!(tpl.structure_json.contains("02_spice"));

        let mtime_after = std::fs::metadata(&f).unwrap().modified().unwrap();
        assert_eq!(mtime_before, mtime_after);
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "hello");
    }

    #[test]
    fn test_rebind_local_root_restores_all_file_refs() {
        let conn = db::open_in_memory().unwrap();
        let p = create_project(
            &conn,
            &CreateProjectInput {
                code: "PRJ-002".into(),
                name: "CrossOS".into(),
                description: "".into(),
                archetype: "general_rd".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let d1 = tempdir().unwrap();
        let d2 = tempdir().unwrap();
        let root = add_project_root(&conn, &p.id, "main", true, "win-pc-1", d1.path()).unwrap();
        assert_eq!(
            resolve_project_root(&conn, &root.id, "win-pc-1")
                .unwrap()
                .unwrap(),
            d1.path().to_string_lossy()
        );
        assert!(resolve_project_root(&conn, &root.id, "linux-ws-2")
            .unwrap()
            .is_none());

        rebind_local_root(&conn, &root.id, "linux-ws-2", d2.path()).unwrap();
        assert_eq!(
            resolve_project_root(&conn, &root.id, "linux-ws-2")
                .unwrap()
                .unwrap(),
            d2.path().to_string_lossy()
        );
    }
}
