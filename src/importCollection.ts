import { newRow } from "./components/KeyValueEditor";
import { looksLikeCurl } from "./curl";
import { COLLECTION_FORMAT, COLLECTION_VERSION, ENVIRONMENT_FORMAT } from "./exportCollection";
import { isPostmanEnvironment } from "./importEnvironment";
import { postmanScripts } from "./importScripts";
import { folderScriptsApi, scriptsFrom } from "./folderScripts";
import { envApi, newVariable, type Variable } from "./environments";
import { api, emptyAuth, emptyBody, emptyDraft, fromFile, joinPath, requestPath, sanitizeName, toFile } from "./storage";
import { splitUrl, urlFromParams } from "./urlParams";
import type { Auth, Body, FormField, KV, RawLang, RequestDraft, Scripts } from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

type PNode =
  | { kind: "folder"; name: string; scripts: Scripts; children: PNode[] }
  | { kind: "request"; name: string; file: ReturnType<typeof toFile> };

interface Parsed {
  name: string;
  variables: Variable[];
  /** The collection's own scripts. */
  scripts: Scripts;
  items: PNode[];
  notes: string[];
}

export interface ImportResult {
  name: string;
  requests: number;
  folders: number;
  notes: string[];
}

const isObj = (v: unknown): v is J => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const row = (name: string, value: string, enabled = true): KV => ({ ...newRow(), name, value, enabled });
const variable = (name: string, value: string, enabled = true): Variable => ({ ...newVariable(), name, value, enabled });

export type ImportKind = "curl" | "curlio" | "postman" | "curlio-env" | "postman-env";
export const IMPORT_KIND_LABEL: Record<ImportKind, string> = {
  curl: "cURL command",
  curlio: "Curlio collection",
  postman: "Postman collection",
  "curlio-env": "Curlio environment",
  "postman-env": "Postman environment",
};

/** What the text looks like, or null when it is none of the supported formats. */
export function detectImportKind(text: string): ImportKind | null {
  if (looksLikeCurl(text)) return "curl";
  if (!text.trimStart().startsWith("{")) return null;
  try {
    const j = JSON.parse(text);
    if (isObj(j) && j.format === COLLECTION_FORMAT) return "curlio";
    if (isObj(j) && j.format === ENVIRONMENT_FORMAT) return "curlio-env";
    if (isObj(j) && isObj(j.info) && Array.isArray(j.item)) return "postman";
    if (isPostmanEnvironment(j)) return "postman-env";
  } catch {
    /* not JSON (yet) */
  }
  return null;
}

// ---- Curlio collection file ----------------------------------------------------

function parseCurlio(j: J): Parsed {
  if (typeof j.version !== "number" || j.version > COLLECTION_VERSION)
    throw new Error(`This collection file is version ${str(j.version)}; this Curlio understands up to version ${COLLECTION_VERSION}. Update Curlio.`);
  const walk = (items: unknown): PNode[] =>
    (Array.isArray(items) ? items : []).flatMap((it): PNode[] => {
      if (!isObj(it)) return [];
      const name = str(it.name) || "Untitled";
      if (it.type === "folder") return [{ kind: "folder", name, scripts: scriptsFrom(it.scripts), children: walk(it.items) }];
      if (it.type === "request" && isObj(it.request)) return [{ kind: "request", name, file: toFile(name, fromFile(it.request)) }];
      return [];
    });
  const variables = (Array.isArray(j.variables) ? j.variables : [])
    .filter((v: unknown) => isObj(v) && str(v.name))
    .map((v: J) => variable(str(v.name), str(v.value), v.enabled !== false));
  return { name: str(j.name) || "Imported collection", variables, scripts: scriptsFrom(j.scripts), items: walk(j.items), notes: [] };
}

// ---- Postman v2.1 collection ---------------------------------------------------

const pmAttr = (a: unknown, key: string) =>
  Array.isArray(a) ? str(a.find((x) => isObj(x) && x.key === key)?.value) : isObj(a) ? str(a[key]) : "";

const RAW_LANGS: RawLang[] = ["json", "text", "xml", "html", "javascript"];

