mod environments;
mod history;
mod http;
mod oauth;
mod storage;

#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());

    // Dev-only: lets an AI agent drive the webview for testing (see docs/TESTING.md).
    // Only compiled with `--features mcp-bridge`, so default and release builds never include it.
    #[cfg(feature = "mcp-bridge")]
    {
        // The default bind address is 0.0.0.0 (every network interface, no auth), so pin it to loopback.
        builder = builder.plugin(tauri_plugin_mcp_bridge::Builder::new().bind_address("127.0.0.1").build());
    }

    builder
        .invoke_handler(tauri::generate_handler![
            app_version,
            http::send_request,
            oauth::oauth2_token,
            storage::workspace_path,
            storage::list_tree,
            storage::read_request,
            storage::write_request,
            storage::write_export_file,
            storage::read_import_file,
            storage::read_data_file,
            storage::create_folder,
            storage::rename_item,
            storage::delete_item,
            storage::folder_scripts_read,
            storage::folder_scripts_write,
            environments::env_list,
            environments::env_read,
            environments::env_write,
            environments::env_create,
            environments::env_rename,
            environments::env_delete,
            environments::active_env_get,
            environments::active_env_set,
            history::history_list,
            history::history_add,
            history::history_delete,
            history::history_clear,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Curlio");
}
