import { buildRequest } from "./buildRequest";
import type { LogValue } from "./scripting/inspect";
import type { LogLevel } from "./scripting/sandbox";
import { fromFile, toFile } from "./storage";
import type { RequestDraft, SendResponse } from "./types";

const SECRET_HEADERS = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token)$/i;
const MASK = "•••••• (hidden)";
/** Bodies longer than this are not kept in the console. */
const MAX_BODY = 1_000_000;

/** One send, as shown in the console. */
export interface RequestEntry {
  level: LogLevel;
  method: string;
  url: string;
  /** null when no response arrived. */
  status: number | null;
  statusText: string;
  timeMs: number | null;
  error: string | null;
  requestHeaders: [string, string][];
  requestBody: string | null;
  responseHeaders: [string, string][];
  responseBody: string | null;
}

/** Hides a credential header's value. A {{variable}} reference is not a secret, so it stays. */
const mask = ([name, value]: [string, string]): [string, string] => [
  name,
  SECRET_HEADERS.test(name) && !value.includes("{{") ? MASK : value,
];

const keep = (body: string) => (body.length > MAX_BODY ? body.slice(0, MAX_BODY) + "\n… (cut off)" : body);

/** Parsed JSON -> console tree. Same limits as the script console (see scripting/inspect.ts). */
export function toTree(value: unknown, depth = 0, budget = { nodes: 5000 }): LogValue {
  budget.nodes--;
  if (typeof value === "string") return { k: "str", v: value.slice(0, 10000) };
  if (typeof value === "number" || typeof value === "boolean") return { k: "num", v: String(value) };
  if (value === null || typeof value !== "object") return { k: "nil", v: String(value) };
  const array = Array.isArray(value);
  const label = array ? `Array(${value.length})` : "Object";
  if (depth >= 8) return { k: "other", v: `${label} (too deep)` };
  const all = Object.entries(value);
  const e: [string, LogValue][] = [];
  for (const [k, v] of all) {
    if (e.length >= 200 || budget.nodes <= 0) break;
    e.push([k, toTree(v, depth + 1, budget)]);
  }
  return { k: "obj", v: label, array, e, ...(all.length > e.length ? { more: all.length - e.length } : {}) };
}

/**
 * The request is described from the draft as written: {{variables}} are not
 * filled in and literal secrets are left out, as in cURL export.
 */
export function requestLog(draft: RequestDraft, outcome: SendResponse | { error: string }): RequestEntry {
  const req = buildRequest(fromFile(toFile("", draft)));
  const body = req.body as null | { type: string; text?: string; fields?: unknown; path?: string };
  const entry: RequestEntry = {
    level: "error",
    method: req.method,
    url: req.url,
    status: null,
    statusText: "",
    timeMs: null,
    error: null,
    requestHeaders: req.headers.map((h) => mask([h.name, h.value])),
    requestBody: !body
      ? null
      : keep(body.type === "raw" ? (body.text ?? "") : JSON.stringify(body.fields ?? body.path, null, 2)),
    responseHeaders: [],
    responseBody: null,
  };
  // Network errors can quote the filled-in URL, which may hold secret values.
  if ("error" in outcome) return { ...entry, error: outcome.error.replace(/https?:\/\/[^\s)]+/g, req.url) };
  return {
    ...entry,
    level: outcome.status >= 400 ? "warn" : "log",
    status: outcome.status,
    statusText: outcome.status_text,
    timeMs: outcome.time_ms,
    responseHeaders: outcome.headers.map(mask),
    responseBody: keep(outcome.body),
  };
}

/** Plain-text form of an entry, for "Show raw log". */
export function rawLog(e: RequestEntry): string {
  const headers = (list: [string, string][]) => list.map(([k, v]) => `${k}: ${v}`);
  const part = (body: string | null) => (body ? ["", body.length > 10_000 ? body.slice(0, 10_000) + "\n…" : body] : []);
  return [
    `${e.method} ${e.url}`,
    ...headers(e.requestHeaders),
    ...part(e.requestBody),
    "",
    e.error ? `Error: ${e.error}` : `${e.status} ${e.statusText}`,
    ...headers(e.responseHeaders),
    ...part(e.responseBody),
  ].join("\n");
}
