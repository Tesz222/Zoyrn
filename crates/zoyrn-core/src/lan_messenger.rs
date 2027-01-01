//! IPOP-style zero-server LAN peer-to-peer text messaging & chunked file transfer over TCP
//! plus optional legacy IPMSG (UDP 2425) text packet sender for interoperability with classic
//! IPOP / FeiQ / IP Messenger clients on corporate intranets (including 129.168.x.x).

use crate::db::{new_id, now_iso};
use crate::error::{Result, ZoyrnError};
use crate::files::{set_file_meta, upsert_file_ref, FileRef};
use crate::fs_ops::{infer_role_from_standard_path, validate_under_standard_skeleton};
use crate::paths::{normalize_posix_rel_path, resolve_under_root};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub const DEFAULT_LAN_PORT: u16 = 37310;
pub const IPMSG_UDP_PORT: u16 = 2425;
pub const MAX_TEXT_BYTES: usize = 1024 * 1024; // 1 MB
pub const MAX_FILE_BYTES: u64 = 200 * 1024 * 1024; // 200 MB

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanMessageRecord {
    pub id: String,
    pub direction: String, // "incoming" | "outgoing"
    pub peer_ip: String,
    pub peer_name: String,
    pub kind: String, // "text" | "file"
    pub body: String,
    pub file_name: Option<String>,
    pub file_size: Option<u64>,
    pub file_path: Option<String>,
    pub sha256: Option<String>,
    pub sha256_verified: bool,
    pub protocol: String, // "zoyrn_tcp" | "ipmsg_udp"
    pub sent_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanMessengerStatus {
    pub listening: bool,
    pub port: u16,
    pub local_name: String,
    pub inbox_dir: String,
    pub message_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct WireHeader {
    kind: String, // "hello" | "text" | "file"
    id: Option<String>,
    from_name: String,
    from_ip: Option<String>,
    body: Option<String>,
    file_name: Option<String>,
    size_bytes: Option<u64>,
    sha256: Option<String>,
    sent_at: Option<String>,
}

/// Sanitize an untrusted remote filename so it can NEVER escape the LAN inbox directory.
pub fn sanitize_incoming_filename(raw: &str) -> String {
    let normalized = raw.replace('\\', "/");
    let base = normalized.rsplit('/').next().unwrap_or("received_file");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '\0') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        "received_file.bin".to_string()
    } else {
        trimmed.to_string()
    }
}

fn unique_dest_path(dir: &Path, filename: &str) -> PathBuf {
    let candidate = dir.join(filename);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = match filename.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
        _ => (filename, String::new()),
    };
    for i in 1..10_000u32 {
        let p = dir.join(format!("{stem}_{i}{ext}"));
        if !p.exists() {
            return p;
        }
    }
    dir.join(format!("{stem}_{}{ext}", new_id()))
}

fn sha256_file(path: &Path) -> Result<(String, u64)> {
    let mut f = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total = 0u64;
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }
    Ok((format!("{:x}", hasher.finalize()), total))
}

pub struct LanMessengerServer {
    pub port: u16,
    pub listening: bool,
    pub local_name: String,
    pub inbox_dir: PathBuf,
    pub messages: Arc<Mutex<Vec<LanMessageRecord>>>,
}

impl LanMessengerServer {
    /// Start a background TCP listener for incoming LAN text messages and files.
    pub fn start(bind_port: u16, local_name: String, inbox_dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&inbox_dir);
        let messages = Arc::new(Mutex::new(Vec::<LanMessageRecord>::new()));

        let listener = TcpListener::bind(("0.0.0.0", bind_port))
            .or_else(|_| TcpListener::bind(("0.0.0.0", 0)));

