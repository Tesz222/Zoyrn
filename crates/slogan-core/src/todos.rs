use crate::db::{new_id, now_iso, remove_search_index, upsert_search_index};
use crate::error::{Result, SloganError};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TodoItem {
    pub id: String,
    pub project_id: Option<String>,
    pub parent_id: Option<String>,
    pub file_ref_id: Option<String>,
    pub title: String,
    pub note: String,
    pub done: bool,
    pub priority: i64,
    pub important: bool,
    pub tags: Vec<String>,
    pub due_date: Option<String>,
    pub remind_ack: bool,
    pub remind_snooze: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateTodoInput {
    pub project_id: Option<String>,
    pub parent_id: Option<String>,
    pub file_ref_id: Option<String>,
    pub title: String,
    pub note: String,
    pub priority: i64,
    pub tags: Vec<String>,
    pub due_date: Option<String>,
}

const COLS: &str = "id, project_id, parent_id, file_ref_id, title, note, done, priority, important, tags_json, due_date, remind_ack, remind_snooze, updated_at";

fn row_to_todo(r: &rusqlite::Row) -> rusqlite::Result<TodoItem> {
    let tags_raw: String = r.get(9)?;
    let tags: Vec<String> = serde_json::from_str(&tags_raw).unwrap_or_default();
    Ok(TodoItem {
        id: r.get(0)?,
        project_id: r.get(1)?,
        parent_id: r.get(2)?,
        file_ref_id: r.get(3)?,
        title: r.get(4)?,
        note: r.get(5)?,
        done: r.get::<_, i64>(6)? != 0,
        priority: r.get(7)?,
        important: r.get::<_, i64>(8)? != 0,
        tags,
        due_date: r.get(10)?,
        remind_ack: r.get::<_, i64>(11)? != 0,
        remind_snooze: r.get(12)?,
        updated_at: r.get(13)?,
    })
}

pub fn get_todo(conn: &Connection, id: &str) -> Result<TodoItem> {
    conn.query_row(
        &format!("SELECT {COLS} FROM todos WHERE id=?1 AND deleted_at IS NULL"),
        [id],
        row_to_todo,
    )
    .map_err(|_| SloganError::NotFound(format!("todo {id}")))
}

pub fn create_todo(conn: &Connection, input: &CreateTodoInput) -> Result<TodoItem> {
    if input.title.trim().is_empty() {
        return Err(SloganError::Invalid("todo title cannot be empty".into()));
    }
    if !(1..=4).contains(&input.priority) {
        return Err(SloganError::Invalid("todo priority must be 1..=4".into()));
    }
    let id = new_id();
    let now = now_iso();
    let tags_json = serde_json::to_string(&input.tags).unwrap_or_else(|_| "[]".into());
    conn.execute(
        "INSERT INTO todos (id, project_id, parent_id, file_ref_id, title, note, priority, tags_json, due_date, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)",
        params![
            id,
            input.project_id,
            input.parent_id,
            input.file_ref_id,
            input.title.trim(),
            input.note.trim(),
            input.priority,
            tags_json,
            input.due_date,
            now
        ],
    )?;
    upsert_search_index(
        conn,
        "todo",
        &id,
        input.project_id.as_deref(),
        input.title.trim(),
        input.note.trim(),
    )?;
    get_todo(conn, &id)
}

pub fn list_todos(conn: &Connection, project_id: Option<&str>) -> Result<Vec<TodoItem>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM todos WHERE deleted_at IS NULL AND (?1 IS NULL OR project_id=?1) ORDER BY done ASC, priority ASC, updated_at DESC"
    ))?;
    let rows = stmt.query_map([project_id], row_to_todo)?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn set_todo_done(conn: &Connection, id: &str, done: bool) -> Result<TodoItem> {
    let now = now_iso();
    let done_at = if done { Some(now.clone()) } else { None };
    conn.execute(
        "UPDATE todos SET done=?1, done_at=?2, updated_at=?3 WHERE id=?4 AND deleted_at IS NULL",
        params![if done { 1 } else { 0 }, done_at, now, id],
    )?;
    get_todo(conn, id)
}

pub fn snooze_todo(conn: &Connection, id: &str, until_iso: &str) -> Result<TodoItem> {
    conn.execute(
        "UPDATE todos SET remind_snooze=?1, remind_ack=0, updated_at=?2 WHERE id=?3 AND deleted_at IS NULL",
        params![until_iso, now_iso(), id],
    )?;
    get_todo(conn, id)
}

pub fn delete_todo(conn: &Connection, id: &str) -> Result<()> {
    conn.execute(
        "UPDATE todos SET deleted_at=?1, updated_at=?1 WHERE id=?2",
        params![now_iso(), id],
    )?;
    remove_search_index(conn, "todo", id)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    #[test]
    fn test_todo_subtasks_and_snooze() {
        let conn = db::open_in_memory().unwrap();
        let parent = create_todo(
            &conn,
            &CreateTodoInput {
                project_id: None,
                parent_id: None,
                file_ref_id: None,
                title: "完成电源LDO纹波测试".into(),
                note: "".into(),
                priority: 1,
                tags: vec!["调板".into()],
                due_date: Some("2026-12-31".into()),
            },
        )
        .unwrap();
        let sub = create_todo(
            &conn,
            &CreateTodoInput {
                project_id: None,
                parent_id: Some(parent.id.clone()),
                file_ref_id: None,
                title: "抓空载波形".into(),
                note: "".into(),
                priority: 2,
                tags: vec![],
                due_date: None,
            },
        )
        .unwrap();
        let done_sub = set_todo_done(&conn, &sub.id, true).unwrap();
        assert!(done_sub.done);
        let snoozed = snooze_todo(&conn, &parent.id, "2026-12-31T09:00:00Z").unwrap();
        assert_eq!(
            snoozed.remind_snooze.as_deref(),
            Some("2026-12-31T09:00:00Z")
        );
    }
}
