use crate::error::Result;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub entity_type: String,
    pub entity_id: String,
    pub project_id: String,
    pub title: String,
    pub snippet: String,
}

pub fn search_global(conn: &Connection, query: &str, limit: usize) -> Result<Vec<SearchHit>> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(vec![]);
    }
    let lim = limit.clamp(1, 200) as i64;

    // First try FTS5 MATCH (fast token search); fallback to LIKE for CJK substring hits seamlessly.
    let fts_escaped = format!("\"{}\"", q.replace('"', "\"\""));
    let mut hits: Vec<SearchHit> = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT entity_type, entity_id, project_id, title, body
         FROM search_fts WHERE search_fts MATCH ?1 LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![fts_escaped, lim], |r| {
            Ok(SearchHit {
                entity_type: r.get(0)?,
                entity_id: r.get(1)?,
                project_id: r.get(2)?,
                title: r.get(3)?,
                snippet: r.get(4)?,
            })
        }) {
            for r in rows.flatten() {
                hits.push(r);
            }
        }
    }

    if hits.is_empty() {
        let like = format!("%{q}%");
        let mut stmt = conn.prepare(
            "SELECT entity_type, entity_id, project_id, title, body
             FROM search_fts WHERE title LIKE ?1 OR body LIKE ?1 LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![like, lim], |r| {
            Ok(SearchHit {
                entity_type: r.get(0)?,
                entity_id: r.get(1)?,
                project_id: r.get(2)?,
                title: r.get(3)?,
                snippet: r.get(4)?,
            })
        })?;
        for r in rows {
            hits.push(r?);
        }
    }

    Ok(hits)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, knowledge, todos};

    #[test]
    fn test_fts5_global_search_hits_multi_entities_under_200ms() {
        let conn = db::open_in_memory().unwrap();
        knowledge::create_doc(&conn, None, None, "LDO设计笔记", "实测LDO纹波12mV").unwrap();
        todos::create_todo(
            &conn,
            &todos::CreateTodoInput {
                project_id: None,
                parent_id: None,
                file_ref_id: None,
                title: "复测LDO纹波".into(),
                note: "".into(),
                priority: 1,
                tags: vec![],
                due_date: None,
            },
        )
        .unwrap();
        let t0 = std::time::Instant::now();
        let hits = search_global(&conn, "LDO纹波", 20).unwrap();
        assert!(t0.elapsed().as_millis() < 200);
        assert!(hits.len() >= 2);
    }
}
