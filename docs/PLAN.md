# Curlio: Plan

## M1: Shell and requests (done)
- Scaffold Tauri 2 + React + TS app
- Request builder: method, URL, params, headers, body, auth
- Rust command to send requests; response viewer (pretty/raw/headers/time/size)
- Collections on disk (folders + JSON files), sidebar tree, tabs
- Local request history

## M2: Environments and import/export (done)
- Global/collection/environment variables, {{var}} substitution, switcher
- Secrets via OS keychain (deferred for now; variables are plain text)
- Import: Curlio collection/environment, Postman v2.1 collection/environment, cURL
- Export: native Curlio collection/environment, cURL
- Parked for now: OpenAPI 3 import, Postman v2.1 export

## M3: Scripts and tests (done; release build check pending)
- QuickJS WASM sandbox with the `curlIO` API (Postman import rewrites `pm.` to `curlIO.`)
- Pre-request and post-response scripts at collection/folder/request level
- curlIO.test / curlIO.expect, test results tab, console panel (request logs, filter, resize)
- Script access to environment, global and collection variables
- Not planned for now: `pm.variables`, `pm.sendRequest`, console Network section
- Pending: confirm scripts run in a release build

## M4: Runner (next)
- Run collection or folder in order
- Data file import (CSV or JSON): one iteration per row, row values as variables
- Delay between requests, stop on failure option
- Results view (per iteration, per request, tests) and report export (JSON)

## M5: Polish
- Light/dark themes, keyboard shortcuts, code snippets
- Installers for Windows, macOS, Linux
- Optional auto-update with no telemetry

## Done when
All five features work offline in a single installer, with no login and no network calls except the user's own requests.
