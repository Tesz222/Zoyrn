use crate::error::{Result, SloganError};
use chrono::Utc;
use rusqlite::Connection;
use std::path::Path;
use uuid::Uuid;

pub fn new_id() -> String {
    Uuid::new_v4().to_string()
}

pub fn now_iso() -> String {
    Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

pub const SCHEMA_V1: &str = r#"
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    archetype TEXT NOT NULL DEFAULT 'general_rd',
    domain_packs_json TEXT NOT NULL DEFAULT '[]',
    bk_enabled INTEGER NOT NULL DEFAULT 0,
    bk_root_override TEXT,
    bk_large_file_mb INTEGER NOT NULL DEFAULT 20,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS project_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    archetype TEXT NOT NULL DEFAULT 'general_rd',
    structure_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS project_roots (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    is_primary INTEGER NOT NULL DEFAULT 0,
    ignore_rules_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS local_root_bindings (
    root_id TEXT NOT NULL REFERENCES project_roots(id) ON DELETE CASCADE,
    machine_id TEXT NOT NULL,
    abs_path TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (root_id, machine_id)
);

CREATE TABLE IF NOT EXISTS topics (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    color TEXT,
    sort_order REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS file_refs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    root_id TEXT NOT NULL REFERENCES project_roots(id) ON DELETE CASCADE,
    rel_path TEXT NOT NULL,
    is_dir INTEGER NOT NULL DEFAULT 0,
    display_alias TEXT,
    lifecycle TEXT NOT NULL DEFAULT 'record' CHECK(lifecycle IN ('living','record','frozen')),
    role TEXT NOT NULL DEFAULT 'reference' CHECK(role IN ('input_spec','reference','design_code','sim_exp','test_report','change_issue','deliverable')),
    size INTEGER NOT NULL DEFAULT 0,
    mtime TEXT,
    fingerprint TEXT,
    frozen_fingerprint TEXT,
    frozen_tampered INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    sort_order REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_file_refs_project ON file_refs(project_id, deleted_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_file_refs_unique_path ON file_refs(root_id, rel_path) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS file_topic_links (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    file_ref_id TEXT NOT NULL REFERENCES file_refs(id) ON DELETE CASCADE,
    topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS version_groups (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS version_members (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL REFERENCES version_groups(id) ON DELETE CASCADE,
    file_ref_id TEXT NOT NULL REFERENCES file_refs(id) ON DELETE CASCADE,
    version_label TEXT NOT NULL DEFAULT '',
    is_final INTEGER NOT NULL DEFAULT 0,
    sort_order REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS file_relations (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    source_ref_id TEXT NOT NULL REFERENCES file_refs(id) ON DELETE CASCADE,
    target_ref_id TEXT NOT NULL REFERENCES file_refs(id) ON DELETE CASCADE,
    relation_type TEXT NOT NULL CHECK(relation_type IN ('references','produces','verifies','supersedes','resolves')),
    label TEXT NOT NULL DEFAULT '',
    color TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK(source_ref_id != target_ref_id)
);

CREATE TABLE IF NOT EXISTS canvas_colors (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    node_key TEXT NOT NULL,
    color TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS canvas_notes (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    node_key TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS canvas_cards (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    content TEXT NOT NULL DEFAULT '',
    color TEXT,
    anchor TEXT,
    dx REAL NOT NULL DEFAULT 0,
    dy REAL NOT NULL DEFAULT 0,
    width REAL NOT NULL DEFAULT 220,
    collapsed INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL DEFAULT 'text',
    doc_id TEXT,
    todo_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS canvas_times (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    node_key TEXT NOT NULL,
    day TEXT,
    timeline INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL DEFAULT '',
    ord REAL NOT NULL DEFAULT 0,
    pin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS change_queue (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    file_ref_id TEXT NOT NULL REFERENCES file_refs(id) ON DELETE CASCADE,
    diff_preview TEXT NOT NULL DEFAULT '',
    old_fingerprint TEXT,
    new_fingerprint TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    is_large_binary INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','committed','dismissed')),
    detected_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS change_logs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    file_ref_id TEXT NOT NULL REFERENCES file_refs(id) ON DELETE CASCADE,
    summary TEXT NOT NULL,
    diff_excerpt TEXT NOT NULL DEFAULT '',
    bk_commit_hash TEXT,
    source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','agent','mcp')),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS desk_items (
    id TEXT PRIMARY KEY,
    abs_path TEXT NOT NULL,
    name TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'drop' CHECK(source IN ('drop','paste','folder','menu')),
    status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','placed','archived')),
    placed_to TEXT,
    placed_mode TEXT,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    note TEXT NOT NULL DEFAULT '',
    received_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS library_items (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL CHECK(category IN ('component_datasheet','standard_spec','research_paper','internal_guideline','tool_api_doc')),
    code TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    vendor_or_source TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','recommended','nrnd','eol','superseded')),
    replaced_by TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    file_path TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS project_library (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    library_item_id TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS knowledge_docs (
    id TEXT PRIMARY KEY,
    parent_id TEXT REFERENCES knowledge_docs(id) ON DELETE SET NULL,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    icon TEXT,
    cover TEXT,
    content TEXT NOT NULL DEFAULT '',
    sort_order REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS knowledge_versions (
    id TEXT PRIMARY KEY,
    doc_id TEXT NOT NULL REFERENCES knowledge_docs(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quick_notes (
    id TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'gray' CHECK(color IN ('yellow','orange','pink','purple','blue','green','gray')),
    pinned_at TEXT,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    converted_todo_id TEXT,
    converted_doc_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS todos (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    parent_id TEXT REFERENCES todos(id) ON DELETE CASCADE,
    file_ref_id TEXT REFERENCES file_refs(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    priority INTEGER NOT NULL DEFAULT 2 CHECK(priority BETWEEN 1 AND 4),
    important INTEGER NOT NULL DEFAULT 0,
    tags_json TEXT NOT NULL DEFAULT '[]',
    due_date TEXT,
    remind_at TEXT,
    remind_ack INTEGER NOT NULL DEFAULT 0,
    remind_snooze TEXT,
    sort_order REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'internal' CHECK(kind IN ('internal','vendor_fae','pcb_fab','test_lab','academic','other')),
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    org_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    lan_ip TEXT,
    lan_mac TEXT,
    lan_hostname TEXT,
    lan_vendor TEXT,
    last_seen_at TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS project_contacts (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    role_in_project TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS lan_scan_hosts (
    id TEXT PRIMARY KEY,
    subnet TEXT NOT NULL,
    ip TEXT NOT NULL,
    hostname TEXT,
    mac TEXT,
    vendor TEXT,
    open_ports_json TEXT NOT NULL DEFAULT '[]',
    rtt_ms INTEGER,
    contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
    scanned_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mcp_audit_logs (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL DEFAULT 'mcp',
    tool_name TEXT NOT NULL,
    target_table TEXT NOT NULL,
    target_id TEXT NOT NULL,
    before_json TEXT,
    after_json TEXT,
    status TEXT NOT NULL DEFAULT 'applied' CHECK(status IN ('applied','undone')),
    created_at TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
    entity_type UNINDEXED,
    entity_id UNINDEXED,
    project_id UNINDEXED,
    title,
    body
);
"#;

fn init_connection(conn: &Connection) -> Result<()> {
    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")?;
    conn.execute_batch(SCHEMA_V1)?;
    let applied: i64 = conn.query_row(
        "SELECT COUNT(*) FROM schema_migrations WHERE version = 1",
        [],
        |r| r.get(0),
    )?;
    if applied == 0 {
        conn.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, 'v1_mvp_initial', ?1)",
            [now_iso()],
        )?;
    }
    Ok(())
}

pub fn open_in_memory() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    init_connection(&conn)?;
    Ok(conn)
}

pub fn open_file(path: &Path) -> Result<Connection> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let conn = Connection::open(path)?;
    init_connection(&conn)?;
    Ok(conn)
}

pub fn backup_to(conn: &Connection, dest: &Path) -> Result<()> {
    if dest.exists() {
        return Err(SloganError::Invalid(format!(
            "backup destination already exists: {}",
            dest.display()
        )));
    }
    if let Some(parent) = dest.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let escaped = dest.to_string_lossy().replace('\'', "''");
    conn.execute(&format!("VACUUM INTO '{escaped}'"), [])?;
    Ok(())
}

pub fn upsert_search_index(
    conn: &Connection,
    entity_type: &str,
    entity_id: &str,
    project_id: Option<&str>,
    title: &str,
    body: &str,
) -> Result<()> {
    conn.execute(
        "DELETE FROM search_fts WHERE entity_type = ?1 AND entity_id = ?2",
        rusqlite::params![entity_type, entity_id],
    )?;
    conn.execute(
        "INSERT INTO search_fts (entity_type, entity_id, project_id, title, body) VALUES (?1, ?2, ?3, ?4, ?5)",
        rusqlite::params![entity_type, entity_id, project_id.unwrap_or(""), title, body],
    )?;
    Ok(())
}

pub fn remove_search_index(conn: &Connection, entity_type: &str, entity_id: &str) -> Result<()> {
    conn.execute(
        "DELETE FROM search_fts WHERE entity_type = ?1 AND entity_id = ?2",
        rusqlite::params![entity_type, entity_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_db_init_creates_tables_and_vacuum_backup_ok() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("slogan.db");
        let conn = open_file(&db_path).unwrap();

        let fk: i64 = conn
            .query_row("PRAGMA foreign_keys", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fk, 1);

        let table_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_fts_%'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(table_count >= 30, "expected >=30 tables, got {table_count}");

        let bk_path = dir.path().join("backup.db");
        backup_to(&conn, &bk_path).unwrap();
        assert!(bk_path.exists());

        // Refuses to overwrite existing destination file
        assert!(backup_to(&conn, &bk_path).is_err());

        let bk_conn = Connection::open(&bk_path).unwrap();
        let integrity: String = bk_conn
            .query_row("PRAGMA integrity_check", [], |r| r.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
    }
}
