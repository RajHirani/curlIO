import { useState } from "react";
import { fetchOAuthToken, oauthProblem, tokenExpired } from "../oauth";
import type { Auth, AuthType, OAuthGrant } from "../types";

interface Props {
  auth: Auth;
  onChange: (auth: Auth) => void;
}

export function AuthEditor({ auth, onChange }: Props) {
  const [fetching, setFetching] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const set = (patch: Partial<Auth>) => onChange({ ...auth, ...patch });
  const field = (label: string, key: keyof Auth, type = "text") => (
    <label>
      {label}
      <input
        type={type}
        value={auth[key] as string}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </label>
  );

  const getToken = async () => {
    setFetching(true);
    setTokenError(null);
    try {
      onChange(await fetchOAuthToken(auth));
    } catch (e) {
      setTokenError(String(e));
    } finally {
      setFetching(false);
    }
  };

  const problem = auth.type === "oauth2" ? oauthProblem(auth) : null;
  const tokenState = !auth.accessToken
    ? "No token yet"
    : tokenExpired(auth)
      ? "Token expired"
      : auth.expiresAt
        ? `Token valid until ${new Date(auth.expiresAt).toLocaleTimeString()}`
        : "Token ready (no expiry reported)";

  return (
    <div className={auth.type === "oauth2" ? "auth two-col" : "auth"}>
      <label className="span2">
        Type
        <select value={auth.type} onChange={(e) => set({ type: e.target.value as AuthType })}>
          <option value="none">No auth</option>
          <option value="bearer">Bearer token</option>
          <option value="basic">Basic</option>
          <option value="apikey">API key</option>
          <option value="oauth2">OAuth 2.0</option>
        </select>
      </label>
      {auth.type === "bearer" && field("Token", "token", "password")}
      {auth.type === "basic" && (
        <>
          {field("Username", "username")}
          {field("Password", "password", "password")}
        </>
      )}
      {auth.type === "apikey" && (
        <>
          {field("Key", "keyName")}
          {field("Value", "keyValue", "password")}
          <label>
            Add to
            <select
              value={auth.keyIn}
              onChange={(e) => set({ keyIn: e.target.value as Auth["keyIn"] })}
            >
              <option value="header">Header</option>
              <option value="query">Query params</option>
            </select>
          </label>
        </>
      )}
      {auth.type === "oauth2" && (
        <>
          <label>
            Grant type
            <select value={auth.grant} onChange={(e) => set({ grant: e.target.value as OAuthGrant })}>
              <option value="client_credentials">Client credentials</option>
              <option value="password">Password</option>
            </select>
          </label>
          {field("Access token URL", "tokenUrl")}
          {field("Client ID", "clientId")}
          {field("Client secret", "clientSecret", "password")}
          {auth.grant === "password" && (
            <>
              {field("Username", "username")}
              {field("Password", "password", "password")}
            </>
          )}
          {field("Scope", "scope")}
          <label>
            Send client credentials
            <select
              value={auth.clientAuth}
              onChange={(e) => set({ clientAuth: e.target.value as Auth["clientAuth"] })}
            >
              <option value="basic">As Basic auth header</option>
              <option value="body">In request body</option>
            </select>
          </label>
          <div className="oauth-token span2">
            <button
              type="button"
              className="secondary"
              onClick={getToken}
              disabled={fetching || problem !== null}
              title={problem ?? ""}
            >
              {fetching ? "Requesting…" : "Get new access token"}
            </button>
            <span className={`small ${auth.accessToken && !tokenExpired(auth) ? "" : "muted"}`}>{tokenState}</span>
          </div>
          {tokenError && <div className="error-text span2">{tokenError}</div>}
          <p className="muted small span2">
            If no valid token is present, one is requested automatically when you send. Authorization code flow is
            not supported yet.
          </p>
        </>
      )}
    </div>
  );
}
