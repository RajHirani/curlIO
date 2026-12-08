import { invoke } from "@tauri-apps/api/core";
import type { Auth } from "./types";

interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number | null;
  scope: string | null;
}

/** Why the OAuth 2.0 settings can't be used yet, or null when complete. */
export function oauthProblem(a: Auth): string | null {
  if (!a.tokenUrl.trim()) return "Enter the access token URL";
  if (!a.clientId.trim()) return "Enter the client ID";
  if (a.grant === "password" && !a.username.trim()) return "Enter the username";
  return null;
}

export const tokenExpired = (a: Auth) => a.expiresAt !== null && Date.now() > a.expiresAt - 5_000;

/** Fetches a token via Rust and returns the auth with the token fields filled in. */
export async function fetchOAuthToken(a: Auth): Promise<Auth> {
  const res = await invoke<TokenResponse>("oauth2_token", {
    req: {
      token_url: a.tokenUrl.trim(),
      grant: a.grant,
      client_id: a.clientId.trim(),
      client_secret: a.clientSecret,
      username: a.username,
      password: a.password,
      scope: a.scope,
      client_auth: a.clientAuth,
    },
  });
  return {
    ...a,
    accessToken: res.access_token,
    tokenType: res.token_type,
    expiresAt: res.expires_in ? Date.now() + res.expires_in * 1000 : null,
  };
}
