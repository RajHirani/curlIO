export interface KV {
  id: number;
  enabled: boolean;
  name: string;
  value: string;
}

export type AuthType = "none" | "bearer" | "basic" | "apikey" | "oauth2";
export type OAuthGrant = "client_credentials" | "password";

export interface Auth {
  type: AuthType;
  token: string; // bearer
  username: string; // basic
  password: string; // basic
  keyName: string; // apikey
  keyValue: string; // apikey
  keyIn: "header" | "query"; // apikey
  // oauth2 (username/password are reused for the password grant)
  grant: OAuthGrant;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  scope: string;
  clientAuth: "basic" | "body";
  /** Fetched token. Kept in memory only, never saved to disk or history. */
  accessToken: string;
  tokenType: string;
  /** Epoch ms, or null when the server gave no expiry. */
  expiresAt: number | null;
}

export type BodyType = "none" | "raw" | "urlencoded" | "formdata" | "binary";
export type RawLang = "json" | "text" | "xml" | "html" | "javascript";

export interface FormField extends KV {
  kind: "text" | "file";
  /** Absolute path on disk when kind is "file". */
  path: string;
}

export interface Body {
  type: BodyType;
  raw: string;
  rawLang: RawLang;
  urlencoded: KV[];
  formdata: FormField[];
  binaryPath: string;
}

export interface RequestDraft {
  method: string;
  url: string;
  params: KV[];
  headers: KV[];
  body: Body;
  auth: Auth;
  scripts: Scripts;
}

/** JavaScript run in the sandbox before sending (`pre`) and after the response (`test`). */
export interface Scripts {
  pre: string;
  test: string;
}

export interface SendResponse {
  status: number;
  status_text: string;
  headers: [string, string][];
  body: string;
  size_bytes: number;
  time_ms: number;
}

export const RAW_CONTENT_TYPES: Record<RawLang, string> = {
  json: "application/json",
  text: "text/plain",
  xml: "application/xml",
  html: "text/html",
  javascript: "application/javascript",
};

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
