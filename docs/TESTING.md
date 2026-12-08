# Testing with an AI agent (dev only)

The app can expose its webview to an AI agent through the community
[hypothesi/mcp-server-tauri](https://github.com/hypothesi/mcp-server-tauri) bridge
(screenshots, clicks, typing, DOM snapshots, console logs, IPC calls).

## How it is wired
- Rust crate `tauri-plugin-mcp-bridge` is an **optional** dependency behind the cargo feature `mcp-bridge`
  (`src-tauri/Cargo.toml`). `lib.rs` registers it only with `#[cfg(feature = "mcp-bridge")]`.
  Normal `npm run tauri dev` and every release build leave it out.
- The bridge listens on a local WebSocket (default port 9223). Nothing leaves the machine.
- `.mcp.json` has a `tauri` server that runs the locally installed dev dependency `@hypothesi/tauri-mcp-server` with `node` (the `cmd /c npx` form failed to connect in Claude Code).
- The plugin is pinned to `127.0.0.1` in `lib.rs`. Its default is `0.0.0.0` (all network interfaces, no auth), which would let other machines on the LAN drive the app.

## Run a test session
1. `npm run tauri:test` (runs `tauri dev --features mcp-bridge --config src-tauri/tauri.mcp.conf.json`). The extra config file turns on `withGlobalTauri` and the `mcp-bridge:default` permission for test runs only, so normal and release builds keep the strict config.
2. Restart Claude Code in this folder (or `/mcp` -> reconnect) so the `tauri` MCP server loads.
3. Ask the agent to start a session (`driver_session`, port 9223) and walk through a scenario.

## Notes
- Tests send real requests, so use a local echo server or a public test endpoint, never production APIs.
- Do not ship builds made with `--features mcp-bridge`.
- Keep free disk space: the Rust `target/` folder is several GB. `cargo clean` frees it (slow rebuild).