        match listener {
            Ok(l) => {
                let actual_port = l.local_addr().map(|a| a.port()).unwrap_or(bind_port);
                let msgs_clone = Arc::clone(&messages);
                let inbox_clone = inbox_dir.clone();
                let name_clone = local_name.clone();
                std::thread::spawn(move || {
                    for stream in l.incoming().flatten() {
                        let peer_ip = stream
                            .peer_addr()
                            .map(|a| a.ip().to_string())
                            .unwrap_or_else(|_| "unknown".into());
                        let m = Arc::clone(&msgs_clone);
                        let ib = inbox_clone.clone();
                        let nm = name_clone.clone();
                        std::thread::spawn(move || {
                            let _ = handle_client(stream, &peer_ip, &nm, &ib, &m);
                        });
                    }
                });
                Self {
                    port: actual_port,
                    listening: true,
                    local_name,
                    inbox_dir,
                    messages,
                }
            }
            Err(_) => Self {
                port: bind_port,
                listening: false,
                local_name,
                inbox_dir,
                messages,
            },
        }
    }

    pub fn status(&self) -> LanMessengerStatus {
        let count = self.messages.lock().map(|g| g.len()).unwrap_or(0);
        LanMessengerStatus {
            listening: self.listening,
            port: self.port,
            local_name: self.local_name.clone(),
            inbox_dir: self.inbox_dir.to_string_lossy().into_owned(),
            message_count: count,
        }
    }

    pub fn list_messages(&self) -> Vec<LanMessageRecord> {
        self.messages
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub fn push_message(&self, rec: LanMessageRecord) {
        if let Ok(mut guard) = self.messages.lock() {
            guard.push(rec);
            if guard.len() > 500 {
                let drop_count = guard.len() - 500;
                guard.drain(0..drop_count);
            }
        }
    }
}

fn handle_client(
    mut stream: TcpStream,
    peer_ip: &str,
    local_name: &str,
    inbox_dir: &Path,
    messages: &Arc<Mutex<Vec<LanMessageRecord>>>,
) -> Result<()> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));

    let mut reader = BufReader::new(stream.try_clone()?);
    let mut header_line = String::new();
    let n = reader.read_line(&mut header_line)?;
    if n == 0 || header_line.len() > MAX_TEXT_BYTES {
        return Ok(());
    }

    let hdr: WireHeader = serde_json::from_str(header_line.trim())
        .map_err(|e| ZoyrnError::Invalid(format!("invalid LAN message header: {e}")))?;

    match hdr.kind.as_str() {
        "hello" => {
            let resp = serde_json::json!({
                "ok": true,
                "name": local_name,
                "version": env!("CARGO_PKG_VERSION"),
            });
            writeln!(stream, "{resp}")?;
        }
        "text" => {
            let body = hdr.body.unwrap_or_default();
            let rec = LanMessageRecord {
                id: hdr.id.unwrap_or_else(new_id),
                direction: "incoming".into(),
                peer_ip: peer_ip.to_string(),
                peer_name: hdr.from_name,
                kind: "text".into(),
                body,
                file_name: None,
                file_size: None,
                file_path: None,
                sha256: None,
                sha256_verified: false,
                protocol: "zoyrn_tcp".into(),
                sent_at: hdr.sent_at.unwrap_or_else(now_iso),
            };
            if let Ok(mut g) = messages.lock() {
                g.push(rec);
            }
            writeln!(stream, "{{\"ok\":true}}")?;
        }
        "file" => {
            let size = hdr.size_bytes.unwrap_or(0);
            if size > MAX_FILE_BYTES {
                writeln!(
                    stream,
                    "{{\"ok\":false,\"error\":\"file exceeds 200MB transfer cap\"}}"
                )?;
                return Ok(());
            }
            let safe_name = sanitize_incoming_filename(
                hdr.file_name.as_deref().unwrap_or("received_file.bin"),
            );
            std::fs::create_dir_all(inbox_dir)?;
            let dest_path = unique_dest_path(inbox_dir, &safe_name);
            let mut out = std::fs::File::create(&dest_path)?;
            let mut hasher = Sha256::new();
            let mut remaining = size;
            let mut buf = [0u8; 64 * 1024];
            while remaining > 0 {
                let to_read = (remaining as usize).min(buf.len());
                let read_n = reader.read(&mut buf[..to_read])?;
                if read_n == 0 {
                    break;
                }
                out.write_all(&buf[..read_n])?;
                hasher.update(&buf[..read_n]);
                remaining -= read_n as u64;
            }
            out.flush()?;
            let computed = format!("{:x}", hasher.finalize());
            let verified = hdr
                .sha256
                .as_deref()
                .map(|expected| expected.eq_ignore_ascii_case(&computed))
                .unwrap_or(true)
                && remaining == 0;

            let rec = LanMessageRecord {
                id: hdr.id.unwrap_or_else(new_id),
                direction: "incoming".into(),
                peer_ip: peer_ip.to_string(),
                peer_name: hdr.from_name,
                kind: "file".into(),
                body: hdr.body.unwrap_or_default(),
                file_name: Some(safe_name),
                file_size: Some(size - remaining),
                file_path: Some(dest_path.to_string_lossy().into_owned()),
                sha256: Some(computed),
                sha256_verified: verified,
                protocol: "zoyrn_tcp".into(),
                sent_at: hdr.sent_at.unwrap_or_else(now_iso),
            };
            if let Ok(mut g) = messages.lock() {
                g.push(rec);
            }
            writeln!(
                stream,
                "{}",
                serde_json::json!({ "ok": true, "sha256_verified": verified })
            )?;
        }
        _ => {
            writeln!(stream, "{{\"ok\":false,\"error\":\"unknown kind\"}}")?;
        }
    }
    Ok(())
}

