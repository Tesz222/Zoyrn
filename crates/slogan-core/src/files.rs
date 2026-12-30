use crate::db::{new_id, now_iso, upsert_search_index};
use crate::error::{Result, SloganError};
use crate::paths::normalize_posix_rel_path;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};

pub const VALID_LIFECYCLES: &[&str] = &["living", "record", "frozen"];
pub const VALID_ROLES: &[&str] = &[
    "input_spec",
    "reference",
    "design_code",
    "sim_exp",
    "test_report",
    "change_issue",
    "deliverable",
];
pub const VALID_RELATIONS: &[&str] = &[
    "references",
    "produces",
    "verifies",
    "supersedes",
    "resolves",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileRef {
    pub id: String,
    pub project_id: String,
    pub root_id: String,
    pub rel_path: String,
    pub is_dir: bool,
    pub display_alias: Option<String>,
    pub lifecycle: String,
    pub role: String,
    pub size: i64,
    pub mtime: Option<String>,
    pub fingerprint: Option<String>,
    pub frozen_fingerprint: Option<String>,
    pub frozen_tampered: bool,
    pub hidden: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Topic {
    pub id: String,
    pub project_id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileRelation {
    pub id: String,
    pub project_id: String,
    pub source_ref_id: String,
    pub target_ref_id: String,
    pub relation_type: String,
    pub label: String,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CanvasNote {
    pub id: String,
    pub project_id: String,
    pub node_key: String,
    pub note: String,
}

const FILE_COLS: &str = "id, project_id, root_id, rel_path, is_dir, display_alias, lifecycle, role, size, mtime, fingerprint, frozen_fingerprint, frozen_tampered, hidden";

fn row_to_file_ref(r: &rusqlite::Row) -> rusqlite::Result<FileRef> {
    Ok(FileRef {
        id: r.get(0)?,
        project_id: r.get(1)?,
        root_id: r.get(2)?,
        rel_path: r.get(3)?,
        is_dir: r.get::<_, i64>(4)? != 0,
        display_alias: r.get(5)?,
        lifecycle: r.get(6)?,
        role: r.get(7)?,
        size: r.get(8)?,
        mtime: r.get(9)?,
        fingerprint: r.get(10)?,
        frozen_fingerprint: r.get(11)?,
        frozen_tampered: r.get::<_, i64>(12)? != 0,
        hidden: r.get::<_, i64>(13)? != 0,
    })
}

pub fn get_file_ref(conn: &Connection, id: &str) -> Result<FileRef> {
    conn.query_row(
        &format!("SELECT {FILE_COLS} FROM file_refs WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        row_to_file_ref,
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => SloganError::NotFound(format!("file_ref {id}")),
        other => SloganError::Db(other),
    })
}

pub fn list_file_refs(conn: &Connection, project_id: &str) -> Result<Vec<FileRef>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {FILE_COLS} FROM file_refs WHERE project_id = ?1 AND deleted_at IS NULL ORDER BY rel_path ASC"
    ))?;
    let rows = stmt.query_map([project_id], row_to_file_ref)?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

#[allow(clippy::too_many_arguments)]
pub fn upsert_file_ref(
    conn: &Connection,
    project_id: &str,
    root_id: &str,
    raw_rel_path: &str,
    is_dir: bool,
    size: i64,
    mtime: Option<&str>,
    fingerprint: Option<&str>,
) -> Result<FileRef> {
    let rel_path = normalize_posix_rel_path(raw_rel_path)?;
    let now = now_iso();
    let existing: Option<(String, String, Option<String>)> = conn
        .query_row(
            "SELECT id, lifecycle, frozen_fingerprint FROM file_refs WHERE root_id = ?1 AND rel_path = ?2 AND deleted_at IS NULL",
            params![root_id, rel_path],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .ok();

    let id = match existing {
        Some((id, lifecycle, frozen_fp)) => {
            let tampered = if lifecycle == "frozen" {
                match (&frozen_fp, fingerprint) {
                    (Some(ffp), Some(nfp)) if ffp != nfp => 1,
                    _ => 0,
                }
            } else {
                0
            };
            conn.execute(
                "UPDATE file_refs SET is_dir=?1, size=?2, mtime=?3, fingerprint=COALESCE(?4, fingerprint), frozen_tampered=CASE WHEN ?5=1 THEN 1 ELSE frozen_tampered END, updated_at=?6 WHERE id=?7",
                params![if is_dir { 1 } else { 0 }, size, mtime, fingerprint, tampered, now, id],
            )?;
            id
        }
        None => {
            let id = new_id();
            conn.execute(
                "INSERT INTO file_refs (id, project_id, root_id, rel_path, is_dir, size, mtime, fingerprint, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?9)",
                params![id, project_id, root_id, rel_path, if is_dir { 1 } else { 0 }, size, mtime, fingerprint, now],
            )?;
            id
        }
    };

    let f = get_file_ref(conn, &id)?;
    upsert_search_index(
        conn,
        "file",
        &f.id,
        Some(&f.project_id),
        f.display_alias.as_deref().unwrap_or(&f.rel_path),
        &f.rel_path,
    )?;
    Ok(f)
}

pub fn set_file_meta(
    conn: &Connection,
    file_ref_id: &str,
    lifecycle: Option<&str>,
    role: Option<&str>,
    display_alias: Option<&str>,
    hidden: Option<bool>,
) -> Result<FileRef> {
    let cur = get_file_ref(conn, file_ref_id)?;
    let new_lc = match lifecycle {
        Some(lc) => {
            if !VALID_LIFECYCLES.contains(&lc) {
                return Err(SloganError::Invalid(format!("invalid lifecycle: {lc}")));
            }
            lc.to_string()
        }
        None => cur.lifecycle.clone(),
    };
    let new_role = match role {
        Some(rl) => {
            if !VALID_ROLES.contains(&rl) {
                return Err(SloganError::Invalid(format!("invalid role: {rl}")));
            }
            rl.to_string()
        }
        None => cur.role.clone(),
    };
    let new_alias = match display_alias {
        Some(a) if !a.trim().is_empty() => Some(a.trim().to_string()),
        Some(_) => None,
        None => cur.display_alias.clone(),
    };
    let new_hidden = hidden.unwrap_or(cur.hidden);
    let (frozen_fp, tampered) = if new_lc == "frozen" && cur.lifecycle != "frozen" {
        (cur.fingerprint.clone(), 0)
    } else if new_lc != "frozen" {
        (None, 0)
    } else {
        (
            cur.frozen_fingerprint.clone(),
            if cur.frozen_tampered { 1 } else { 0 },
        )
    };
    let now = now_iso();
    conn.execute(
        "UPDATE file_refs SET lifecycle=?1, role=?2, display_alias=?3, hidden=?4, frozen_fingerprint=?5, frozen_tampered=?6, updated_at=?7 WHERE id=?8",
        params![
            new_lc,
            new_role,
            new_alias,
            if new_hidden { 1 } else { 0 },
            frozen_fp,
            tampered,
            now,
            file_ref_id
        ],
    )?;
    let updated = get_file_ref(conn, file_ref_id)?;
    upsert_search_index(
        conn,
        "file",
        &updated.id,
        Some(&updated.project_id),
        updated.display_alias.as_deref().unwrap_or(&updated.rel_path),
        &updated.rel_path,
    )?;
    Ok(updated)
}

pub fn create_topic(
    conn: &Connection,
    project_id: &str,
    parent_id: Option<&str>,
    name: &str,
    color: Option<&str>,
) -> Result<Topic> {
    if name.trim().is_empty() {
        return Err(SloganError::Invalid("topic name cannot be empty".into()));
    }
    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO topics (id, project_id, parent_id, name, color, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)",
        params![id, project_id, parent_id, name.trim(), color, now],
    )?;
    Ok(Topic {
        id,
        project_id: project_id.into(),
        parent_id: parent_id.map(String::from),
        name: name.trim().into(),
        color: color.map(String::from),
    })
}

pub fn link_file_to_topic(
    conn: &Connection,
    project_id: &str,
    file_ref_id: &str,
    topic_id: &str,
) -> Result<()> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM file_topic_links WHERE file_ref_id=?1 AND topic_id=?2 AND deleted_at IS NULL",
        params![file_ref_id, topic_id],
        |r| r.get(0),
    )?;
    if exists == 0 {
        conn.execute(
            "INSERT INTO file_topic_links (id, project_id, file_ref_id, topic_id, created_at) VALUES (?1,?2,?3,?4,?5)",
            params![new_id(), project_id, file_ref_id, topic_id, now_iso()],
        )?;
    }
    Ok(())
}

