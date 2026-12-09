//! Collections on disk.
//!
//! Layout under the workspace root (default `<Documents>/Curlio`):
//!   <collection>/            top-level directory = a collection
//!     <folder>/              nested directories = folders
//!       <request>.json       one JSON file per request
//!       .scripts.json        scripts of this collection or folder (optional)
//!
//! All paths crossing the IPC boundary are relative, `/`-separated and validated
//! so they can never escape the workspace root.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};

/// Version of the native request file format.
const FORMAT_VERSION: u64 = 1;

#[derive(Serialize)]
pub struct Node {
    pub kind: &'static str, // "folder" | "request"
    pub name: String,
    /// Relative path, `/`-separated. Requests include the `.json` extension.
    pub path: String,
    pub method: Option<String>,
    pub children: Vec<Node>,
}

pub(crate) fn root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .document_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?
        .join("Curlio");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create workspace: {e}"))?;
    Ok(dir)
}

pub(crate) fn valid_segment(s: &str) -> Result<(), String> {
    let bad = s.is_empty()
        || s == "."
        || s == ".."
        // Dot-prefixed names are hidden from the tree, so reject them up front.
        || s.starts_with('.')
        || s.ends_with('.')
        || s.ends_with(' ')
        || s.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c));
    if bad {
        Err(format!("Invalid name: '{s}'"))
    } else {
        Ok(())
    }
}

/// Resolves a relative path under the root, rejecting anything unsafe.
fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let mut out = root.to_path_buf();
    for seg in rel.split('/') {
        valid_segment(seg)?;
        out.push(seg);
    }
    Ok(out)
}

fn rel_string(parent: &str, name: &str) -> String {
    if parent.is_empty() {
        name.to_string()
    } else {
        format!("{parent}/{name}")
    }
}

fn read_dir_sorted(dir: &Path) -> Vec<fs::DirEntry> {
    let mut entries: Vec<_> = fs::read_dir(dir).map(|r| r.flatten().collect()).unwrap_or_default();
    entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
    entries
}

fn build(dir: &Path, rel: &str) -> Vec<Node> {
    let mut folders = Vec::new();
    let mut requests = Vec::new();
    for entry in read_dir_sorted(dir) {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let Ok(ft) = entry.file_type() else { continue };
        let path = rel_string(rel, &name);
        if ft.is_dir() {
            folders.push(Node {
                kind: "folder",
                children: build(&entry.path(), &path),
                name,
                path,
                method: None,
            });
        } else if let Some(stem) = name.strip_suffix(".json") {
            let method = fs::read_to_string(entry.path())
                .ok()
                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                .and_then(|v| v.get("method").and_then(|m| m.as_str().map(str::to_string)));
            requests.push(Node { kind: "request", name: stem.to_string(), path, method, children: vec![] });
        }
    }
    folders.extend(requests);
    folders
}

#[tauri::command]
pub fn workspace_path(app: AppHandle) -> Result<String, String> {
    Ok(root(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn list_tree(app: AppHandle) -> Result<Vec<Node>, String> {
    let root = root(&app)?;
    Ok(build(&root, ""))
}

#[tauri::command]
pub fn read_request(app: AppHandle, path: String) -> Result<Value, String> {
    let file = resolve(&root(&app)?, &path)?;
    let text = fs::read_to_string(&file).map_err(|e| format!("Cannot read request: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("Invalid request file: {e}"))
}

/// Writes an export file to a location the user picked in the save dialog.
/// Only `.json` targets are accepted, and the parent folder must already exist.
#[tauri::command]
pub fn write_export_file(path: String, contents: String) -> Result<(), String> {
    let p = Path::new(&path);
    if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("json")) != Some(true) {
        return Err("Export file name must end in .json".into());
    }
    if !p.parent().map(|d| d.is_dir()).unwrap_or(false) {
        return Err("The destination folder does not exist".into());
    }
    fs::write(p, contents).map_err(|e| format!("Cannot write file: {e}"))
}

/// Reads a collection file the user picked in the open dialog. Only `.json`, at most 50 MB.
#[tauri::command]
pub fn read_import_file(path: String) -> Result<String, String> {
    let p = Path::new(&path);
    if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("json")) != Some(true) {
        return Err("Pick a .json file".into());
    }
    let len = fs::metadata(p).map_err(|e| format!("Cannot read file: {e}"))?.len();
    if len > 50 * 1024 * 1024 {
        return Err("File is larger than 50 MB".into());
    }
    fs::read_to_string(p).map_err(|e| format!("Cannot read file: {e}"))
}

/// Reads a runner data file the user picked in the open dialog. Only `.csv` or `.json`, at most 20 MB.
#[tauri::command]
pub fn read_data_file(path: String) -> Result<String, String> {
    let p = Path::new(&path);
    let ext = p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("csv") | Some("json")) {
        return Err("Pick a .csv or .json file".into());
    }
    let len = fs::metadata(p).map_err(|e| format!("Cannot read file: {e}"))?.len();
    if len > 20 * 1024 * 1024 {
        return Err("File is larger than 20 MB".into());
    }
    fs::read_to_string(p).map_err(|e| format!("Cannot read file: {e}"))
}

/// Writes a request file atomically (temp file + rename). Creates parent folders.
#[tauri::command]
pub fn write_request(app: AppHandle, path: String, mut data: Value) -> Result<(), String> {
    if !path.ends_with(".json") {
        return Err("Request path must end in .json".into());
    }
    let file = resolve(&root(&app)?, &path)?;
    if let Some(obj) = data.as_object_mut() {
        obj.insert("version".into(), FORMAT_VERSION.into());
    } else {
        return Err("Request must be a JSON object".into());
    }
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())? + "\n";
    let tmp = file.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| format!("Cannot save request: {e}"))?;
    fs::rename(&tmp, &file).map_err(|e| format!("Cannot save request: {e}"))
}

