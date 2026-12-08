import { newRow } from "./components/KeyValueEditor";
import { buildRequest } from "./buildRequest";
import { emptyAuth, emptyBody, emptyDraft, fromFile, toFile } from "./storage";
import { paramsFromUrl, parseQuery } from "./urlParams";
import type { FormField, KV, RawLang, RequestDraft } from "./types";

// ---- Import: cURL command -> request draft ------------------------------------

/** True when the text looks like a cURL command line. */
export const looksLikeCurl = (text: string) => /^\s*curl(\.exe)?\s/i.test(text);

/** Splits a command line the way a POSIX shell would (quotes, escapes, line continuations). */
function tokenize(src: string): string[] {
  const out: string[] = [];
  let cur = "";
  let has = false; // a token has started (so '' counts as an empty argument)
  const push = () => {
    if (has) out.push(cur);
    cur = "";
    has = false;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") {
      const n = src[i + 1];
      if (n === "\r" && src[i + 2] === "\n") i += 2; // line continuation
      else if (n === "\n") i += 1;
      else if (n !== undefined) {
        cur += n;
        has = true;
        i += 1;
      }
    } else if (c === "'") {
      const end = src.indexOf("'", i + 1);
      const stop = end < 0 ? src.length : end;
      cur += src.slice(i + 1, stop);
      has = true;
      i = stop;
    } else if (c === '"') {
      has = true;
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < src.length && '$"\\`\n'.includes(src[i + 1])) {
          if (src[i + 1] !== "\n") cur += src[i + 1];
          i += 2;
        } else cur += src[i++];
      }
    } else if (c === "$" && src[i + 1] === "'") {
      // ANSI-C quoting: $'a\nb'
      has = true;
      i += 2;
      while (i < src.length && src[i] !== "'") {
        if (src[i] === "\\" && i + 1 < src.length) {
          const n = src[i + 1];
          const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"' };
          const hex = n === "x" ? /^[0-9a-f]{1,2}/i.exec(src.slice(i + 2)) : n === "u" ? /^[0-9a-f]{1,4}/i.exec(src.slice(i + 2)) : null;
          if (hex) {
            cur += String.fromCharCode(parseInt(hex[0], 16));
            i += 2 + hex[0].length;
          } else {
            cur += simple[n] ?? "\\" + n;
            i += 2;
          }
        } else cur += src[i++];
      }
    } else if (/\s/.test(c)) {
      push();
    } else {
      cur += c;
      has = true;
    }
  }
  push();
  return out;
}

const SHORT_ARG = new Set("XHdFuAebmoxwcTKErCPQtUzyYD".split(""));
const SHORT_TO_LONG: Record<string, string> = {
  X: "request", H: "header", d: "data", F: "form", u: "user", A: "user-agent",
  e: "referer", b: "cookie", I: "head", G: "get",
};
const LONG_ARG = new Set([
  "request", "header", "data", "data-raw", "data-ascii", "data-binary", "data-urlencode", "form", "form-string",
  "user", "user-agent", "referer", "cookie", "url", "json", "oauth2-bearer", "output", "max-time", "connect-timeout",
  "proxy", "cacert", "cert", "key", "write-out", "cookie-jar", "upload-file", "config", "range", "retry",
  "retry-delay", "retry-max-time", "resolve", "interface", "dump-header", "limit-rate", "proxy-user",
]);

const RAW_BY_TYPE: [string, RawLang][] = [
  ["json", "json"], ["xml", "xml"], ["html", "html"], ["javascript", "javascript"], ["text/plain", "text"],
];

const row = (name: string, value: string): KV => ({ ...newRow(), name, value });

