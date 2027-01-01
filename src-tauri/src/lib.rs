use rusqlite::Connection;
use serde::Serialize;
use zoyrn_core::{
    db,
    files::{self, FileRef},
    fs_ops::{
        self, DeleteResult, FilePreview, MigrateReport, MoveResult, ScannedKnowledgeFile,
        ScannedLibraryFile,
    },
    lan_messenger::{self, LanMessageRecord, LanMessengerServer, LanMessengerStatus},
    lan_scan::{self, HostDiagResult, LanHost, LocalNicInfo},
    projects::{self, CreateProjectInput},
    relations_ai::{self, RelationProposal},
    shadow_git::{self, ShadowBkStatus},
    watcher::{self, ScanReport},
};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

pub struct AppState {
    pub db: Mutex<Connection>,
    pub lan_server: LanMessengerServer,
}

#[derive(Debug, Clone, Serialize)]
pub struct MountScanResult {
    pub project_id: String,
    pub root_id: String,
    pub root_dir: String,
    pub report: ScanReport,
    pub files: Vec<FileRef>,
}

fn lock_db<'a>(
    state: &'a State<'_, AppState>,
) -> Result<std::sync::MutexGuard<'a, Connection>, String> {
    state
        .db
        .lock()
        .map_err(|_| "数据库互斥锁已被占用".to_string())
}

#[tauri::command]
fn mount_and_scan_project_dir(
    state: State<'_, AppState>,
    project_code: String,
    project_name: String,
    archetype: String,
    root_dir: String,
) -> Result<MountScanResult, String> {
    let dir = PathBuf::from(root_dir.trim());
    if !dir.exists() || !dir.is_dir() {
        return Err(format!("本地目录不存在或不是文件夹: {}", dir.display()));
    }
    let conn = lock_db(&state)?;
    let existing = projects::list_projects(&conn)
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|p| p.code == project_code || p.name == project_name);

    let proj = match existing {
        Some(p) => p,
        None => projects::create_project(
            &conn,
            &CreateProjectInput {
                code: project_code,
                name: project_name,
                description: String::new(),
                archetype: if projects::VALID_ARCHETYPES.contains(&archetype.as_str()) {
                    archetype
                } else {
                    "general_rd".into()
                },
                domain_packs: vec![],
            },
        )
        .map_err(|e| e.to_string())?,
    };

    let root = projects::add_project_root(&conn, &proj.id, "main", true, "local-pc", &dir)
        .map_err(|e| e.to_string())?;
    // Auto-scaffold fixed 7-tier standard directories (01_Spec..07_Deliverable), leaving legacy files untouched
    fs_ops::scaffold_standard_project_dirs(&conn, &proj.id, &root.id, &dir)
        .map_err(|e| e.to_string())?;
    let report = watcher::scan_project_root(&conn, &proj.id, &root.id, &dir, &[])
        .map_err(|e| e.to_string())?;
    let mut scanned_files = files::list_file_refs(&conn, &proj.id).map_err(|e| e.to_string())?;
    for f in &mut scanned_files {
        if let Some(inferred) = fs_ops::infer_role_from_standard_path(&f.rel_path) {
            if f.role == "reference" && inferred != "reference" {
                if let Ok(updated) =
                    files::set_file_meta(&conn, &f.id, None, Some(inferred), None, None)
                {
                    *f = updated;
                }
            }
        }
    }

    Ok(MountScanResult {
        project_id: proj.id,
        root_id: root.id,
        root_dir: dir.to_string_lossy().into_owned(),
        report,
        files: scanned_files,
    })
}

