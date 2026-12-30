use rusqlite::Connection;
use slogan_core::{
    db,
    files::FileRef,
    fs_ops::{self, DeleteResult, MoveResult},
    lan_scan::{self, LanHost},
};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

pub struct AppState {
    pub db: Mutex<Connection>,
}

fn lock_db<'a>(state: &'a State<'_, AppState>) -> Result<std::sync::MutexGuard<'a, Connection>, String> {
    state
        .db
        .lock()
        .map_err(|_| "数据库互斥锁已被占用".to_string())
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
    fs_ops::fs_create_dir(&conn, &project_id, &root_id, &PathBuf::from(root_dir), &rel_path)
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
fn lan_scan_start(cidr: String, ports: Vec<u16>) -> Result<Vec<LanHost>, String> {
    lan_scan::scan_private_lan(&cidr, &ports, 200).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("slogan"));
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open_file(&data_dir.join("slogan.db"))
                .map_err(|e| std::io::Error::other(e.to_string()))?;
            app.manage(AppState {
                db: Mutex::new(conn),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fs_create_dir,
            fs_create_file,
            fs_rename_or_move,
            fs_delete_to_trash,
            lan_scan_start,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Slogan desktop application");
}
