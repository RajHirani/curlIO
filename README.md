<p align="center">
  <img src="site/logo.svg" alt="Curlio logo" width="128" height="128" />
</p>

<h1 align="center">Curlio</h1>

<p align="center">
  <strong>A lightweight, offline API client for Windows, macOS and Linux.</strong><br />
  No login. No ads. No telemetry. No cloud.
</p>

<p align="center">
  <a href="https://rajhirani.github.io/curlIO/">Website</a> ·
  <a href="https://github.com/RajHirani/curlIO/releases/latest">Download</a> ·
  <a href="#features">Features</a> ·
  <a href="#build-from-source">Build from source</a> ·
  <a href="#scripting">Scripting</a>
</p>

---

## Why Curlio

Most API clients have grown into accounts, workspaces and cloud sync. Curlio goes the other way: it is a small desktop app that opens fast, keeps everything on your disk and makes no network requests except the ones you send.

- **Small and fast.** Built with [Tauri 2](https://tauri.app) (Rust) instead of a bundled browser. The installers are a few megabytes.
- **Offline by design.** No account, no sync, no analytics, no auto-telemetry. The only traffic is your own requests.
- **Your files.** Every request is a plain JSON file and every collection is a folder, so your API workspace lives happily in git.
- **No CORS limits.** Requests are sent from the Rust side of the app, not from a webview.

## Features

### Requests
- All HTTP methods, query params, headers and a URL bar that accepts a pasted cURL command.
- Bodies: JSON, form (urlencoded), multipart, raw and binary, with syntax highlighting and `{{variable}}` suggestions.
- Auth: Bearer, Basic, API key and OAuth 2.0 (client credentials and password grants).
- Response viewer: pretty or raw body, headers, status, time and size.
- Local history of sent requests (metadata only, never response bodies or secrets).
- Copy any request as a **cURL** command.

### Environments and variables
- Global, collection and environment variables, used anywhere as `{{name}}`.
- Quick environment switcher in the top bar.
- Secret auth values (tokens, passwords, API key values, client secrets) are never written to request files or history. Use `{{token}}`-style variables instead.

### Scripts and tests
- Pre-request and test scripts at **collection, folder and request** level, run in order from outer to inner.
- Scripts run in a sandboxed JavaScript engine (QuickJS compiled to WebAssembly) and use Curlio's own `curlIO` API.
- Test results tab with a pass/total badge, and a console panel with script logs and a Postman-style request log (credential headers are masked).

### Collection runner
- Run a whole collection or folder in order.
- Feed it a **CSV or JSON data file**: one iteration per row, row values become variables.
- Delay between requests, stop on first failure, stop at any time.
- Results per iteration and per request (pass, fail, error), with a **JSON report** export that keeps `{{placeholders}}` and contains no response bodies, headers or variable values.

### Import and export
- Import: Curlio collections and environments, **Postman v2.1** collections and environments (scripts are converted from `pm` to `curlIO`), and **cURL** commands.
- Export: Curlio collection and environment files (versioned JSON), and copy as cURL.

### Everything else
- Light, dark or system theme.
- Keyboard shortcuts (press <kbd>Ctrl</kbd>+<kbd>/</kbd> in the app for the list).
- Multi-tab editor with unsaved-change tracking.

## Download

Get the latest installers and portable builds from the [website](https://rajhirani.github.io/curlIO/) or the [Releases page](https://github.com/RajHirani/curlIO/releases/latest).

| Platform | Files |
|---|---|
| Windows | `.msi` and `.exe` installers, `-portable.zip` |
| macOS | `.dmg` (Apple Silicon and Intel), `-portable.zip` |
| Linux | `.AppImage` (portable), `.deb`, `.rpm` |

### First launch (builds are not code-signed yet)

- **Windows:** SmartScreen shows "unknown publisher". Choose *More info*, then *Run anyway*.
- **macOS:** right-click the app, choose *Open*, then confirm. If macOS says the app is damaged, run `xattr -cr /Applications/Curlio.app`.
- **Linux:** make the AppImage executable (`chmod +x Curlio_*.AppImage`), then run it.

Windows needs the WebView2 runtime, which ships with Windows 10 and 11. Linux needs WebKitGTK 4.1.

## Where your data lives

Curlio keeps a workspace folder, by default `<Documents>/Curlio`:

```
Curlio/
  My Collection/            a top-level folder is a collection
    .scripts.json           collection scripts (optional)
    Auth/                   nested folders are folders
      .scripts.json         folder scripts (optional)
      Login.json            one request per file, with a "version" field
    List pets.json
```

Request, collection and environment files carry a `version` field so the format can evolve without breaking your files.

## Scripting

Scripts use the `curlIO` object (not `pm`). A few examples:

```js
// Pre-request script
curlIO.environment.set("requestedAt", new Date().toISOString());

// Test script
curlIO.test("status is 200", () => {
  curlIO.expect(curlIO.response.code).to.equal(200);
});

curlIO.test("returns a list", () => {
  curlIO.expect(curlIO.response.json()).to.be.an("array");
});
```

| API | What it does |
|---|---|
| `curlIO.environment` | `get`, `has`, `set`, `unset` for the active environment |
| `curlIO.globals` | same, for global variables |
| `curlIO.collectionVariables` | same, for the collection |
| `curlIO.iterationData` | read-only `get` and `has` for the current runner row |
| `curlIO.response` | `code`, `status`, `responseTime`, `responseSize`, `headers.get/has`, `text()`, `json()` |
| `curlIO.test(name, fn)` | a named test (async allowed) |
| `curlIO.expect(value)` | Chai-style assertions |
| `console.log` | shows in the console panel |

Scripts have a 5 second time limit and a memory cap, and run in a sandbox with no access to the network or the file system.

## Build from source

You need [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) (stable) and the [Tauri 2 prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
git clone https://github.com/RajHirani/curlIO.git
cd curlIO
npm ci

npm run tauri:dev     # run the app in development
npm run tauri:build   # build installers into src-tauri/target/release/bundle
npm run build         # type check and build the frontend only
```

### Releases

Pushing a tag such as `v0.1.0` runs the **Release** workflow, which builds Windows, macOS (Apple Silicon and Intel) and Linux and attaches the files to a draft GitHub Release. It can also be started by hand from the Actions tab with a check box per platform. The version comes from `src-tauri/tauri.conf.json` and must match `package.json` and `src-tauri/Cargo.toml`.

## Tech stack

| Layer | Choice |
|---|---|
| App shell | Tauri 2 (Rust) |
| UI | React 19, TypeScript (strict), Vite |
| Editor | CodeMirror 6 |
| HTTP | `reqwest` with rustls, in Rust |
| Scripts | QuickJS via WebAssembly (`quickjs-emscripten`) |
| Storage | Plain JSON files on disk |

All network and file system access goes through Tauri commands in Rust. The dependency list is kept short on purpose.

## Project layout

```
src/            React app, scripting sandbox, runner, import/export
src-tauri/      Rust: HTTP, storage, environments, history, OAuth
site/           The static website (GitHub Pages)
docs/           Plan, progress notes, theme and testing notes
.github/        CI, release and website workflows
```

See [`docs/PLAN.md`](docs/PLAN.md) for the roadmap and [`docs/THEME.md`](docs/THEME.md) for colors and typography.

## Roadmap

Done: requests, environments, import/export, scripts and tests, collection runner, themes and shortcuts, CI and releases.

Not planned for now: OpenAPI 3 import, Postman-format export, OS keychain storage for secrets, OAuth 2.0 authorization-code flow, auto-update. Curlio will never have accounts, sync or telemetry.

## License

No license has been chosen yet, so all rights are reserved for now.