pub fn list_topics_for_file(conn: &Connection, file_ref_id: &str) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT topic_id FROM file_topic_links WHERE file_ref_id=?1 AND deleted_at IS NULL",
    )?;
    let rows = stmt.query_map([file_ref_id], |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn create_relation(
    conn: &Connection,
    project_id: &str,
    source_ref_id: &str,
    target_ref_id: &str,
    relation_type: &str,
    label: &str,
) -> Result<FileRelation> {
    if source_ref_id == target_ref_id {
        return Err(SloganError::Invalid("self-loop relation is not allowed".into()));
    }
    if !VALID_RELATIONS.contains(&relation_type) {
        return Err(SloganError::Invalid(format!(
            "invalid relation_type: {relation_type}"
        )));
    }
    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO file_relations (id, project_id, source_ref_id, target_ref_id, relation_type, label, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?7)",
        params![id, project_id, source_ref_id, target_ref_id, relation_type, label.trim(), now],
    )?;
    upsert_search_index(
        conn,
        "relation",
        &id,
        Some(project_id),
        relation_type,
        label.trim(),
    )?;
    Ok(FileRelation {
        id,
        project_id: project_id.into(),
        source_ref_id: source_ref_id.into(),
        target_ref_id: target_ref_id.into(),
        relation_type: relation_type.into(),
        label: label.trim().into(),
        color: None,
    })
}