/// Send a Zoyrn TCP text message directly to a LAN peer.
pub fn send_lan_text(
    target_ip: &str,
    target_port: u16,
    sender_name: &str,
    body: &str,
) -> Result<LanMessageRecord> {
    if body.trim().is_empty() {
        return Err(ZoyrnError::Invalid("消息内容不能为空".into()));
    }
    let addr: SocketAddr = format!("{}:{target_port}", target_ip.trim())
        .parse()
        .map_err(|_| ZoyrnError::Invalid(format!("无效的目标地址: {target_ip}:{target_port}")))?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(3))
        .map_err(|e| ZoyrnError::Invalid(format!("无法连接内网主机 {addr}：{e}")))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let id = new_id();
    let sent_at = now_iso();
    let hdr = WireHeader {
        kind: "text".into(),
        id: Some(id.clone()),
        from_name: sender_name.to_string(),
        from_ip: None,
        body: Some(body.to_string()),
        file_name: None,
        size_bytes: None,
        sha256: None,
        sent_at: Some(sent_at.clone()),
    };
    let json_hdr = serde_json::to_string(&hdr)
        .map_err(|e| ZoyrnError::Invalid(format!("serialize header failed: {e}")))?;
    writeln!(stream, "{json_hdr}")?;
    stream.flush()?;

    let mut resp = String::new();
    let mut reader = BufReader::new(stream);
    let _ = reader.read_line(&mut resp);

    Ok(LanMessageRecord {
        id,
        direction: "outgoing".into(),
        peer_ip: target_ip.trim().to_string(),
        peer_name: target_ip.trim().to_string(),
        kind: "text".into(),
        body: body.to_string(),
        file_name: None,
        file_size: None,
        file_path: None,
        sha256: None,
        sha256_verified: false,
        protocol: "zoyrn_tcp".into(),
        sent_at,
    })
}

/// Send a classic IPMSG / FeiQ / IPOP compatible UDP 2425 plain text message packet.
pub fn send_ipmsg_udp_text(
    target_ip: &str,
    sender_name: &str,
    body: &str,
) -> Result<LanMessageRecord> {
    if body.trim().is_empty() {
        return Err(ZoyrnError::Invalid("消息内容不能为空".into()));
    }
    let addr: SocketAddr = format!("{}:{IPMSG_UDP_PORT}", target_ip.trim())
        .parse()
        .map_err(|_| ZoyrnError::Invalid(format!("无效的目标 IP: {target_ip}")))?;
    let sock = UdpSocket::bind("0.0.0.0:0")?;
    let pkt_no = chrono::Utc::now().timestamp_millis();
    // IPMSG v1 protocol: version:packetNo:senderName:senderHost:command(IPMSG_SENDMSG=0x20):message
    let payload = format!("1:{pkt_no}:{sender_name}:zoyrn-pc:32:{body}");
    sock.send_to(payload.as_bytes(), addr)?;

    Ok(LanMessageRecord {
        id: new_id(),
        direction: "outgoing".into(),
        peer_ip: target_ip.trim().to_string(),
        peer_name: target_ip.trim().to_string(),
        kind: "text".into(),
        body: body.to_string(),
        file_name: None,
        file_size: None,
        file_path: None,
        sha256: None,
        sha256_verified: false,
        protocol: "ipmsg_udp".into(),
        sent_at: now_iso(),
    })
}

