import type { VarSet } from "./environments";
import type { Auth, KV, RequestDraft } from "./types";

export type VarMap = Record<string, string>;

/**
 * Merges variable sets into one lookup. Later sets win, so pass them from the
 * lowest to the highest precedence: global, collection, environment.
 */
export function mergeVars(...sets: (VarSet | null)[]): VarMap {
  const out: VarMap = {};
  for (const s of sets)
    for (const v of s?.variables ?? []) if (v.enabled && v.name.trim()) out[v.name.trim()] = v.value;
  return out;
}

const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Replaces `{{name}}` with its value. Unknown names are left as they are. */
export const resolve = (text: string, vars: VarMap): string =>
  text.includes("{{") ? text.replace(PLACEHOLDER, (m, name: string) => (name in vars ? vars[name] : m)) : text;

/** Names used as `{{name}}` in the text that have no value. */
export function unresolved(text: string, vars: VarMap): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PLACEHOLDER)) if (!(m[1] in vars) && !out.includes(m[1])) out.push(m[1]);
  return out;
}

const AUTH_FIELDS: (keyof Auth)[] = [
  "token", "username", "password", "keyName", "keyValue", "tokenUrl", "clientId", "clientSecret", "scope",
];

/** Copy of the draft with every variable placeholder replaced. The original is untouched. */
export function resolveDraft(d: RequestDraft, vars: VarMap): RequestDraft {
  const r = (s: string) => resolve(s, vars);
  const rows = <T extends KV>(list: T[]): T[] => list.map((x) => ({ ...x, name: r(x.name), value: r(x.value) }));
  const auth = { ...d.auth };
  for (const k of AUTH_FIELDS) (auth[k] as string) = r(auth[k] as string);
  return {
    ...d,
    url: r(d.url),
    params: rows(d.params),
    headers: rows(d.headers),
    body: {
      ...d.body,
      raw: r(d.body.raw),
      urlencoded: rows(d.body.urlencoded),
      formdata: d.body.formdata.map((f) => ({ ...f, name: r(f.name), value: r(f.value), path: r(f.path) })),
      binaryPath: r(d.body.binaryPath),
    },
    auth,
  };
}
