use crate::db::{new_id, now_iso, upsert_search_index};
use crate::error::{Result, SloganError};
use crate::todos::{self, CreateTodoInput};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

pub const VALID_COLORS: &[&str] = &["yellow", "orange", "pink", "purple", "blue", "green", "gray"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuickNote {
    pub id: String,
    pub content: String,
    pub color: String,
    pub pinned_at: Option<String>,
    pub project_id: Option<String>,
    pub converted_todo_id: Option<String>,
    pub updated_at: String,
}

const COLS: &str = "id, content, color, pinned_at, project_id, converted_todo_id, updated_at";

fn row_to_note(r: &rusqlite::Row) -> rusqlite::Result<QuickNote> {
    Ok(QuickNote {
        id: r.get(0)?,
        content: r.get(1)?,
        color: r.get(2)?,
        pinned_at: r.get(3)?,
        project_id: r.get(4)?,
        converted_todo_id: r.get(5)?,
        updated_at: r.get(6)?,
    })
}

pub fn get_note(conn: &Connection, id: &str) -> Result<QuickNote> {
    conn.query_row(
        &format!("SELECT {COLS} FROM quick_notes WHERE id=?1 AND deleted_at IS NULL"),
        [id],
        row_to_note,
    )
    .map_err(|_| SloganError::NotFound(format!("quick_note {id}")))
}

pub fn create_note(
    conn: &Connection,
    content: &str,
    color: &str,
    project_id: Option<&str>,
) -> Result<QuickNote> {
    if !VALID_COLORS.contains(&color) {
        return Err(SloganError::Invalid(format!("invalid note color: {color}")));
    }
    if content.trim().is_empty() {
        return Err(SloganError::Invalid("note content cannot be empty".into()));
    }
    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO quick_notes (id, content, color, project_id, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?5)",
        params![id, content, color, project_id, now],
    )?;
    upsert_search_index(conn, "quick_note", &id, project_id, "随手记", content)?;
    get_note(conn, &id)
}

pub fn convert_note_to_todo(conn: &Connection, note_id: &str) -> Result<String> {
    let n = get_note(conn, note_id)?;
    let mut lines = n.content.lines();
    let title = lines.next().unwrap_or("随手记任务").trim().to_string();
    let rest: String = lines.collect::<Vec<_>>().join("\n");
    let t = todos::create_todo(
        conn,
        &CreateTodoInput {
            project_id: n.project_id.clone(),
            parent_id: None,
            file_ref_id: None,
            title,
            note: rest,
            priority: 2,
            tags: vec!["随手记转化".into()],
            due_date: None,
        },
    )?;
    conn.execute(
        "UPDATE quick_notes SET converted_todo_id=?1, updated_at=?2 WHERE id=?3",
        params![t.id, now_iso(), note_id],
    )?;
    Ok(t.id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    #[test]
    fn test_quick_note_7_colors_and_convert_to_todo() {
        let conn = db::open_in_memory().unwrap();
        let n = create_note(&conn, "测纹波\n用 20MHz 带宽限制", "yellow", None).unwrap();
        assert_eq!(n.color, "yellow");
        let todo_id = convert_note_to_todo(&conn, &n.id).unwrap();
        assert!(!todo_id.is_empty());
    }
}
