import { invoke } from "@tauri-apps/api/core";
import { newRow } from "./components/KeyValueEditor";
import { paramsFromUrl, splitUrl, urlFromParams } from "./urlParams";
import type { Auth, Body, FormField, KV, RawLang, RequestDraft, Scripts } from "./types";

export interface TreeNode {
  kind: "folder" | "request";
  name: string;
  /** Relative, "/"-separated. Requests end in ".json". */
  path: string;
  method: string | null;
  children: TreeNode[];
}

export const api = {
  workspacePath: () => invoke<string>("workspace_path"),
  listTree: () => invoke<TreeNode[]>("list_tree"),
  readRequest: (path: string) => invoke<unknown>("read_request", { path }),
  writeRequest: (path: string, data: unknown) => invoke<void>("write_request", { path, data }),
  createFolder: (path: string) => invoke<void>("create_folder", { path }),
  renameItem: (path: string, newName: string) => invoke<string>("rename_item", { path, newName }),
  deleteItem: (path: string) => invoke<void>("delete_item", { path }),
};

export interface HistoryEntry {
  id: number;
  /** Epoch ms when the request was sent. */
  at: number;
  method: string;
  /** Final URL that was requested (query params applied). */
  url: string;
  /** null when the request failed before a response arrived. */
  status: number | null;
  time_ms: number | null;
  size_bytes: number | null;
  /** Editor state at send time, secrets stripped (same shape as a saved request). */
  request: unknown;
}

export const historyApi = {
  list: () => invoke<HistoryEntry[]>("history_list"),
  add: (entry: HistoryEntry) => invoke<void>("history_add", { entry }),
  remove: (id: number) => invoke<void>("history_delete", { id }),
  clear: () => invoke<void>("history_clear"),
};

/** Removes characters that are invalid in file names on any OS. */
export function sanitizeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").trim().replace(/^\.+/, "").replace(/[. ]+$/, "").trim();
}

export const joinPath = (parent: string, name: string) => (parent ? `${parent}/${name}` : name);
export const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
export const requestPath = (folder: string, name: string) => joinPath(folder, `${name}.json`);
export const displayName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.json$/, "");

export const emptyDraft = (): RequestDraft => ({
  method: "GET",
  url: "",
  params: [newRow()],
  headers: [newRow()],
  body: emptyBody(),
  auth: emptyAuth(),
  scripts: { pre: "", test: "" },
});

export const emptyBody = (): Body => ({
  type: "none",
  raw: "",
  rawLang: "json",
  urlencoded: [newRow()],
  formdata: [],
  binaryPath: "",
});

export const emptyAuth = (): Auth => ({
  type: "none",
  token: "",
  username: "",
  password: "",
  keyName: "",
  keyValue: "",
  keyIn: "header",
  grant: "client_credentials",
  tokenUrl: "",
  clientId: "",
  clientSecret: "",
  scope: "",
  clientAuth: "basic",
  accessToken: "",
  tokenType: "Bearer",
  expiresAt: null,
});

const rowsToFile = (rows: KV[]) =>
  rows.filter((r) => r.name || r.value).map(({ enabled, name, value }) => ({ enabled, name, value }));

const rowsFromFile = (v: unknown): KV[] => {
  const rows = Array.isArray(v)
    ? v.map((r: Partial<KV>) => ({
        ...newRow(),
        enabled: r.enabled !== false,
        name: String(r.name ?? ""),
        value: String(r.value ?? ""),
      }))
    : [];
  return rows.length ? rows : [newRow()];
};

const bodyToFile = (b: Body) => ({
  type: b.type,
  raw: b.raw,
  rawLang: b.rawLang,
  urlencoded: rowsToFile(b.urlencoded),
  formdata: b.formdata
    .filter((f) => f.name || f.value || f.path)
    .map(({ enabled, name, value, kind, path }) => ({ enabled, name, value, kind, path })),
  binaryPath: b.binaryPath,
});

const RAW_LANGS: RawLang[] = ["json", "text", "xml", "html", "javascript"];
const BODY_TYPES: Body["type"][] = ["none", "raw", "urlencoded", "formdata", "binary"];