/// Stream a local file directly over TCP to a LAN peer with SHA-256 integrity verification.
pub fn send_lan_file(
    target_ip: &str,
    target_port: u16,
    sender_name: &str,
    local_file_path: &Path,
    note: &str,
) -> Result<LanMessageRecord> {
    if !local_file_path.exists() || !local_file_path.is_file() {
        return Err(ZoyrnError::NotFound(format!(
            "待发送文件不存在: {}",
            local_file_path.display()
        )));
    }
    let (digest, size_bytes) = sha256_file(local_file_path)?;
    if size_bytes > MAX_FILE_BYTES {
        return Err(ZoyrnError::Invalid(
            "单次直传文件不能超过 200 MB".into(),
        ));
    }
    let file_name = local_file_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file.bin")
        .to_string();

    let addr: SocketAddr = format!("{}:{target_port}", target_ip.trim())
        .parse()
        .map_err(|_| ZoyrnError::Invalid(format!("无效的目标地址: {target_ip}:{target_port}")))?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(4))
        .map_err(|e| ZoyrnError::Invalid(format!("无法连接目标主机 {addr}：{e}")))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(60)));

    let id = new_id();
    let sent_at = now_iso();
    let hdr = WireHeader {
        kind: "file".into(),
        id: Some(id.clone()),
        from_name: sender_name.to_string(),
        from_ip: None,
        body: Some(note.to_string()),
        file_name: Some(file_name.clone()),
        size_bytes: Some(size_bytes),
        sha256: Some(digest.clone()),
        sent_at: Some(sent_at.clone()),
    };
    let json_hdr = serde_json::to_string(&hdr)
        .map_err(|e| ZoyrnError::Invalid(format!("serialize file header failed: {e}")))?;
    writeln!(stream, "{json_hdr}")?;

    let mut file = std::fs::File::open(local_file_path)?;
    std::io::copy(&mut file, &mut stream)?;
    stream.flush()?;

    let mut resp_line = String::new();
    let mut reader = BufReader::new(stream);
    let _ = reader.read_line(&mut resp_line);
    let verified = serde_json::from_str::<serde_json::Value>(resp_line.trim())
        .ok()
        .and_then(|v| v.get("sha256_verified").and_then(|b| b.as_bool()))
        .unwrap_or(false);

    Ok(LanMessageRecord {
        id,
        direction: "outgoing".into(),
        peer_ip: target_ip.trim().to_string(),
        peer_name: target_ip.trim().to_string(),
        kind: "file".into(),
        body: note.to_string(),
        file_name: Some(file_name),
        file_size: Some(size_bytes),
        file_path: Some(local_file_path.to_string_lossy().into_owned()),
        sha256: Some(digest),
        sha256_verified: verified,
        protocol: "zoyrn_tcp".into(),
        sent_at,
    })
}