#[tauri::command]
fn scaffold_standard_dirs(
    state: State<'_, AppState>,
    project_id: String,
    root_id: String,
    root_dir: String,
) -> Result<Vec<FileRef>, String> {
    let conn = lock_db(&state)?;
    fs_ops::scaffold_standard_project_dirs(&conn, &project_id, &root_id, &PathBuf::from(root_dir))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn discover_document_relations(
    state: State<'_, AppState>,
    project_id: String,
    root_dir: String,
    include_ai: bool,
) -> Result<Vec<RelationProposal>, String> {
    let conn = lock_db(&state)?;
    relations_ai::discover_relation_proposals(
        &conn,
        &project_id,
        &PathBuf::from(root_dir),
        include_ai,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn sync_project_shadow_bk(
    state: State<'_, AppState>,
    project_code: String,
    project_name: String,
    root_dir: String,
    commit_message: String,
) -> Result<ShadowBkStatus, String> {
    let dir = PathBuf::from(root_dir.trim());
    if !dir.exists() || !dir.is_dir() {
        return Err(format!("本地源目录不存在: {}", dir.display()));
    }
    let conn = lock_db(&state)?;
    let existing = projects::list_projects(&conn)
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|p| p.code == project_code || p.name == project_name);

    let proj = match existing {
        Some(p) => p,
        None => projects::create_project(
            &conn,
            &CreateProjectInput {
                code: project_code,
                name: project_name,
                description: String::new(),
                archetype: "general_rd".into(),
                domain_packs: vec![],
            },
        )
        .map_err(|e| e.to_string())?,
    };

    let threshold_bytes = (proj.bk_large_file_mb.max(1) as u64) * 1024 * 1024;
    shadow_git::init_and_sync_shadow_bk(
        &conn,
        &proj.id,
        &dir,
        "main",
        None,
        threshold_bytes,
        if commit_message.trim().is_empty() {
            "Zoyrn shadow backup sync"
        } else {
            commit_message.trim()
        },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_read_preview(root_dir: String, rel_path: String) -> Result<FilePreview, String> {
    fs_ops::fs_read_preview(&PathBuf::from(root_dir), &rel_path, 128 * 1024)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_create_dir(
    state: State<'_, AppState>,
    project_id: String,
    root_id: String,
    root_dir: String,
    rel_path: String,
) -> Result<FileRef, String> {
    let conn = lock_db(&state)?;
    fs_ops::fs_create_dir(
        &conn,
        &project_id,
        &root_id,
        &PathBuf::from(root_dir),
        &rel_path,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_create_file(
    state: State<'_, AppState>,
    project_id: String,
    root_id: String,
    root_dir: String,
    rel_path: String,
    content: String,
) -> Result<FileRef, String> {
    let conn = lock_db(&state)?;
    fs_ops::fs_create_file(
        &conn,
        &project_id,
        &root_id,
        &PathBuf::from(root_dir),
        &rel_path,
        &content,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_rename_or_move(
    state: State<'_, AppState>,
    project_id: String,
    root_dir: String,
    file_ref_id: String,
    new_rel_path: String,
    force_frozen: bool,
) -> Result<MoveResult, String> {
    let conn = lock_db(&state)?;
    fs_ops::fs_rename_or_move(
        &conn,
        &project_id,
        &PathBuf::from(root_dir),
        &file_ref_id,
        &new_rel_path,
        force_frozen,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn fs_delete_to_trash(
    state: State<'_, AppState>,
    project_id: String,
    root_dir: String,
    file_ref_id: String,
    force_frozen: bool,
) -> Result<DeleteResult, String> {
    let conn = lock_db(&state)?;
    fs_ops::fs_delete_to_trash(
        &conn,
        &project_id,
        &PathBuf::from(root_dir),
        &file_ref_id,
        force_frozen,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn lan_detect_nics() -> Result<Vec<LocalNicInfo>, String> {
    tauri::async_runtime::spawn_blocking(lan_scan::detect_local_nics)
        .await
        .map_err(|e| format!("网卡识别异常: {e}"))
}

#[tauri::command]
async fn lan_scan_start(
    cidr: String,
    ports: Vec<u16>,
    allow_custom_intranet: Option<bool>,
) -> Result<Vec<LanHost>, String> {
    let allow_custom = allow_custom_intranet.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        lan_scan::scan_lan_with_options(&cidr, &ports, 180, allow_custom)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("内网检索后台任务异常: {e}"))?
}

#[tauri::command]
async fn lan_diagnose_host(ip: String, ports: Vec<u16>) -> Result<HostDiagResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        lan_scan::ping_and_probe_host(&ip, &ports).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("主机连通性诊断异常: {e}"))?
}

#[tauri::command]
fn lan_messenger_status(state: State<'_, AppState>) -> Result<LanMessengerStatus, String> {
    Ok(state.lan_server.status())
}

#[tauri::command]
fn lan_poll_messages(state: State<'_, AppState>) -> Result<Vec<LanMessageRecord>, String> {
    Ok(state.lan_server.list_messages())
}

#[tauri::command]
async fn lan_send_text(
    state: State<'_, AppState>,
    target_ip: String,
    target_port: Option<u16>,
    sender_name: String,
    body: String,
    use_ipmsg_udp: Option<bool>,
) -> Result<LanMessageRecord, String> {
    let port = target_port.unwrap_or(lan_messenger::DEFAULT_LAN_PORT);
    let ipmsg = use_ipmsg_udp.unwrap_or(false);
    let rec = tauri::async_runtime::spawn_blocking(move || {
        if ipmsg {
            lan_messenger::send_ipmsg_udp_text(&target_ip, &sender_name, &body)
        } else {
            lan_messenger::send_lan_text(&target_ip, port, &sender_name, &body)
        }
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("发送消息异常: {e}"))??;
    state.lan_server.push_message(rec.clone());
    Ok(rec)
}

#[tauri::command]
async fn lan_send_file(
    state: State<'_, AppState>,
    target_ip: String,
    target_port: Option<u16>,
    sender_name: String,
    local_file_path: String,
    note: String,
) -> Result<LanMessageRecord, String> {
    let port = target_port.unwrap_or(lan_messenger::DEFAULT_LAN_PORT);
    let rec = tauri::async_runtime::spawn_blocking(move || {
        lan_messenger::send_lan_file(
            &target_ip,
            port,
            &sender_name,
            &PathBuf::from(local_file_path),
            &note,
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("发送文件异常: {e}"))??;
    state.lan_server.push_message(rec.clone());
    Ok(rec)
}

#[tauri::command]
fn lan_place_received_file(
    state: State<'_, AppState>,
    project_id: String,
    root_id: String,
    root_dir: String,
    received_abs_path: String,
    target_std_dir: String,
) -> Result<FileRef, String> {
    let conn = lock_db(&state)?;
    lan_messenger::place_received_lan_file(
        &conn,
        &project_id,
        &root_id,
        &PathBuf::from(root_dir),
        &PathBuf::from(received_abs_path),
        &target_std_dir,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn migrate_workspace_dir(old_dir: String, new_dir: String) -> Result<MigrateReport, String> {
    fs_ops::migrate_directory_contents(&PathBuf::from(old_dir), &PathBuf::from(new_dir))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn scan_library_dir(dir: String) -> Result<Vec<ScannedLibraryFile>, String> {
    fs_ops::scan_library_directory(&PathBuf::from(dir)).map_err(|e| e.to_string())
}

#[tauri::command]
fn scan_knowledge_dir(dir: String) -> Result<Vec<ScannedKnowledgeFile>, String> {
    fs_ops::scan_knowledge_directory(&PathBuf::from(dir)).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("zoyrn"));
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open_file(&data_dir.join("zoyrn.db"))
                .map_err(|e| std::io::Error::other(e.to_string()))?;
            let host_name = std::env::var("COMPUTERNAME")
                .or_else(|_| std::env::var("HOSTNAME"))
                .unwrap_or_else(|_| "Zoyrn-Engineer".into());
            let lan_server = LanMessengerServer::start(
                lan_messenger::DEFAULT_LAN_PORT,
                host_name,
                data_dir.join("lan_inbox"),
            );
            app.manage(AppState {
                db: Mutex::new(conn),
                lan_server,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            mount_and_scan_project_dir,
            scaffold_standard_dirs,
            discover_document_relations,
            sync_project_shadow_bk,
            fs_read_preview,
            fs_create_dir,
            fs_create_file,
            fs_rename_or_move,
            fs_delete_to_trash,
            lan_detect_nics,
            lan_scan_start,
            lan_diagnose_host,
            lan_messenger_status,
            lan_poll_messages,
            lan_send_text,
            lan_send_file,
            lan_place_received_file,
            migrate_workspace_dir,
            scan_library_dir,
            scan_knowledge_dir,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Zoyrn desktop application");
}
