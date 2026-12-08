use std::time::Instant;

use reqwest::{header::{HeaderMap, HeaderName, HeaderValue}, multipart, Method};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct Header {
    pub name: String,
    pub value: String,
}

#[derive(Deserialize)]
pub struct Pair {
    pub name: String,
    pub value: String,
}

#[derive(Deserialize)]
pub struct FormField {
    pub name: String,
    /// "text" or "file"
    pub kind: String,
    /// Text value (kind = text).
    #[serde(default)]
    pub value: String,
    /// Absolute file path (kind = file).
    #[serde(default)]
    pub path: String,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Body {
    Raw { text: String },
    Urlencoded { fields: Vec<Pair> },
    Formdata { fields: Vec<FormField> },
    Binary { path: String },
}

#[derive(Deserialize)]
pub struct SendRequest {
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: Vec<Header>,
    pub body: Option<Body>,
    pub timeout_ms: Option<u64>,
}

#[derive(Serialize)]
pub struct SendResponse {
    pub status: u16,
    pub status_text: String,
    pub headers: Vec<(String, String)>,
    pub body: String,
    pub size_bytes: usize,
    pub time_ms: u128,
}

async fn read_file(path: &str) -> Result<Vec<u8>, String> {
    let p = path.to_string();
    tauri::async_runtime::spawn_blocking(move || std::fs::read(&p).map_err(|e| format!("Cannot read file '{p}': {e}")))
        .await
        .map_err(|e| e.to_string())?
}

async fn file_part(path: &str) -> Result<multipart::Part, String> {
    let bytes = read_file(path).await?;
    let name = std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".into());
    Ok(multipart::Part::bytes(bytes).file_name(name))
}

#[tauri::command]
pub async fn send_request(req: SendRequest) -> Result<SendResponse, String> {
    let method = Method::from_bytes(req.method.to_uppercase().as_bytes())
        .map_err(|e| format!("Invalid method: {e}"))?;

    let mut headers = HeaderMap::new();
    for h in req.headers.iter().filter(|h| !h.name.trim().is_empty()) {
        let name = HeaderName::from_bytes(h.name.trim().as_bytes())
            .map_err(|e| format!("Invalid header name '{}': {e}", h.name))?;
        let value = HeaderValue::from_str(&h.value)
            .map_err(|e| format!("Invalid value for header '{}': {e}", h.name))?;
        headers.append(name, value);
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(req.timeout_ms.unwrap_or(30_000)))
        .build()
        .map_err(|e| e.to_string())?;

    let mut builder = client.request(method, &req.url).headers(headers);
    builder = match req.body {
        None => builder,
        Some(Body::Raw { text }) => builder.body(text),
        Some(Body::Urlencoded { fields }) => {
            let pairs: Vec<(String, String)> = fields
                .into_iter()
                .filter(|f| !f.name.is_empty())
                .map(|f| (f.name, f.value))
                .collect();
            builder.form(&pairs)
        }
        Some(Body::Formdata { fields }) => {
            let mut form = multipart::Form::new();
            for f in fields.into_iter().filter(|f| !f.name.is_empty()) {
                if f.kind == "file" {
                    if f.path.is_empty() {
                        continue;
                    }
                    let part = file_part(&f.path).await?;
                    form = form.part(f.name, part);
                } else {
                    form = form.text(f.name, f.value);
                }
            }
            builder.multipart(form)
        }
        Some(Body::Binary { path }) => {
            let bytes = read_file(&path).await?;
            builder.body(bytes)
        }
    };

    let start = Instant::now();
    let res = builder.send().await.map_err(|e| e.to_string())?;

    let status = res.status();
    let headers = res
        .headers()
        .iter()
        .map(|(k, v)| (k.to_string(), String::from_utf8_lossy(v.as_bytes()).into_owned()))
        .collect();
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    let time_ms = start.elapsed().as_millis();

    Ok(SendResponse {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        headers,
        size_bytes: bytes.len(),
        body: String::from_utf8_lossy(&bytes).into_owned(),
        time_ms,
    })
}