/** Parses a cURL command into a request. Throws an Error with a readable message on failure. */
export function parseCurl(text: string): RequestDraft {
  if (!looksLikeCurl(text)) throw new Error("Not a cURL command (it should start with “curl”).");
  const tokens = tokenize(text).slice(1);

  let url = "";
  let method = "";
  let head = false;
  let get = false;
  let user: string | null = null;
  let bearer: string | null = null;
  const headers: [string, string][] = [];
  const datas: { v: string; raw: boolean }[] = [];
  const forms: string[] = [];

  const handle = (name: string, val: string) => {
    switch (name) {
      case "request": method = val.toUpperCase(); break;
      case "header": {
        const i = val.indexOf(":");
        if (i > 0) headers.push([val.slice(0, i).trim(), val.slice(i + 1).trim()]);
        break;
      }
      case "data": case "data-ascii": case "data-binary": datas.push({ v: val, raw: false }); break;
      case "data-raw": datas.push({ v: val, raw: true }); break;
      case "data-urlencode": {
        const i = val.indexOf("=");
        datas.push({ v: i < 0 ? encodeURIComponent(val) : (i > 0 ? val.slice(0, i) + "=" : "") + encodeURIComponent(val.slice(i + 1)), raw: true });
        break;
      }
      case "json":
        datas.push({ v: val, raw: true });
        if (!headers.some(([n]) => n.toLowerCase() === "content-type")) headers.push(["Content-Type", "application/json"]);
        if (!headers.some(([n]) => n.toLowerCase() === "accept")) headers.push(["Accept", "application/json"]);
        break;
      case "form": case "form-string": forms.push(val); break;
      case "user": user = val; break;
      case "user-agent": headers.push(["User-Agent", val]); break;
      case "referer": headers.push(["Referer", val]); break;
      case "cookie": if (val.includes("=")) headers.push(["Cookie", val]); break;
      case "oauth2-bearer": bearer = val; break;
      case "head": head = true; break;
      case "get": get = true; break;
      case "url": url = val; break;
    }
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.startsWith("--") && t.length > 2) {
      const eq = t.indexOf("=");
      const name = eq > 0 ? t.slice(2, eq) : t.slice(2);
      if (LONG_ARG.has(name)) handle(name, eq > 0 ? t.slice(eq + 1) : (tokens[++i] ?? ""));
      else handle(name, "");
    } else if (t.startsWith("-") && t.length > 1) {
      for (let j = 1; j < t.length; j++) {
        const c = t[j];
        if (SHORT_ARG.has(c)) {
          handle(SHORT_TO_LONG[c] ?? c, t.slice(j + 1) || (tokens[++i] ?? ""));
          break;
        }
        handle(SHORT_TO_LONG[c] ?? c, "");
      }
    } else if (!url) {
      url = t;
    }
  }
  if (!url) throw new Error("No URL found in the cURL command.");

  const draft = emptyDraft();
  const hdr = (n: string) => headers.find(([k]) => k.toLowerCase() === n);
  const dropHdr = (n: string) => {
    const i = headers.findIndex(([k]) => k.toLowerCase() === n);
    if (i >= 0) headers.splice(i, 1);
  };

  // ---- Auth
  // An explicit Authorization header wins over -u / --oauth2-bearer, as it does in curl itself.
  const auth = emptyAuth();
  if (!hdr("authorization") && user !== null) {
    const u = user as string;
    const i = u.indexOf(":");
    Object.assign(auth, { type: "basic", username: i < 0 ? u : u.slice(0, i), password: i < 0 ? "" : u.slice(i + 1) });
  } else if (!hdr("authorization") && bearer !== null) {
    Object.assign(auth, { type: "bearer", token: bearer });
  } else {
    const a = hdr("authorization");
    const m = a && /^(bearer|basic)\s+(.+)$/i.exec(a[1]);
    if (m && m[1].toLowerCase() === "bearer") {
      Object.assign(auth, { type: "bearer", token: m[2] });
      dropHdr("authorization");
    } else if (m) {
      try {
        const decoded = new TextDecoder().decode(Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0)));
        const i = decoded.indexOf(":");
        if (i >= 0) {
          Object.assign(auth, { type: "basic", username: decoded.slice(0, i), password: decoded.slice(i + 1) });
          dropHdr("authorization");
        }
      } catch {
        /* not base64: keep it as a plain header */
      }
    }
  }

  // ---- Body
  const textData = datas.filter((d) => d.raw || !d.v.startsWith("@")).map((d) => d.v);
  const fileData = datas.find((d) => !d.raw && d.v.startsWith("@"));
  const joined = textData.join("&");
  let hasBody = false;

  if (get && joined) {
    url += (url.includes("?") ? "&" : "?") + joined;
  } else if (forms.length) {
    hasBody = true;
    draft.body = {
      ...emptyBody(),
      type: "formdata",
      formdata: forms.map((f): FormField => {
        const i = f.indexOf("=");
        const name = i < 0 ? f : f.slice(0, i);
        const v = i < 0 ? "" : f.slice(i + 1);
        const isFile = v.startsWith("@") || v.startsWith("<");
        return { ...newRow(), name, kind: isFile ? "file" : "text", value: isFile ? "" : v, path: isFile ? v.slice(1).split(";")[0] : "" };
      }),
    };
    dropHdr("content-type"); // the multipart boundary is generated at send time
  } else if (fileData) {
    hasBody = true;
    draft.body = { ...emptyBody(), type: "binary", binaryPath: fileData.v.slice(1) };
  } else if (joined !== "") {
    hasBody = true;
    const ct = hdr("content-type")?.[1].toLowerCase() ?? "";
    const typed = RAW_BY_TYPE.find(([k]) => ct.includes(k));
    const body = emptyBody();
    if (typed) {
      Object.assign(body, { type: "raw", raw: joined, rawLang: typed[1] });
    } else if (!ct && /^\s*[{[]/.test(joined)) {
      Object.assign(body, { type: "raw", raw: joined, rawLang: "json" });
    } else if ((!ct || ct.includes("x-www-form-urlencoded")) && joined.split("&").every((p) => p.includes("="))) {
      Object.assign(body, { type: "urlencoded", urlencoded: parseQuery(joined.replace(/\+/g, " ")).map((p) => row(p.name, p.value)) });
      dropHdr("content-type"); // set by the sender for urlencoded bodies
    } else {
      Object.assign(body, { type: "raw", raw: joined, rawLang: "text" });
      if (!ct) headers.push(["Content-Type", "application/x-www-form-urlencoded"]); // what curl sends
    }
    draft.body = body;
  }

  draft.method = method || (head ? "HEAD" : hasBody ? "POST" : "GET");
  draft.url = url;
  draft.params = paramsFromUrl(url, [newRow()]);
  draft.headers = headers.map(([n, v]) => row(n, v));
  draft.auth = auth;
  return draft;
}

// ---- Export: request draft -> cURL command ------------------------------------

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * Builds a cURL command. Secret auth values are stripped first (same rule as saving a
 * request); `{{variables}}` stay as written, so the command is not usable until they are filled in.
 */
export function toCurl(draft: RequestDraft): string {
  const req = buildRequest(fromFile(toFile("", draft)));
  const body = req.body as
    | null
    | { type: "raw"; text: string }
    | { type: "urlencoded"; fields: { name: string; value: string }[] }
    | { type: "formdata"; fields: { name: string; kind: string; value: string; path: string }[] }
    | { type: "binary"; path: string };

  const parts = ["curl"];
  if (req.method === "HEAD") parts.push("--head");
  else if (req.method !== "GET" && !(req.method === "POST" && body)) parts.push(`-X ${req.method}`);
  parts.push(q(req.url));
  for (const h of req.headers) parts.push(`-H ${q(`${h.name}: ${h.value}`)}`);
  if (body?.type === "raw") parts.push(`--data-raw ${q(body.text)}`);
  else if (body?.type === "urlencoded") body.fields.forEach((f) => parts.push(`--data-urlencode ${q(`${f.name}=${f.value}`)}`));
  else if (body?.type === "formdata")
    body.fields.forEach((f) => parts.push(`-F ${q(f.kind === "file" ? `${f.name}=@${f.path}` : `${f.name}=${f.value}`)}`));
  else if (body?.type === "binary") parts.push(`--data-binary ${q("@" + body.path)}`);
  return parts.join(" \\\n  ");
}
