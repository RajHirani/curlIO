//! OAuth 2.0 token requests for the non-interactive grants
//! (client credentials, resource owner password). Secrets are only sent to the
//! token URL the user entered and are never logged or echoed in errors.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Deserialize)]
pub struct TokenRequest {
    pub token_url: String,
    /// "client_credentials" or "password"
    pub grant: String,
    pub client_id: String,
    #[serde(default)]
    pub client_secret: String,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub scope: String,
    /// "basic" (Authorization header) or "body" (form fields)
    pub client_auth: String,
}

#[derive(Serialize)]
pub struct TokenResponse {
    pub access_token: String,
    pub token_type: String,
    pub expires_in: Option<u64>,
    pub scope: Option<String>,
}

#[tauri::command]
pub async fn oauth2_token(req: TokenRequest) -> Result<TokenResponse, String> {
    if !(req.token_url.starts_with("http://") || req.token_url.starts_with("https://")) {
        return Err("Token URL must start with http:// or https://".into());
    }
    if req.grant != "client_credentials" && req.grant != "password" {
        return Err(format!("Unsupported grant type: {}", req.grant));
    }

    let mut form: Vec<(&str, String)> = vec![("grant_type", req.grant.clone())];
    if req.grant == "password" {
        form.push(("username", req.username.clone()));
        form.push(("password", req.password.clone()));
    }
    if !req.scope.trim().is_empty() {
        form.push(("scope", req.scope.trim().to_string()));
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let mut builder = client.post(&req.token_url).header("Accept", "application/json");
    if req.client_auth == "basic" {
        builder = builder.basic_auth(&req.client_id, Some(&req.client_secret));
    } else {
        form.push(("client_id", req.client_id.clone()));
        if !req.client_secret.is_empty() {
            form.push(("client_secret", req.client_secret.clone()));
        }
    }

    let res = builder.form(&form).send().await.map_err(|e| e.to_string())?;
    let status = res.status();
    let text = res.text().await.map_err(|e| e.to_string())?;
    let json: Value = serde_json::from_str(&text).unwrap_or(Value::Null);

    if !status.is_success() {
        let detail = json
            .get("error_description")
            .or_else(|| json.get("error"))
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| text.chars().take(200).collect());
        return Err(format!("Token request failed ({}): {detail}", status.as_u16()));
    }

    let access_token = json
        .get("access_token")
        .and_then(Value::as_str)
        .ok_or("Token response has no access_token")?
        .to_string();
    Ok(TokenResponse {
        access_token,
        token_type: json
            .get("token_type")
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty())
            .unwrap_or("Bearer")
            .to_string(),
        expires_in: json.get("expires_in").and_then(|v| v.as_u64().or_else(|| v.as_str()?.parse().ok())),
        scope: json.get("scope").and_then(Value::as_str).map(str::to_string),
    })
}