pub fn list_relations(conn: &Connection, project_id: &str) -> Result<Vec<FileRelation>> {
    let mut stmt = conn.prepare(
        "SELECT id, project_id, source_ref_id, target_ref_id, relation_type, label, color
         FROM file_relations WHERE project_id=?1 AND deleted_at IS NULL ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map([project_id], |r| {
        Ok(FileRelation {
            id: r.get(0)?,
            project_id: r.get(1)?,
            source_ref_id: r.get(2)?,
            target_ref_id: r.get(3)?,
            relation_type: r.get(4)?,
            label: r.get(5)?,
            color: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn set_canvas_note(
    conn: &Connection,
    project_id: &str,
    node_key: &str,
    note: &str,
) -> Result<CanvasNote> {
    let now = now_iso();
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM canvas_notes WHERE project_id=?1 AND node_key=?2 AND deleted_at IS NULL",
            params![project_id, node_key],
            |r| r.get(0),
        )
        .ok();
    let id = match existing {
        Some(id) => {
            conn.execute(
                "UPDATE canvas_notes SET note=?1, updated_at=?2 WHERE id=?3",
                params![note, now, id],
            )?;
            id
        }
        None => {
            let id = new_id();
            conn.execute(
                "INSERT INTO canvas_notes (id, project_id, node_key, note, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?5)",
                params![id, project_id, node_key, note, now],
            )?;
            id
        }
    };
    upsert_search_index(conn, "canvas_note", &id, Some(project_id), node_key, note)?;
    Ok(CanvasNote {
        id,
        project_id: project_id.into(),
        node_key: node_key.into(),
        note: note.into(),
    })
}

pub fn filter_files_by_focus(
    conn: &Connection,
    project_id: &str,
    mode: &str,
    focus_file_id: Option<&str>,
) -> Result<HashSet<String>> {
    let all = list_file_refs(conn, project_id)?;
    let mut out = HashSet::new();
    match mode {
        "all" => {
            for f in all {
                out.insert(f.id);
            }
        }
        "living" | "frozen" | "record" => {
            for f in all {
                if f.lifecycle == mode {
                    out.insert(f.id);
                }
            }
        }
        "recent_7d" => {
            let cutoff = (chrono::Utc::now() - chrono::Duration::days(7))
                .format("%Y-%m-%dT%H:%M:%SZ")
                .to_string();
            let mut stmt = conn.prepare(
                "SELECT id FROM file_refs WHERE project_id=?1 AND deleted_at IS NULL AND updated_at >= ?2",
            )?;
            let rows = stmt.query_map(params![project_id, cutoff], |r| r.get::<_, String>(0))?;
            for r in rows {
                out.insert(r?);
            }
        }
        "chain" => {
            let seed = focus_file_id
                .ok_or_else(|| SloganError::Invalid("chain filter requires focus_file_id".into()))?;
            let rels = list_relations(conn, project_id)?;
            let mut adj: HashMap<String, Vec<String>> = HashMap::new();
            for rel in rels {
                adj.entry(rel.source_ref_id.clone())
                    .or_default()
                    .push(rel.target_ref_id.clone());
                adj.entry(rel.target_ref_id)
                    .or_default()
                    .push(rel.source_ref_id);
            }
            let mut q = VecDeque::new();
            out.insert(seed.to_string());
            q.push_back(seed.to_string());
            while let Some(cur) = q.pop_front() {
                if let Some(neighbors) = adj.get(&cur) {
                    for nxt in neighbors {
                        if out.insert(nxt.clone()) {
                            q.push_back(nxt.clone());
                        }
                    }
                }
            }
        }
        other if other.starts_with("role:") => {
            let role = &other["role:".len()..];
            for f in all {
                if f.role == role {
                    out.insert(f.id);
                }
            }
        }
        other => {
            return Err(SloganError::Invalid(format!(
                "unsupported focus filter mode: {other}"
            )));
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, projects};
    use tempfile::tempdir;

    #[test]
    fn test_multi_topic_virtual_ref_single_physical_file() {
        let conn = db::open_in_memory().unwrap();
        let d = tempdir().unwrap();
        let p = projects::create_project(
            &conn,
            &projects::CreateProjectInput {
                code: "P1".into(),
                name: "Demo".into(),
                description: "".into(),
                archetype: "general_rd".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let r = projects::add_project_root(&conn, &p.id, "main", true, "m1", d.path()).unwrap();
        let f = upsert_file_ref(
            &conn,
            &p.id,
            &r.id,
            r"spice\sim.cir",
            false,
            120,
            None,
            Some("abc"),
        )
        .unwrap();
        assert_eq!(f.rel_path, "spice/sim.cir");

        let t1 = create_topic(&conn, &p.id, None, "电源", None).unwrap();
        let t2 = create_topic(&conn, &p.id, None, "仿真", None).unwrap();
        link_file_to_topic(&conn, &p.id, &f.id, &t1.id).unwrap();
        link_file_to_topic(&conn, &p.id, &f.id, &t2.id).unwrap();

        let linked = list_topics_for_file(&conn, &f.id).unwrap();
        assert_eq!(linked.len(), 2);
        let updated = set_file_meta(
            &conn,
            &f.id,
            Some("living"),
            Some("sim_exp"),
            Some("主电源仿真"),
            None,
        )
        .unwrap();
        assert_eq!(updated.lifecycle, "living");
        assert_eq!(updated.role, "sim_exp");
    }

    #[test]
    fn test_five_relation_types_and_self_loop_rejected() {
        let conn = db::open_in_memory().unwrap();
        let d = tempdir().unwrap();
        let p = projects::create_project(
            &conn,
            &projects::CreateProjectInput {
                code: "P2".into(),
                name: "Rel".into(),
                description: "".into(),
                archetype: "general_rd".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let r = projects::add_project_root(&conn, &p.id, "main", true, "m1", d.path()).unwrap();
        let a = upsert_file_ref(&conn, &p.id, &r.id, "a.md", false, 10, None, None).unwrap();
        let b = upsert_file_ref(&conn, &p.id, &r.id, "b.cir", false, 10, None, None).unwrap();
        let c = upsert_file_ref(&conn, &p.id, &r.id, "c.png", false, 10, None, None).unwrap();

        assert!(create_relation(&conn, &p.id, &a.id, &a.id, "references", "self").is_err());
        create_relation(&conn, &p.id, &a.id, &b.id, "references", "依据").unwrap();
        create_relation(&conn, &p.id, &b.id, &c.id, "produces", "产出波形").unwrap();
        assert_eq!(list_relations(&conn, &p.id).unwrap().len(), 2);

        let chain = filter_files_by_focus(&conn, &p.id, "chain", Some(&b.id)).unwrap();
        assert!(chain.contains(&a.id) && chain.contains(&b.id) && chain.contains(&c.id));
    }
}
