use crate::db::{new_id, now_iso};
use crate::error::{Result, SloganError};
use crate::files;
use crate::paths::{normalize_posix_rel_path, resolve_under_root};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeskItem {
    pub id: String,
    pub abs_path: String,
    pub name: String,
    pub size: i64,
    pub source: String,
    pub status: String,
    pub placed_to: Option<String>,
    pub placed_mode: Option<String>,
    pub project_id: Option<String>,
    pub note: String,
    pub received_at: String,
}

const COLS: &str = "id, abs_path, name, size, source, status, placed_to, placed_mode, project_id, note, received_at";

fn row_to_desk(r: &rusqlite::Row) -> rusqlite::Result<DeskItem> {
    Ok(DeskItem {
        id: r.get(0)?,
        abs_path: r.get(1)?,
        name: r.get(2)?,
        size: r.get(3)?,
        source: r.get(4)?,
        status: r.get(5)?,
        placed_to: r.get(6)?,
        placed_mode: r.get(7)?,
        project_id: r.get(8)?,
        note: r.get(9)?,
        received_at: r.get(10)?,
    })
}

pub fn get_desk_item(conn: &Connection, id: &str) -> Result<DeskItem> {
    conn.query_row(
        &format!("SELECT {COLS} FROM desk_items WHERE id=?1 AND deleted_at IS NULL"),
        [id],
        row_to_desk,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => SloganError::NotFound(format!("desk_item {id}")),
        other => SloganError::Db(other),
    })
}

pub fn add_desk_item(conn: &Connection, abs_path: &Path, source: &str) -> Result<DeskItem> {
    if !abs_path.exists() {
        return Err(SloganError::Invalid(format!(
            "desk file does not exist: {}",
            abs_path.display()
        )));
    }
    let name = abs_path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "unnamed".into());
    let size = std::fs::metadata(abs_path).map(|m| m.len() as i64).unwrap_or(0);
    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO desk_items (id, abs_path, name, size, source, status, received_at, updated_at) VALUES (?1,?2,?3,?4,?5,'new',?6,?6)",
        params![id, abs_path.to_string_lossy().into_owned(), name, size, source, now],
    )?;
    get_desk_item(conn, &id)
}

pub fn list_desk_items(conn: &Connection, status_filter: Option<&str>) -> Result<Vec<DeskItem>> {
    let mut out = Vec::new();
    match status_filter {
        Some(st) if !st.is_empty() && st != "all" => {
            let mut stmt = conn.prepare(&format!(
                "SELECT {COLS} FROM desk_items WHERE deleted_at IS NULL AND status=?1 ORDER BY received_at DESC"
            ))?;
            let rows = stmt.query_map([st], row_to_desk)?;
            for r in rows {
                out.push(r?);
            }
        }
        _ => {
            let mut stmt = conn.prepare(&format!(
                "SELECT {COLS} FROM desk_items WHERE deleted_at IS NULL ORDER BY received_at DESC"
            ))?;
            let rows = stmt.query_map([], row_to_desk)?;
            for r in rows {
                out.push(r?);
            }
        }
    }
    Ok(out)
}

#[allow(clippy::too_many_arguments)]
pub fn place_desk_item(
    conn: &Connection,
    desk_id: &str,
    project_id: &str,
    root_id: &str,
    bound_root: &Path,
    target_rel_dir: &str,
    move_file: bool,
    new_filename: Option<&str>,
) -> Result<DeskItem> {
    let item = get_desk_item(conn, desk_id)?;
    let src_path = Path::new(&item.abs_path);
    if !src_path.exists() {
        return Err(SloganError::NotFound(format!(
            "source desk file missing: {}",
            item.abs_path
        )));
    }

    let final_name = new_filename
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&item.name);
    if final_name.contains('/') || final_name.contains('\\') || final_name.contains("..") {
        return Err(SloganError::PathTraversal(final_name.into()));
    }

    let target_rel = if target_rel_dir.trim().is_empty() {
        normalize_posix_rel_path(final_name)?
    } else {
        normalize_posix_rel_path(&format!("{}/{}", target_rel_dir.trim(), final_name))?
    };

    if move_file {
        let dest_abs = resolve_under_root(bound_root, &target_rel)?;
        if let Some(parent) = dest_abs.parent() {
            std::fs::create_dir_all(parent)?;
        }
        if std::fs::rename(src_path, &dest_abs).is_err() {
            std::fs::copy(src_path, &dest_abs)?;
            std::fs::remove_file(src_path)?;
        }
        let _ = files::upsert_file_ref(conn, project_id, root_id, &target_rel, false, item.size, None, None)?;
    } else {
        // Reference mode: do NOT move source file; record reference node
        let _ = files::upsert_file_ref(conn, project_id, root_id, &target_rel, false, item.size, None, None)?;
    }

    let mode = if move_file { "move" } else { "ref" };
    let now = now_iso();
    conn.execute(
        "UPDATE desk_items SET status='placed', placed_to=?1, placed_mode=?2, project_id=?3, updated_at=?4 WHERE id=?5",
        params![target_rel, mode, project_id, now, desk_id],
    )?;
    get_desk_item(conn, desk_id)
}

pub fn archive_desk_item(conn: &Connection, desk_id: &str) -> Result<()> {
    conn.execute(
        "UPDATE desk_items SET status='archived', updated_at=?1 WHERE id=?2 AND deleted_at IS NULL",
        params![now_iso(), desk_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, projects};
    use tempfile::tempdir;

    #[test]
    fn test_desk_place_ref_and_move_modes() {
        let conn = db::open_in_memory().unwrap();
        let inbox = tempdir().unwrap();
        let proj_dir = tempdir().unwrap();
        let p = projects::create_project(
            &conn,
            &projects::CreateProjectInput {
                code: "P-D".into(),
                name: "DeskProj".into(),
                description: "".into(),
                archetype: "general_rd".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let r = projects::add_project_root(&conn, &p.id, "main", true, "m1", proj_dir.path()).unwrap();

        let f_ref = inbox.path().join("scope.png");
        std::fs::write(&f_ref, b"png").unwrap();
        let d1 = add_desk_item(&conn, &f_ref, "drop").unwrap();
        let placed1 =
            place_desk_item(&conn, &d1.id, &p.id, &r.id, proj_dir.path(), "test", false, None)
                .unwrap();
        assert_eq!(placed1.status, "placed");
        assert!(f_ref.exists(), "ref mode must not move source file");

        let f_move = inbox.path().join("raw.csv");
        std::fs::write(&f_move, "a,b\n1,2").unwrap();
        let d2 = add_desk_item(&conn, &f_move, "drop").unwrap();
        let placed2 = place_desk_item(
            &conn,
            &d2.id,
            &p.id,
            &r.id,
            proj_dir.path(),
            "data",
            true,
            Some("exp_01.csv"),
        )
        .unwrap();
        assert_eq!(placed2.status, "placed");
        assert!(!f_move.exists(), "move mode should relocate source file");
        assert!(proj_dir.path().join("data/exp_01.csv").exists());
    }
}