/// Scripts of a collection or folder. A folder without any gives an empty object.
#[tauri::command]
pub fn folder_scripts_read(app: AppHandle, path: String) -> Result<Value, String> {
    let file = resolve(&root(&app)?, &path)?.join(".scripts.json");
    match fs::read_to_string(&file) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("Invalid scripts file in '{path}': {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Value::Object(Default::default())),
        Err(e) => Err(format!("Cannot read scripts of '{path}': {e}")),
    }
}

/// Writes `.scripts.json` atomically. The folder must exist.
#[tauri::command]
pub fn folder_scripts_write(app: AppHandle, path: String, mut data: Value) -> Result<(), String> {
    let dir = resolve(&root(&app)?, &path)?;
    if !dir.is_dir() {
        return Err("That folder no longer exists".into());
    }
    let Some(obj) = data.as_object_mut() else {
        return Err("Scripts must be a JSON object".into());
    };
    obj.insert("version".into(), FORMAT_VERSION.into());
    let text = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())? + "\n";
    let tmp = dir.join(".scripts.json.tmp");
    fs::write(&tmp, text).map_err(|e| format!("Cannot save scripts: {e}"))?;
    fs::rename(&tmp, dir.join(".scripts.json")).map_err(|e| format!("Cannot save scripts: {e}"))
}

#[tauri::command]
pub fn create_folder(app: AppHandle, path: String) -> Result<(), String> {
    let dir = resolve(&root(&app)?, &path)?;
    if dir.exists() {
        return Err("A folder with that name already exists".into());
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())
}

/// Renames the last segment of `path`. For requests `new_name` excludes `.json`.
/// Returns the new relative path.
#[tauri::command]
pub fn rename_item(app: AppHandle, path: String, new_name: String) -> Result<String, String> {
    let root = root(&app)?;
    let from = resolve(&root, &path)?;
    let is_request = path.ends_with(".json") && from.is_file();
    let file_name = if is_request { format!("{new_name}.json") } else { new_name };
    valid_segment(&file_name)?;
    let to = from.with_file_name(&file_name);
    if to.exists() {
        return Err("An item with that name already exists".into());
    }
    fs::rename(&from, &to).map_err(|e| e.to_string())?;
    // Keep the display name inside request files in sync.
    if is_request {
        if let Ok(text) = fs::read_to_string(&to) {
            if let Ok(mut v) = serde_json::from_str::<Value>(&text) {
                if let Some(o) = v.as_object_mut() {
                    o.insert("name".into(), file_name.trim_end_matches(".json").into());
                    if let Ok(s) = serde_json::to_string_pretty(&v) {
                        let _ = fs::write(&to, s + "\n");
                    }
                }
            }
        }
    }
    Ok(match path.rsplit_once('/') {
        Some((parent, _)) => format!("{parent}/{file_name}"),
        None => file_name,
    })
}

#[tauri::command]
pub fn delete_item(app: AppHandle, path: String) -> Result<(), String> {
    let target = resolve(&root(&app)?, &path)?;
    if target.is_dir() {
        fs::remove_dir_all(target).map_err(|e| e.to_string())
    } else {
        fs::remove_file(target).map_err(|e| e.to_string())
    }
}