function bodyFromFile(v: unknown): Body {
  const base = emptyBody();
  // Older files stored the body as a plain string.
  if (typeof v === "string") return v ? { ...base, type: "raw", raw: v } : base;
  if (!v || typeof v !== "object") return base;
  const f = v as Record<string, unknown>;
  const formdata: FormField[] = Array.isArray(f.formdata)
    ? f.formdata.map((r: Partial<FormField>) => ({
        ...newRow(),
        enabled: r.enabled !== false,
        name: String(r.name ?? ""),
        value: String(r.value ?? ""),
        kind: r.kind === "file" ? "file" : "text",
        path: String(r.path ?? ""),
      }))
    : [];
  return {
    type: BODY_TYPES.includes(f.type as Body["type"]) ? (f.type as Body["type"]) : "none",
    raw: typeof f.raw === "string" ? f.raw : "",
    rawLang: RAW_LANGS.includes(f.rawLang as RawLang) ? (f.rawLang as RawLang) : "json",
    urlencoded: rowsFromFile(f.urlencoded),
    formdata,
    binaryPath: typeof f.binaryPath === "string" ? f.binaryPath : "",
  };
}

/** A value that is only a variable reference, e.g. "{{token}}". Safe to save: it holds no secret. */
const isVarRef = (s: string) => /^\{\{[^{}]+\}\}$/.test(s.trim());
const keepRef = (s: string) => (isVarRef(s) ? s : "");

/**
 * Draft -> on-disk JSON. Row ids are UI-only and left out. Secret auth values
 * (token, password, API key value) are never written to disk (see CLAUDE.md),
 * except a bare {{variable}} reference, whose value lives in Environments.
 * Keychain storage is deferred.
 */
export function toFile(name: string, d: RequestDraft) {
  return {
    name,
    method: d.method,
    url: d.url,
    params: rowsToFile(d.params),
    headers: rowsToFile(d.headers),
    body: bodyToFile(d.body),
    auth: {
      ...d.auth,
      token: keepRef(d.auth.token),
      password: keepRef(d.auth.password),
      keyValue: keepRef(d.auth.keyValue),
      clientSecret: keepRef(d.auth.clientSecret),
      accessToken: "",
      expiresAt: null,
    },
    // Left out when empty, so requests without scripts keep their old shape.
    ...(d.scripts.pre || d.scripts.test ? { scripts: d.scripts } : {}),
  };
}

function scriptsFromFile(v: unknown): Scripts {
  const f = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const text = (s: unknown) => (typeof s === "string" ? s : "");
  return { pre: text(f.pre), test: text(f.test) };
}

export function fromFile(data: unknown): RequestDraft {
  const f = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const base = emptyDraft();
  let url = typeof f.url === "string" ? f.url : "";
  let params = rowsFromFile(f.params);
  // The URL text and the params table must agree. The URL wins when it has a
  // query string; otherwise (older files) the table is written into the URL.
  if (splitUrl(url).query !== null) params = paramsFromUrl(url, params);
  else url = urlFromParams(url, params);
  return {
    method: typeof f.method === "string" ? f.method : base.method,
    url,
    params,
    headers: rowsFromFile(f.headers),
    body: bodyFromFile(f.body),
    auth: { ...base.auth, ...(typeof f.auth === "object" && f.auth ? f.auth : {}) },
    scripts: scriptsFromFile(f.scripts),
  };
}

/** Stable snapshot used to detect unsaved changes. */
export const snapshot = (d: RequestDraft) => JSON.stringify(toFile("", d));

export function flattenFolders(nodes: TreeNode[], depth = 0): { path: string; label: string }[] {
  return nodes
    .filter((n) => n.kind === "folder")
    .flatMap((n) => [
      { path: n.path, label: `${" ".repeat(depth)}${n.name}` },
      ...flattenFolders(n.children, depth + 1),
    ]);
}

export function requestPaths(nodes: TreeNode[]): Set<string> {
  const out = new Set<string>();
  const walk = (ns: TreeNode[]) =>
    ns.forEach((n) => (n.kind === "request" ? out.add(n.path) : walk(n.children)));
  walk(nodes);
  return out;
}