function pmAuth(a: J | null | undefined, notes: Set<string>): Auth | null | undefined {
  // undefined = inherit from the parent, null = explicitly no auth
  if (!isObj(a) || !a.type) return undefined;
  const auth = emptyAuth();
  switch (a.type) {
    case "noauth":
      return null;
    case "bearer":
      return { ...auth, type: "bearer", token: pmAttr(a.bearer, "token") };
    case "basic":
      return { ...auth, type: "basic", username: pmAttr(a.basic, "username"), password: pmAttr(a.basic, "password") };
    case "apikey":
      return {
        ...auth,
        type: "apikey",
        keyName: pmAttr(a.apikey, "key"),
        keyValue: pmAttr(a.apikey, "value"),
        keyIn: pmAttr(a.apikey, "in") === "query" ? "query" : "header",
      };
    case "oauth2": {
      const o = a.oauth2;
      const grant = pmAttr(o, "grant_type") || "client_credentials";
      if (grant !== "client_credentials" && grant !== "password") {
        notes.add(`OAuth 2.0 grant "${grant}" is not supported yet; those requests were imported without auth.`);
        return null;
      }
      return {
        ...auth,
        type: "oauth2",
        grant,
        tokenUrl: pmAttr(o, "accessTokenUrl"),
        clientId: pmAttr(o, "clientId"),
        clientSecret: pmAttr(o, "clientSecret"),
        scope: pmAttr(o, "scope"),
        clientAuth: pmAttr(o, "client_authentication") === "body" ? "body" : "basic",
        username: pmAttr(o, "username"),
        password: pmAttr(o, "password"),
      };
    }
    default:
      notes.add(`Auth type "${str(a.type)}" is not supported; those requests were imported without auth.`);
      return null;
  }
}

function pmBody(b: J | null | undefined): Body {
  const body = emptyBody();
  if (!isObj(b)) return body;
  switch (b.mode) {
    case "raw": {
      const lang = str(b.options?.raw?.language) as RawLang;
      return { ...body, type: "raw", raw: str(b.raw), rawLang: RAW_LANGS.includes(lang) ? lang : "text" };
    }
    case "urlencoded":
      return {
        ...body,
        type: "urlencoded",
        urlencoded: (Array.isArray(b.urlencoded) ? b.urlencoded : []).map((f: J) => row(str(f.key), str(f.value), !f.disabled)),
      };
    case "formdata":
      return {
        ...body,
        type: "formdata",
        formdata: (Array.isArray(b.formdata) ? b.formdata : []).map((f: J): FormField => {
          const isFile = f.type === "file";
          const src = Array.isArray(f.src) ? str(f.src[0]) : str(f.src);
          return { ...row(str(f.key), isFile ? "" : str(f.value), !f.disabled), kind: isFile ? "file" : "text", path: isFile ? src : "" };
        }),
      };
    case "file":
      return { ...body, type: "binary", binaryPath: str(b.file?.src) };
    case "graphql": {
      let variables: unknown = {};
      try {
        variables = b.graphql?.variables ? JSON.parse(str(b.graphql.variables)) : {};
      } catch {
        /* keep empty variables */
      }
      return { ...body, type: "raw", rawLang: "json", raw: JSON.stringify({ query: str(b.graphql?.query), variables }, null, 2) };
    }
    default:
      return body;
  }
}

function pmRequest(item: J, inherited: Auth | null, notes: Set<string>): RequestDraft {
  const r = item.request;
  const d = emptyDraft();
  if (typeof r === "string") return { ...d, url: r };
  if (!isObj(r)) return d;

  d.method = str(r.method).toUpperCase() || "GET";

  // URL: text from `raw`, or assembled from its parts. Query rows keep Postman's disabled flags.
  const u = r.url;
  let raw = "";
  let query: J[] | null = null;
  if (typeof u === "string") raw = u;
  else if (isObj(u)) {
    const host = Array.isArray(u.host) ? u.host.join(".") : str(u.host);
    const path = Array.isArray(u.path) ? u.path.join("/") : str(u.path);
    raw = str(u.raw) || `${u.protocol ? `${str(u.protocol)}://` : ""}${host}${path ? `/${path}` : ""}`;
    if (Array.isArray(u.query)) query = u.query.filter((q: unknown) => isObj(q) && q.key != null);
  }
  if (query) {
    const params = query.map((q) => row(str(q.key), str(q.value), !q.disabled));
    d.url = urlFromParams(splitUrl(raw).base, params);
    d.params = params.length ? params : [newRow()];
  } else {
    d.url = raw;
    d.params = fromFile({ url: raw }).params;
  }

  d.headers = (Array.isArray(r.header) ? r.header : []).filter((h: J) => isObj(h) && h.key).map((h: J) => row(str(h.key), str(h.value), !h.disabled));
  if (!d.headers.length) d.headers = [newRow()];
  d.body = pmBody(r.body);

  const own = pmAuth(r.auth, notes);
  d.auth = own === undefined ? (inherited ?? emptyAuth()) : (own ?? emptyAuth());
  return d;
}