/// Place a received LAN file directly into a project's fixed 7-tier standard directory (01_Spec..07_Deliverable).
pub fn place_received_lan_file(
    conn: &Connection,
    project_id: &str,
    root_id: &str,
    root_dir: &Path,
    received_abs_path: &Path,
    target_std_dir: &str,
) -> Result<FileRef> {
    if !received_abs_path.exists() || !received_abs_path.is_file() {
        return Err(ZoyrnError::NotFound(format!(
            "待归位文件不存在: {}",
            received_abs_path.display()
        )));
    }
    let clean_dir = normalize_posix_rel_path(target_std_dir)?;
    validate_under_standard_skeleton(&clean_dir, true)?;

    let raw_name = received_abs_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("lan_file.bin");
    let safe_name = sanitize_incoming_filename(raw_name);

    let target_abs_dir = resolve_under_root(root_dir, &clean_dir)?;
    std::fs::create_dir_all(&target_abs_dir)?;
    let dest_abs = unique_dest_path(&target_abs_dir, &safe_name);
    let final_name = dest_abs
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&safe_name);
    let rel_path = normalize_posix_rel_path(&format!("{clean_dir}/{final_name}"))?;

    std::fs::copy(received_abs_path, &dest_abs)?;
    let (fp, size) = sha256_file(&dest_abs)?;
    let now = now_iso();
    let f = upsert_file_ref(
        conn,
        project_id,
        root_id,
        &rel_path,
        false,
        size as i64,
        Some(&now),
        Some(&fp),
    )?;
    let f = if let Some(role) = infer_role_from_standard_path(&rel_path) {
        set_file_meta(conn, &f.id, None, Some(role), None, None)?
    } else {
        f
    };
    conn.execute(
        "INSERT INTO change_logs (id, project_id, file_ref_id, summary, diff_excerpt, source, created_at) VALUES (?1, ?2, ?3, ?4, '', 'manual', ?5)",
        params![
            new_id(),
            project_id,
            &f.id,
            format!("内网接收文件归位: {rel_path}"),
            now_iso()
        ],
    )?;
    Ok(f)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_file;
    use crate::fs_ops::scaffold_standard_project_dirs;
    use crate::projects::{add_project_root, create_project, CreateProjectInput};
    use tempfile::tempdir;

    #[test]
    fn test_sanitize_incoming_filename_blocks_traversal() {
        assert_eq!(sanitize_incoming_filename("../../evil.exe"), "evil.exe");
        assert_eq!(
            sanitize_incoming_filename(r"C:\Windows\System32\bad:file?.bin"),
            "bad_file_.bin"
        );
    }

    #[test]
    fn test_lan_p2p_text_file_transfer_and_place_into_standard_dir() {
        let tmp = tempdir().unwrap();
        let inbox = tmp.path().join("lan_inbox");
        let server = LanMessengerServer::start(0, "bench-rx".into(), inbox.clone());
        assert!(server.listening);

        // 1. Send real TCP text message
        let sent_txt = send_lan_text("127.0.0.1", server.port, "bench-tx", "请核对 3.3V 纹波波形").unwrap();
        assert_eq!(sent_txt.kind, "text");

        // 2. Send real binary file over TCP with SHA-256 verification
        let src_file = tmp.path().join("scope_129_net.bin");
        std::fs::write(&src_file, b"ZOYRN-WAVEFORM-DATA-1234567890").unwrap();
        let sent_file = send_lan_file(
            "127.0.0.1",
            server.port,
            "bench-tx",
            &src_file,
            "示波器实测文件",
        )
        .unwrap();
        assert!(sent_file.sha256_verified);

        // Wait briefly for server handler thread to commit record
        std::thread::sleep(Duration::from_millis(80));
        let received = server.list_messages();
        assert_eq!(received.len(), 2);
        let rx_file = received.iter().find(|m| m.kind == "file").unwrap();
        assert!(rx_file.sha256_verified);
        let rx_path = PathBuf::from(rx_file.file_path.as_ref().unwrap());
        assert_eq!(
            std::fs::read(&rx_path).unwrap(),
            b"ZOYRN-WAVEFORM-DATA-1234567890"
        );

        // 3. Place received file straight into project's 05_Test_Verify standard dir
        let proj_root = tmp.path().join("proj");
        std::fs::create_dir_all(&proj_root).unwrap();
        let conn = open_file(&tmp.path().join("m.db")).unwrap();
        let p = create_project(
            &conn,
            &CreateProjectInput {
                code: "PRJ-LAN".into(),
                name: "LanProj".into(),
                description: String::new(),
                archetype: "hardware_fpga".into(),
                domain_packs: vec![],
            },
        )
        .unwrap();
        let r = add_project_root(&conn, &p.id, "main", true, "m1", &proj_root).unwrap();
        scaffold_standard_project_dirs(&conn, &p.id, &r.id, &proj_root).unwrap();

        let placed = place_received_lan_file(
            &conn,
            &p.id,
            &r.id,
            &proj_root,
            &rx_path,
            "05_Test_Verify",
        )
        .unwrap();
        assert_eq!(placed.rel_path, "05_Test_Verify/scope_129_net.bin");
        assert_eq!(placed.role, "test_report");
        assert!(proj_root.join("05_Test_Verify/scope_129_net.bin").is_file());
    }
}
