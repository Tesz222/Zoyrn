use crate::db::{new_id, now_iso};
use crate::error::{Result, ZoyrnError};
use crate::{contacts, knowledge, library, projects, relations_ai, todos};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpConfig {
    pub mode: String, // off | read | write
    pub port: u16,
    pub token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpAuditLog {
    pub id: String,
    pub actor: String,
    pub tool_name: String,
    pub target_table: String,
    pub target_id: String,
    pub status: String,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct McpHttpResponse {
    pub status: u16,
    pub body: Value,
}

fn get_setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row(
        "SELECT value FROM app_settings WHERE key=?1 AND deleted_at IS NULL",
        [key],
        |r| r.get(0),
    )
    .ok()
}

fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<()> {
    let now = now_iso();
    conn.execute(
        "INSERT INTO app_settings (key, value, created_at, updated_at) VALUES (?1,?2,?3,?3)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at, deleted_at=NULL",
        params![key, value, now],
    )?;
    Ok(())
}

fn generate_hex_token() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn get_or_init_mcp_config(conn: &Connection) -> Result<McpConfig> {
    let mode = get_setting(conn, "mcpMode").unwrap_or_else(|| "off".into());
    let port = get_setting(conn, "mcpPort")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(37300);
    let token = match get_setting(conn, "mcpToken") {
        Some(t) if t.len() >= 16 => t,
        _ => {
            let t = generate_hex_token();
            set_setting(conn, "mcpToken", &t)?;
            t
        }
    };
    Ok(McpConfig { mode, port, token })
}

pub fn set_mcp_mode(conn: &Connection, mode: &str) -> Result<McpConfig> {
    if !matches!(mode, "off" | "read" | "write") {
        return Err(ZoyrnError::Invalid(format!("invalid mcp mode: {mode}")));
    }
    let _ = get_or_init_mcp_config(conn)?;
    set_setting(conn, "mcpMode", mode)?;
    get_or_init_mcp_config(conn)
}

pub fn rotate_mcp_token(conn: &Connection) -> Result<McpConfig> {
    let t = generate_hex_token();
    set_setting(conn, "mcpToken", &t)?;
    get_or_init_mcp_config(conn)
}

pub fn record_audit(
    conn: &Connection,
    actor: &str,
    tool_name: &str,
    target_table: &str,
    target_id: &str,
    before_json: Option<&str>,
    after_json: Option<&str>,
) -> Result<String> {
    let id = new_id();
    conn.execute(
        "INSERT INTO mcp_audit_logs (id, actor, tool_name, target_table, target_id, before_json, after_json, status, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,'applied',?8)",
        params![id, actor, tool_name, target_table, target_id, before_json, after_json, now_iso()],
    )?;
    Ok(id)
}

pub fn list_audit_logs(conn: &Connection) -> Result<Vec<McpAuditLog>> {
    let mut stmt = conn.prepare(
        "SELECT id, actor, tool_name, target_table, target_id, status, created_at FROM mcp_audit_logs ORDER BY created_at DESC LIMIT 100",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(McpAuditLog {
            id: r.get(0)?,
            actor: r.get(1)?,
            tool_name: r.get(2)?,
            target_table: r.get(3)?,
            target_id: r.get(4)?,
            status: r.get(5)?,
            created_at: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn undo_audit_log(conn: &Connection, audit_id: &str) -> Result<()> {
    let (target_table, target_id, status): (String, String, String) = conn
        .query_row(
            "SELECT target_table, target_id, status FROM mcp_audit_logs WHERE id=?1",
            [audit_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(|_| ZoyrnError::NotFound(format!("mcp_audit_log {audit_id}")))?;
    if status == "undone" {
        return Ok(());
    }
    let now = now_iso();
    match target_table.as_str() {
        "todos" => todos::delete_todo(conn, &target_id)?,
        "knowledge_docs" => {
            conn.execute(
                "UPDATE knowledge_docs SET deleted_at=?1, updated_at=?1 WHERE id=?2",
                params![now, target_id],
            )?;
        }
        "file_relations" => {
            conn.execute(
                "UPDATE file_relations SET deleted_at=?1, updated_at=?1 WHERE id=?2",
                params![now, target_id],
            )?;
        }
        other => {
            return Err(ZoyrnError::Invalid(format!(
                "undo not supported for table: {other}"
            )));
        }
    }
    conn.execute(
        "UPDATE mcp_audit_logs SET status='undone' WHERE id=?1",
        [audit_id],
    )?;
    Ok(())
}

pub fn handle_mcp_request(
    conn: &Connection,
    auth_header: Option<&str>,
    payload: &Value,
) -> McpHttpResponse {
    let cfg = match get_or_init_mcp_config(conn) {
        Ok(c) => c,
        Err(e) => {
            return McpHttpResponse {
                status: 500,
                body: json!({"error": e.to_string()}),
            }
        }
    };
    if cfg.mode == "off" {
        return McpHttpResponse {
            status: 401,
            body: json!({"error": "Zoyrn MCP access is disabled (mode=off)"}),
        };
    }
    let expected = format!("Bearer {}", cfg.token);
    match auth_header {
        Some(h) if constant_time_eq(h.trim(), &expected) => {}
        _ => {
            return McpHttpResponse {
                status: 401,
                body: json!({"error": "Unauthorized: invalid MCP Bearer token"}),
            };
        }
    }

    let id = payload.get("id").cloned().unwrap_or(json!(null));
    let method = payload.get("method").and_then(Value::as_str).unwrap_or("");
    let result = match method {
        "initialize" => json!({
            "protocolVersion": "2024-11-05",
            "serverInfo": { "name": "zoyrn-mcp", "version": env!("CARGO_PKG_VERSION") },
            "capabilities": { "tools": {} }
        }),
        "tools/list" => json!({
            "tools": [
                { "name": "zoyrn_list_projects", "description": "List active projects" },
                { "name": "zoyrn_list_todos", "description": "List todos" },
                { "name": "zoyrn_list_library", "description": "List reference library items" },
                { "name": "zoyrn_list_contacts", "description": "List contacts" },
                { "name": "zoyrn_propose_relations", "description": "Read-only opt-in scanner for [[wikilinks]] and semantic document link proposals" },
                { "name": "zoyrn_add_todo", "description": "Create a todo (requires write mode)" },
                { "name": "zoyrn_add_knowledge", "description": "Create a knowledge doc (requires write mode)" }
            ]
        }),
        "tools/call" => {
            let name = payload["params"]["name"].as_str().unwrap_or("");
            let args = &payload["params"]["arguments"];
            match name {
                "zoyrn_list_projects" => json!({ "data": projects::list_projects(conn).unwrap_or_default() }),
                "zoyrn_list_todos" => json!({ "data": todos::list_todos(conn, None).unwrap_or_default() }),
                "zoyrn_list_library" => json!({ "data": library::list_library_items(conn, None, None).unwrap_or_default() }),
                "zoyrn_list_contacts" => json!({ "data": contacts::list_contacts(conn).unwrap_or_default() }),
                "zoyrn_propose_relations" => {
                    let project_id = args["project_id"].as_str().unwrap_or("");
                    let root_dir = args["root_dir"].as_str().unwrap_or("");
                    let include_ai = args["include_ai"].as_bool().unwrap_or(false);
                    if project_id.is_empty() || root_dir.is_empty() {
                        json!({ "isError": true, "message": "project_id and root_dir are required" })
                    } else {
                        match relations_ai::discover_relation_proposals(
                            conn,
                            project_id,
                            Path::new(root_dir),
                            include_ai,
                        ) {
                            Ok(proposals) => json!({ "proposals": proposals }),
                            Err(e) => json!({ "isError": true, "message": e.to_string() }),
                        }
                    }
                }
                "zoyrn_add_todo" => {
                    if cfg.mode != "write" {
                        json!({ "isError": true, "message": "Write tools require mcpMode=write" })
                    } else {
                        let title = args["title"].as_str().unwrap_or("").to_string();
                        let note = args["note"].as_str().unwrap_or("").to_string();
                        match todos::create_todo(
                            conn,
                            &todos::CreateTodoInput {
                                project_id: args["project_id"].as_str().map(String::from),
                                parent_id: None,
                                file_ref_id: None,
                                title,
                                note,
                                priority: 2,
                                tags: vec!["mcp".into()],
                                due_date: None,
                            },
                        ) {
                            Ok(t) => {
                                let after = serde_json::to_string(&t).ok();
                                let audit_id = record_audit(
                                    conn,
                                    "mcp",
                                    "zoyrn_add_todo",
                                    "todos",
                                    &t.id,
                                    None,
                                    after.as_deref(),
                                )
                                .unwrap_or_default();
                                json!({ "todo": t, "auditId": audit_id })
                            }
                            Err(e) => json!({ "isError": true, "message": e.to_string() }),
                        }
                    }
                }
                "zoyrn_add_knowledge" => {
                    if cfg.mode != "write" {
                        json!({ "isError": true, "message": "Write tools require mcpMode=write" })
                    } else {
                        let title = args["title"].as_str().unwrap_or("");
                        let content = args["content"].as_str().unwrap_or("");
                        match knowledge::create_doc(conn, None, None, title, content) {
                            Ok(doc) => {
                                let after = serde_json::to_string(&doc).ok();
                                let audit_id = record_audit(
                                    conn,
                                    "mcp",
                                    "zoyrn_add_knowledge",
                                    "knowledge_docs",
                                    &doc.id,
                                    None,
                                    after.as_deref(),
                                )
                                .unwrap_or_default();
                                json!({ "doc": doc, "auditId": audit_id })
                            }
                            Err(e) => json!({ "isError": true, "message": e.to_string() }),
                        }
                    }
                }
                _ => json!({ "isError": true, "message": format!("unknown tool: {name}") }),
            }
        }
        _ => {
            return McpHttpResponse {
                status: 400,
                body: json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}}),
            };
        }
    };

    McpHttpResponse {
        status: 200,
        body: json!({"jsonrpc":"2.0","id":id,"result":result}),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, todos};
    use serde_json::json;

    #[test]
    fn test_mcp_rejects_bad_token_401_and_read_mode_write_denied_and_undo() {
        let conn = db::open_in_memory().unwrap();
        let cfg = set_mcp_mode(&conn, "read").unwrap();
        let bad = handle_mcp_request(
            &conn,
            Some("Bearer wrong"),
            &json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}),
        );
        assert_eq!(bad.status, 401);

        let auth = format!("Bearer {}", cfg.token);
        let denied = handle_mcp_request(
            &conn,
            Some(&auth),
            &json!({
                "jsonrpc":"2.0","id":2,"method":"tools/call",
                "params":{"name":"zoyrn_add_todo","arguments":{"title":"x"}}
            }),
        );
        assert_eq!(denied.status, 200);
        assert_eq!(denied.body["result"]["isError"], json!(true));

        set_mcp_mode(&conn, "write").unwrap();
        let ok = handle_mcp_request(
            &conn,
            Some(&auth),
            &json!({
                "jsonrpc":"2.0","id":3,"method":"tools/call",
                "params":{"name":"zoyrn_add_todo","arguments":{"title":"MCP任务"}}
            }),
        );
        assert_eq!(ok.status, 200);
        let audit_id = ok.body["result"]["auditId"].as_str().unwrap().to_string();
        assert_eq!(todos::list_todos(&conn, None).unwrap().len(), 1);

        undo_audit_log(&conn, &audit_id).unwrap();
        assert_eq!(todos::list_todos(&conn, None).unwrap().len(), 0);
    }
}
