use crate::db::{new_id, now_iso, upsert_search_index};
use crate::error::{Result, SloganError};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

pub const VALID_CATEGORIES: &[&str] = &[
    "component_datasheet",
    "standard_spec",
    "research_paper",
    "internal_guideline",
    "tool_api_doc",
];
pub const VALID_STATUSES: &[&str] = &["active", "recommended", "nrnd", "eol", "superseded"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryItem {
    pub id: String,
    pub category: String,
    pub code: String,
    pub title: String,
    pub vendor_or_source: String,
    pub status: String,
    pub replaced_by: Option<String>,
    pub tags: Vec<String>,
    pub file_path: Option<String>,
    pub note: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateLibraryInput {
    pub category: String,
    pub code: String,
    pub title: String,
    pub vendor_or_source: String,
    pub status: String,
    pub tags: Vec<String>,
    pub file_path: Option<String>,
    pub note: String,
}

const COLS: &str = "id, category, code, title, vendor_or_source, status, replaced_by, tags_json, file_path, note, created_at";

fn row_to_lib(r: &rusqlite::Row) -> rusqlite::Result<LibraryItem> {
    let tags_raw: String = r.get(7)?;
    let tags: Vec<String> = serde_json::from_str(&tags_raw).unwrap_or_default();
    Ok(LibraryItem {
        id: r.get(0)?,
        category: r.get(1)?,
        code: r.get(2)?,
        title: r.get(3)?,
        vendor_or_source: r.get(4)?,
        status: r.get(5)?,
        replaced_by: r.get(6)?,
        tags,
        file_path: r.get(8)?,
        note: r.get(9)?,
        created_at: r.get(10)?,
    })
}

pub fn add_library_item(conn: &Connection, input: &CreateLibraryInput) -> Result<LibraryItem> {
    if !VALID_CATEGORIES.contains(&input.category.as_str()) {
        return Err(SloganError::Invalid(format!(
            "invalid library category: {}",
            input.category
        )));
    }
    if !VALID_STATUSES.contains(&input.status.as_str()) {
        return Err(SloganError::Invalid(format!(
            "invalid library status: {}",
            input.status
        )));
    }
    if input.title.trim().is_empty() {
        return Err(SloganError::Invalid("library title cannot be empty".into()));
    }
    let id = new_id();
    let now = now_iso();
    let tags_json = serde_json::to_string(&input.tags).unwrap_or_else(|_| "[]".into());
    conn.execute(
        "INSERT INTO library_items (id, category, code, title, vendor_or_source, status, tags_json, file_path, note, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)",
        params![
            id,
            input.category,
            input.code.trim(),
            input.title.trim(),
            input.vendor_or_source.trim(),
            input.status,
            tags_json,
            input.file_path,
            input.note.trim(),
            now
        ],
    )?;
    upsert_search_index(
        conn,
        "library",
        &id,
        None,
        &format!("{} {}", input.code.trim(), input.title.trim()),
        &format!("{} {}", input.vendor_or_source.trim(), input.note.trim()),
    )?;
    conn.query_row(
        &format!("SELECT {COLS} FROM library_items WHERE id=?1"),
        [&id],
        row_to_lib,
    )
    .map_err(SloganError::Db)
}

pub fn list_library_items(
    conn: &Connection,
    category: Option<&str>,
    status: Option<&str>,
) -> Result<Vec<LibraryItem>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM library_items
         WHERE deleted_at IS NULL
           AND (?1 IS NULL OR category = ?1)
           AND (?2 IS NULL OR status = ?2)
         ORDER BY updated_at DESC"
    ))?;
    let rows = stmt.query_map(params![category, status], row_to_lib)?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn link_library_to_project(conn: &Connection, project_id: &str, item_id: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO project_library (id, project_id, library_item_id, created_at) VALUES (?1,?2,?3,?4)",
        params![new_id(), project_id, item_id, now_iso()],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    #[test]
    fn test_library_five_categories_and_status_filter() {
        let conn = db::open_in_memory().unwrap();
        let chip = add_library_item(
            &conn,
            &CreateLibraryInput {
                category: "component_datasheet".into(),
                code: "TPS54302".into(),
                title: "28V 3A Synchronous Step-Down Converter".into(),
                vendor_or_source: "TI".into(),
                status: "active".into(),
                tags: vec!["buck".into(), "power".into()],
                file_path: None,
                note: "".into(),
            },
        )
        .unwrap();
        assert_eq!(chip.code, "TPS54302");
        let list =
            list_library_items(&conn, Some("component_datasheet"), Some("active")).unwrap();
        assert_eq!(list.len(), 1);
    }
}
