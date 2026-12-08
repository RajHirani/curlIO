//! Local request history: newest first, capped, stored as one JSON file in the
//! app data dir (not in the workspace, so it never lands in a git repo).
//! Entries hold request metadata only, never response bodies or secrets.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde_json::Value;
use tauri::{AppHandle, Manager};

const MAX_ENTRIES: usize = 200;
/// Serialises read-modify-write cycles so overlapping sends don't lose entries.
static LOCK: Mutex<()> = Mutex::new(());

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("history.json"))
}

fn load(path: &PathBuf) -> Vec<Value> {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn store(path: &PathBuf, entries: &[Value]) -> Result<(), String> {
    let text = serde_json::to_string(entries).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn history_list(app: AppHandle) -> Result<Vec<Value>, String> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    Ok(load(&file(&app)?))
}

#[tauri::command]
pub fn history_add(app: AppHandle, entry: Value) -> Result<(), String> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = file(&app)?;
    let mut entries = load(&path);
    entries.insert(0, entry);
    entries.truncate(MAX_ENTRIES);
    store(&path, &entries)
}

#[tauri::command]
pub fn history_delete(app: AppHandle, id: u64) -> Result<(), String> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = file(&app)?;
    let mut entries = load(&path);
    entries.retain(|e| e.get("id").and_then(Value::as_u64) != Some(id));
    store(&path, &entries)
}

#[tauri::command]
pub fn history_clear(app: AppHandle) -> Result<(), String> {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    store(&file(&app)?, &[])
}
