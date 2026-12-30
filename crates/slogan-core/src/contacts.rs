use crate::db::{new_id, now_iso, upsert_search_index};
use crate::error::{Result, SloganError};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Organization {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Contact {
    pub id: String,
    pub org_id: Option<String>,
    pub name: String,
    pub role: String,
    pub phone: String,
    pub email: String,
    pub lan_ip: Option<String>,
    pub lan_mac: Option<String>,
    pub lan_hostname: Option<String>,
    pub lan_vendor: Option<String>,
    pub last_seen_at: Option<String>,
    pub note: String,
}

const CONTACT_COLS: &str = "id, org_id, name, role, phone, email, lan_ip, lan_mac, lan_hostname, lan_vendor, last_seen_at, note";

fn row_to_contact(r: &rusqlite::Row) -> rusqlite::Result<Contact> {
    Ok(Contact {
        id: r.get(0)?,
        org_id: r.get(1)?,
        name: r.get(2)?,
        role: r.get(3)?,
        phone: r.get(4)?,
        email: r.get(5)?,
        lan_ip: r.get(6)?,
        lan_mac: r.get(7)?,
        lan_hostname: r.get(8)?,
        lan_vendor: r.get(9)?,
        last_seen_at: r.get(10)?,
        note: r.get(11)?,
    })
}

pub fn create_org(conn: &Connection, name: &str, kind: &str) -> Result<Organization> {
    if name.trim().is_empty() {
        return Err(SloganError::Invalid("org name cannot be empty".into()));
    }
    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO organizations (id, name, kind, created_at, updated_at) VALUES (?1,?2,?3,?4,?4)",
        params![id, name.trim(), kind, now],
    )?;
    Ok(Organization {
        id,
        name: name.trim().into(),
        kind: kind.into(),
        note: String::new(),
    })
}

pub fn get_contact(conn: &Connection, id: &str) -> Result<Contact> {
    conn.query_row(
        &format!("SELECT {CONTACT_COLS} FROM contacts WHERE id=?1 AND deleted_at IS NULL"),
        [id],
        row_to_contact,
    )
    .map_err(|_| SloganError::NotFound(format!("contact {id}")))
}

pub fn create_contact(
    conn: &Connection,
    org_id: Option<&str>,
    name: &str,
    role: &str,
    phone: &str,
    email: &str,
) -> Result<Contact> {
    if name.trim().is_empty() {
        return Err(SloganError::Invalid("contact name cannot be empty".into()));
    }
    let id = new_id();
    let now = now_iso();
    conn.execute(
        "INSERT INTO contacts (id, org_id, name, role, phone, email, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?7)",
        params![id, org_id, name.trim(), role.trim(), phone.trim(), email.trim(), now],
    )?;
    upsert_search_index(
        conn,
        "contact",
        &id,
        None,
        name.trim(),
        &format!("{} {} {}", role.trim(), phone.trim(), email.trim()),
    )?;
    get_contact(conn, &id)
}

pub fn list_contacts(conn: &Connection) -> Result<Vec<Contact>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {CONTACT_COLS} FROM contacts WHERE deleted_at IS NULL ORDER BY updated_at DESC"
    ))?;
    let rows = stmt.query_map([], row_to_contact)?;
    Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
}

pub fn bind_lan_host_to_contact(
    conn: &Connection,
    contact_id: &str,
    ip: &str,
    mac: Option<&str>,
    hostname: Option<&str>,
    vendor: Option<&str>,
) -> Result<Contact> {
    let now = now_iso();
    conn.execute(
        "UPDATE contacts SET lan_ip=?1, lan_mac=?2, lan_hostname=?3, lan_vendor=?4, last_seen_at=?5, updated_at=?5 WHERE id=?6 AND deleted_at IS NULL",
        params![ip, mac, hostname, vendor, now, contact_id],
    )?;
    let c = get_contact(conn, contact_id)?;
    upsert_search_index(
        conn,
        "contact",
        &c.id,
        None,
        &c.name,
        &format!(
            "{} {} {} {}",
            c.role,
            c.lan_ip.as_deref().unwrap_or(""),
            c.lan_hostname.as_deref().unwrap_or(""),
            c.lan_mac.as_deref().unwrap_or("")
        ),
    )?;
    Ok(c)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    #[test]
    fn test_contact_crud_and_lan_bind() {
        let conn = db::open_in_memory().unwrap();
        let org = create_org(&conn, "TI技术支持", "vendor_fae").unwrap();
        let c = create_contact(
            &conn,
            Some(&org.id),
            "张工",
            "电源FAE",
            "13800001111",
            "z@ti.local",
        )
        .unwrap();
        let bound = bind_lan_host_to_contact(
            &conn,
            &c.id,
            "192.168.1.42",
            Some("00:1E:10:AA:BB:CC"),
            Some("lab-pc-01"),
            Some("Huawei"),
        )
        .unwrap();
        assert_eq!(bound.lan_ip.as_deref(), Some("192.168.1.42"));
        assert_eq!(list_contacts(&conn).unwrap().len(), 1);
    }
}
