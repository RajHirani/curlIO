import { newRow } from "./components/KeyValueEditor";
import type { KV } from "./types";

/** Splits "base?query#hash" so the query can be rewritten without touching the rest. */
export function splitUrl(url: string): { base: string; query: string | null; hash: string } {
  const h = url.indexOf("#");
  const hash = h >= 0 ? url.slice(h) : "";
  const rest = h >= 0 ? url.slice(0, h) : url;
  const q = rest.indexOf("?");
  return q >= 0
    ? { base: rest.slice(0, q), query: rest.slice(q + 1), hash }
    : { base: rest, query: null, hash };
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s; // leave malformed escapes as typed
  }
};

// Keep {{variables}} readable instead of percent-encoding the braces.
const encode = (s: string) => encodeURIComponent(s).replace(/%7B%7B/gi, "{{").replace(/%7D%7D/gi, "}}");

export function parseQuery(query: string): { name: string; value: string }[] {
  return query
    .split("&")
    .filter((part) => part !== "")
    .map((part) => {
      const i = part.indexOf("=");
      return i >= 0
        ? { name: decode(part.slice(0, i)), value: decode(part.slice(i + 1)) }
        : { name: decode(part), value: "" };
    });
}

const isActive = (r: KV) => r.enabled && (r.name !== "" || r.value !== "");

/** URL text -> params rows. Disabled rows are kept in place; enabled rows follow the URL. */
export function paramsFromUrl(url: string, rows: KV[]): KV[] {
  const { query } = splitUrl(url);
  const parsed = query ? parseQuery(query) : [];
  const out: KV[] = [];
  let i = 0;
  for (const r of rows) {
    if (!r.enabled) {
      out.push(r);
    } else if (i < parsed.length) {
      out.push({ ...r, name: parsed[i].name, value: parsed[i].value });
      i++;
    } // else: this enabled row no longer exists in the URL
  }
  for (; i < parsed.length; i++) out.push({ ...newRow(), ...parsed[i] });
  return out.length ? out : [newRow()];
}

/** Params rows -> URL text. Only enabled, non-empty rows are written. */
export function urlFromParams(url: string, rows: KV[]): string {
  const { base, hash } = splitUrl(url);
  const query = rows
    .filter(isActive)
    .map((r) => `${encode(r.name)}=${encode(r.value)}`)
    .join("&");
  return base + (query ? `?${query}` : "") + hash;
}
