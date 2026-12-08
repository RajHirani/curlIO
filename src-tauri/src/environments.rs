//! Variable sets: global, named environments and per-collection variables.
//!
//! Layout under the workspace root:
//!   .curlio/globals.json                 global variables
//!   .curlio/environments/<name>.json     one file per named environment
//!   <collection>/.collection.json        variables of a top-level collection
//!
//! Dot-prefixed entries are hidden from the collection tree, so none of these
//! show up as requests. Every file is `{ "version", "variables": [...] }` where a
//! variable is `{ enabled, name, value }`. Values are stored as plain text, so
//! they are committed with the collection.

use std::fs;
use std::path::PathBuf;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::storage::{root, valid_segment};

/// Version of the variables file format.
const FORMAT_VERSION: u64 = 1;

fn env_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(root(app)?.join(".curlio").join("environments"))
}

/// Maps a scope + name to its file. `name` is ignored for "global".
fn file_for(app: &AppHandle, scope: &str, name: &str) -> Result<PathBuf, String> {
    match scope {
        "global" => Ok(root(app)?.join(".curlio").join("globals.json")),
        "environment" => {
            valid_segment(name)?;
            Ok(env_dir(app)?.join(format!("{name}.json")))
        }
        "collection" => {
            valid_segment(name)?;
            let dir = root(app)?.join(name);
            if !dir.is_dir() {
                return Err(format!("Collection '{name}' does not exist"));
            }
            Ok(dir.join(".collection.json"))
        }
        _ => Err(format!("Unknown scope '{scope}'")),
    }
}

fn write_atomic(file: &PathBuf, data: &Value) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(data).map_err(|e| e.to_string())? + "\n";
    let tmp = file.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| format!("Cannot save variables: {e}"))?;
    fs::rename(&tmp, file).map_err(|e| format!("Cannot save variables: {e}"))
}

/// Names of all environments, sorted case-insensitively.
#[tauri::command]
pub fn env_list(app: AppHandle) -> Result<Vec<String>, String> {
    let dir = env_dir(&app)?;
    let mut names: Vec<String> = fs::read_dir(&dir)
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| e.file_name().to_string_lossy().strip_suffix(".json").map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    names.sort_by_key(|n| n.to_lowercase());
    Ok(names)
}

/// Reads a variable set. A missing file is an empty set, not an error.
#[tauri::command]
pub fn env_read(app: AppHandle, scope: String, name: String) -> Result<Value, String> {
    let file = file_for(&app, &scope, &name)?;
    if !file.exists() {
        return Ok(json!({ "version": FORMAT_VERSION, "variables": [] }));
    }
    let text = fs::read_to_string(&file).map_err(|e| format!("Cannot read variables: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("Invalid variables file: {e}"))
}

/// Writes a variable set atomically.
#[tauri::command]
pub fn env_write(app: AppHandle, scope: String, name: String, mut data: Value) -> Result<(), String> {
    let file = file_for(&app, &scope, &name)?;
    let obj = data.as_object_mut().ok_or("Variables must be a JSON object")?;
    if !obj.get("variables").is_some_and(Value::is_array) {
        return Err("Missing 'variables' array".into());
    }
    obj.insert("version".into(), FORMAT_VERSION.into());
    if scope == "environment" {
        obj.insert("name".into(), name.into());
    }
    write_atomic(&file, &data)
}

#[tauri::command]
pub fn env_create(app: AppHandle, name: String) -> Result<(), String> {
    let file = file_for(&app, "environment", &name)?;
    if file.exists() {
        return Err("An environment with that name already exists".into());
    }
    write_atomic(&file, &json!({ "version": FORMAT_VERSION, "name": name, "variables": [] }))
}

#[tauri::command]
pub fn env_rename(app: AppHandle, name: String, new_name: String) -> Result<(), String> {
    let from = file_for(&app, "environment", &name)?;
    let to = file_for(&app, "environment", &new_name)?;
    if to.exists() {
        return Err("An environment with that name already exists".into());
    }
    fs::rename(&from, &to).map_err(|e| e.to_string())?;
    // Keep the name stored inside the file in sync with the file name.
    let text = fs::read_to_string(&to).map_err(|e| e.to_string())?;
    let mut v: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if let Some(o) = v.as_object_mut() {
        o.insert("name".into(), new_name.into());
    }
    write_atomic(&to, &v)
}

#[tauri::command]
pub fn env_delete(app: AppHandle, name: String) -> Result<(), String> {
    let file = file_for(&app, "environment", &name)?;
    fs::remove_file(file).map_err(|e| e.to_string())
}

// ---- Active environment (per user, kept out of the workspace and git) --------

fn settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

/// Name of the selected environment, or "" for none.
#[tauri::command]
pub fn active_env_get(app: AppHandle) -> Result<String, String> {
    let file = settings_file(&app)?;
    let v: Value = fs::read_to_string(file)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(Value::Null);
    Ok(v.get("activeEnvironment").and_then(Value::as_str).unwrap_or("").to_string())
}

#[tauri::command]
pub fn active_env_set(app: AppHandle, name: String) -> Result<(), String> {
    let file = settings_file(&app)?;
    // Keep any other settings that may be stored alongside.
    let mut v: Value = fs::read_to_string(&file)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}));
    if !v.is_object() {
        v = json!({});
    }
    v["activeEnvironment"] = name.into();
    write_atomic(&file, &v)
}
