import { RAW_CONTENT_TYPES, type RequestDraft } from "./types";

const active = (rows: RequestDraft["params"]) =>
  rows.filter((r) => r.enabled && r.name.trim() !== "");

/** Body payload for the Rust `send_request` command (see `Body` in http.rs). */
function buildBody(d: RequestDraft) {
  const b = d.body;
  switch (b.type) {
    case "raw":
      return b.raw === "" ? null : { type: "raw", text: b.raw };
    case "urlencoded": {
      const fields = active(b.urlencoded).map((r) => ({ name: r.name.trim(), value: r.value }));
      return fields.length ? { type: "urlencoded", fields } : null;
    }
    case "formdata": {
      const fields = b.formdata
        .filter((f) => f.enabled && f.name.trim() !== "")
        .map((f) => ({ name: f.name.trim(), kind: f.kind, value: f.value, path: f.path }));
      return fields.length ? { type: "formdata", fields } : null;
    }
    case "binary":
      return b.binaryPath ? { type: "binary", path: b.binaryPath } : null;
    default:
      return null;
  }
}

/** Turns the editor state into the payload for the Rust `send_request` command. */
export function buildRequest(d: RequestDraft) {
  const headers = active(d.headers).map((h) => ({ name: h.name.trim(), value: h.value }));
  const hasHeader = (name: string) => headers.some((h) => h.name.toLowerCase() === name);
  // Query params already live in the URL text (kept in sync with the Params table).
  let url = d.url.trim();
  const extraQuery = new URLSearchParams();

  const { auth } = d;
  if (auth.type === "bearer" && auth.token) {
    headers.push({ name: "Authorization", value: `Bearer ${auth.token}` });
  } else if (auth.type === "basic") {
    const bytes = new TextEncoder().encode(`${auth.username}:${auth.password}`);
    const b64 = btoa(String.fromCharCode(...bytes));
    headers.push({ name: "Authorization", value: `Basic ${b64}` });
  } else if (auth.type === "apikey" && auth.keyName) {
    if (auth.keyIn === "header") headers.push({ name: auth.keyName, value: auth.keyValue });
    else extraQuery.append(auth.keyName, auth.keyValue);
  } else if (auth.type === "oauth2" && auth.accessToken) {
    headers.push({ name: "Authorization", value: `${auth.tokenType || "Bearer"} ${auth.accessToken}` });
  }

  const qs = extraQuery.toString();
  if (qs) {
    const hash = url.indexOf("#");
    const head = hash >= 0 ? url.slice(0, hash) : url;
    const tail = hash >= 0 ? url.slice(hash) : "";
    url = head + (head.includes("?") ? "&" : "?") + qs + tail;
  }
  // No scheme given: assume http. A leading {{variable}} may hold the scheme, so leave those alone.
  if (url && !url.startsWith("{{") && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = "http://" + url;

  const noBody = ["GET", "HEAD"].includes(d.method);
  const body = noBody ? null : buildBody(d);

  // Sensible Content-Type defaults unless the user set one. Urlencoded and
  // multipart are handled in Rust (multipart needs its generated boundary).
  if (body && !hasHeader("content-type")) {
    if (body.type === "raw") headers.push({ name: "Content-Type", value: RAW_CONTENT_TYPES[d.body.rawLang] });
    if (body.type === "binary") headers.push({ name: "Content-Type", value: "application/octet-stream" });
  }
  // A user-set multipart Content-Type would lack the boundary, so drop it.
  const finalHeaders =
    body?.type === "formdata" ? headers.filter((h) => h.name.toLowerCase() !== "content-type") : headers;

  return { method: d.method, url, headers: finalHeaders, body };
}