function parsePostman(j: J): Parsed {
  const notes = new Set<string>();
  let imported = 0;
  const unsupported = new Set<string>();
  const convert = (events: unknown) => {
    const found = postmanScripts(events);
    found.unsupported.forEach((u) => unsupported.add(u));
    if (found.scripts.pre || found.scripts.test) imported++;
    return found.scripts;
  };
  const walk = (items: unknown, inherited: Auth | null): PNode[] =>
    (Array.isArray(items) ? items : []).flatMap((it): PNode[] => {
      if (!isObj(it)) return [];
      const name = str(it.name) || "Untitled";
      if (Array.isArray(it.item)) {
        const own = pmAuth(it.auth, notes);
        const scripts = convert(it.event);
        return [{ kind: "folder", name, scripts, children: walk(it.item, own === undefined ? inherited : own) }];
      }
      const scripts = convert(it.event);
      return [{ kind: "request", name, file: toFile(name, { ...pmRequest(it, inherited, notes), scripts }) }];
    });

  const scripts = convert(j.event);
  const root = pmAuth(j.auth, notes) ?? null;
  const items = walk(j.item, root);
  const out = [...notes];
  if (imported)
    out.push(`Scripts were imported (${imported} place(s): requests, folders or the collection), with pm renamed to curlIO. Read them before you send: they can change your environment variables.`);
  if (unsupported.size)
    out.push(`Not supported yet, so scripts using these will fail: ${[...unsupported].sort().join(", ")}.`);
  const variables = (Array.isArray(j.variable) ? j.variable : [])
    .filter((v: unknown) => isObj(v) && str(v.key))
    .map((v: J) => variable(str(v.key), str(v.value), !v.disabled));
  return { name: str(j.info?.name) || "Imported collection", variables, scripts, items, notes: out };
}

// ---- Writing to the workspace --------------------------------------------------

const count = (nodes: PNode[]): { requests: number; folders: number } =>
  nodes.reduce(
    (a, n) => {
      if (n.kind === "request") return { ...a, requests: a.requests + 1 };
      const c = count(n.children);
      return { requests: a.requests + c.requests, folders: a.folders + c.folders + 1 };
    },
    { requests: 0, folders: 0 },
  );

/** `name`, or `name (2)`, `name (3)` ... when `used` (lower-cased) already has it. */
function unique(name: string, used: Set<string>): string {
  const base = sanitizeName(name) || "Untitled";
  let n = base;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base} (${i})`;
  used.add(n.toLowerCase());
  return n;
}

async function writeScripts(folder: string, scripts: Scripts) {
  if (scripts.pre || scripts.test) await folderScriptsApi.write(folder, scripts);
}

async function writeNodes(parent: string, nodes: PNode[]) {
  const used = new Set<string>();
  for (const n of nodes) {
    if (n.kind === "folder") {
      const path = joinPath(parent, unique(n.name, used));
      await api.createFolder(path);
      await writeScripts(path, n.scripts);
      await writeNodes(path, n.children);
    } else {
      const name = unique(n.name, used);
      await api.writeRequest(requestPath(parent, name), { ...n.file, name });
    }
  }
}

/** Imports a Curlio or Postman v2.1 collection file as a new collection. Throws a readable Error. */
export async function importCollectionText(text: string): Promise<ImportResult> {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  if (!isObj(j)) throw new Error("This JSON is not a collection.");
  let parsed: Parsed;
  if (j.format === COLLECTION_FORMAT) parsed = parseCurlio(j);
  else if (isObj(j.info) && Array.isArray(j.item)) parsed = parsePostman(j);
  else throw new Error("Not a Curlio or Postman v2.1 collection file.");

  const top = new Set((await api.listTree()).map((n) => n.name.toLowerCase()));
  const name = unique(parsed.name, top);
  await api.createFolder(name);
  try {
    await writeScripts(name, parsed.scripts);
    await writeNodes(name, parsed.items);
    if (parsed.variables.length) await envApi.write("collection", name, { variables: parsed.variables });
  } catch (e) {
    await api.deleteItem(name).catch(() => undefined); // do not leave a half-imported collection
    throw e;
  }
  return { name, ...count(parsed.items), notes: parsed.notes };
}
