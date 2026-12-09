# Project: Curlio (lightweight Postman alternative)

## Goal
A standalone, offline desktop API client. No login, no ads, no telemetry, no cloud. Small install size, fast startup.

## Stack
- Tauri 2 (Rust inside the app, no separate server) + React + TypeScript
- Rust side: sends HTTP requests (no CORS limits), reads/writes files, keychain access
- Storage: plain JSON files on disk, one file per request, folders = collections (git-friendly)
- Scripts: sandboxed JS engine (QuickJS via WASM) exposing our own `curlIO` API (not `pm`)

## Features (in scope)
1. API calls: methods, params, headers, body (JSON/form/multipart/raw/binary), auth (Bearer/Basic/API key/OAuth2), response viewer (pretty/raw/headers/time/size), local history
2. Environments: global, collection, environment variables with {{var}}, quick switcher, secrets in OS keychain and never exported
3. Pre/post scripts: collection, folder, request level; curlIO.environment.set/get, curlIO.test, curlIO.expect, curlIO.response; console panel
4. Runner: run a collection or folder in order, with a CSV or JSON data file (one iteration per row, row values as variables), delay, pass/fail results, export report
5. Import/Export: import Postman v2.1 (collections + environments), OpenAPI 3, cURL; export native format, Postman v2.1, cURL

## Out of scope
- No CLI, no accounts, no sync, no analytics, no ads, no auto-telemetry

## Conventions
- TypeScript strict mode; small focused components
- All network and filesystem access goes through Tauri commands in Rust
- Keep dependencies minimal; prefer small libraries
- Native collection format must be versioned (`"version"` field)
- Never log or export secret values

## Theme and logo
See THEME.md for all colors and typography; logo.svg is the app icon.

## Plan
See PLAN.md for milestones.
