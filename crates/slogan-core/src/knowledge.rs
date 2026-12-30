use crate::db::{new_id, now_iso, upsert_search_index};
use crate::error::{Result, SloganError};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnowledgeDoc {
    pub id: String,
    pub parent_id: Option<String>,
    pub project_id: Option<String>,
    pub title: String,
    pub icon: Option<String>,
    pub content: String,
    pub sort_order: f64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnowledgeVersion {
    pub id: String,
    pub doc_id: String,
    pub name: String,
    pub content: String,
    pub created_at: String,
}

const COLS: &str = "id, parent_id, project_id, title, icon, content, sort_order, updated_at";

fn row_to_doc(r: &rusqlite::Row) -> rusqlite::Result<KnowledgeDoc> {
    Ok(KnowledgeDoc {
        id: r.get(0)?,
        parent_id: r.get(1)?,
        project_id: r.get(2)?,
        title: r.get(3)?,
        icon: r.get(4)?,
        content: r.get(5)?,
        sort_order: r.get(6)?,
        updated_at: r.get(7)?,
    })
}

pub fn get_doc(conn: &Connection, id: &str) -> Result<KnowledgeDoc> {
    conn.query_row(
        &format!("SELECT {COLS} FROM knowledge_docs WHERE id=?1 AND deleted_at IS NULL"),
        [id],
        row_to_doc,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => SloganError::NotFound(format!("knowledge_doc {id}")),
        other => SloganError::Db(other),
    })
}

pub fn list_docs(conn: &Connection) -> Result<Vec<KnowledgeDoc>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM knowledge_docs WHERE deleted_at IS NULL ORDER BY sort_order ASC, updated_at DESC"
    ))?;
    let rows = stmt.query_map([], row_to_doc)?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn create_doc(
    conn: &Connection,
    parent_id: Option<&str>,
    project_id: Option<&str>,
    title: &str,
    content: &str,
) -> Result<KnowledgeDoc> {
    if title.trim().is_empty() {
        return Err(SloganError::Invalid("doc title cannot be empty".into()));
    }
    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO knowledge_docs (id, parent_id, project_id, title, content, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)",
        params![id, parent_id, project_id, title.trim(), content, now],
    )?;
    upsert_search_index(conn, "knowledge", &id, project_id, title.trim(), content)?;
    get_doc(conn, &id)
}

pub fn update_doc_content(conn: &Connection, doc_id: &str, content: &str) -> Result<KnowledgeDoc> {
    let doc = get_doc(conn, doc_id)?;
    let now = now_iso();
    conn.execute(
        "UPDATE knowledge_docs SET content=?1, updated_at=?2 WHERE id=?3",
        params![content, now, doc_id],
    )?;
    upsert_search_index(
        conn,
        "knowledge",
        doc_id,
        doc.project_id.as_deref(),
        &doc.title,
        content,
    )?;
    get_doc(conn, doc_id)
}

pub fn move_doc(conn: &Connection, doc_id: &str, new_parent_id: Option<&str>) -> Result<()> {
    let _ = get_doc(conn, doc_id)?;
    if let Some(mut cursor) = new_parent_id.map(String::from) {
        loop {
            if cursor == doc_id {
                return Err(SloganError::Invalid(
                    "cannot move document under itself or its descendant (cycle detected)".into(),
                ));
            }
            let parent: Option<String> = conn
                .query_row(
                    "SELECT parent_id FROM knowledge_docs WHERE id=?1 AND deleted_at IS NULL",
                    [&cursor],
                    |r| r.get(0),
                )
                .map_err(|_| SloganError::NotFound(format!("parent doc {cursor}")))?;
            match parent {
                Some(p) => cursor = p,
                None => break,
            }
        }
    }
    conn.execute(
        "UPDATE knowledge_docs SET parent_id=?1, updated_at=?2 WHERE id=?3",
        params![new_parent_id, now_iso(), doc_id],
    )?;
    Ok(())
}

pub fn snapshot_doc(conn: &Connection, doc_id: &str, name: &str) -> Result<KnowledgeVersion> {
    let doc = get_doc(conn, doc_id)?;
    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO knowledge_versions (id, doc_id, name, content, created_at) VALUES (?1,?2,?3,?4,?5)",
        params![id, doc_id, name.trim(), doc.content, now],
    )?;
    Ok(KnowledgeVersion {
        id,
        doc_id: doc_id.into(),
        name: name.trim().into(),
        content: doc.content,
        created_at: now,
    })
}

pub fn restore_doc_version(conn: &Connection, version_id: &str) -> Result<KnowledgeDoc> {
    let (doc_id, content): (String, String) = conn
        .query_row(
            "SELECT doc_id, content FROM knowledge_versions WHERE id=?1",
            [version_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| SloganError::NotFound(format!("knowledge_version {version_id}")))?;
    update_doc_content(conn, &doc_id, &content)
}

pub fn import_markdown_dir(
    conn: &Connection,
    dir: &Path,
    project_id: Option<&str>,
) -> Result<usize> {
    if !dir.exists() || !dir.is_dir() {
        return Err(SloganError::Invalid("import dir does not exist".into()));
    }
    let mut imported = 0usize;
    for entry in WalkDir::new(dir).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let ext = entry.path().extension().and_then(|e| e.to_str()).unwrap_or("");
        if !ext.eq_ignore_ascii_case("md") {
            continue;
        }
        let title = entry
            .path()
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Untitled".into());
        let content = std::fs::read_to_string(entry.path()).unwrap_or_default();
        create_doc(conn, None, project_id, &title, &content)?;
        imported += 1;
    }
    Ok(imported)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use tempfile::tempdir;

    #[test]
    fn test_knowledge_tree_cycle_rejected_and_snapshot_restore() {
        let conn = db::open_in_memory().unwrap();
        let a = create_doc(&conn, None, None, "Root", "v1 body").unwrap();
        let b = create_doc(&conn, Some(&a.id), None, "Child", "child").unwrap();
        assert!(move_doc(&conn, &a.id, Some(&b.id)).is_err());

        let snap1 = snapshot_doc(&conn, &a.id, "v1").unwrap();
        update_doc_content(&conn, &a.id, "v2 modified").unwrap();
        let restored = restore_doc_version(&conn, &snap1.id).unwrap();
        assert_eq!(restored.content, "v1 body");

        let vault = tempdir().unwrap();
        std::fs::write(vault.path().join("note1.md"), "# Hello").unwrap();
        let imported = import_markdown_dir(&conn, vault.path(), None).unwrap();
        assert_eq!(imported, 1);
    }
}
