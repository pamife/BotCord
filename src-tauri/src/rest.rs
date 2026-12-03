use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{
    Client, Method,
    header::{AUTHORIZATION, HeaderMap, HeaderValue},
    multipart::{Form, Part},
};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::AppHandle;
use tokio::{sync::Mutex, time::sleep};
use zeroize::Zeroizing;

use crate::{
    diagnostics,
    error::{AppError, Result},
};

const API: &str = "https://discord.com/api/v10";
const MAX_RESPONSE: usize = 12 * 1024 * 1024;

#[derive(Deserialize)]
pub struct Upload {
    pub name: String,
    pub data: String,
}

#[derive(Default)]
struct Limits {
    routes: HashMap<String, String>,
    deadlines: HashMap<String, Instant>,
    global: Option<Instant>,
    pace: Option<Instant>,
}

pub struct Rest {
    client: Client,
    auth: HeaderValue,
    limits: Mutex<Limits>,
    base_url: String,
}

impl Rest {
    pub fn new(token: &str) -> Result<Self> {
        let authorization = Zeroizing::new(format!("Bot {token}"));
        let mut auth = HeaderValue::from_str(authorization.as_str())
            .map_err(|_| AppError::input("Invalid bot token."))?;
        auth.set_sensitive(true);
        let client = Client::builder()
            .user_agent("DiscordBot (https://github.com/pamife/BotCord, 0.1.0)")
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(25))
            .build()
            .map_err(|_| network_error())?;
        Ok(Self {
            client,
            auth,
            limits: Mutex::default(),
            base_url: API.to_owned(),
        })
    }

    pub async fn get(&self, app: &AppHandle, account: &str, path: &str) -> Result<Value> {
        self.request(app, account, Method::GET, path, None, &[])
            .await
    }

    pub async fn request(
        &self,
        app: &AppHandle,
        account: &str,
        method: Method,
        path: &str,
        body: Option<&Value>,
        uploads: &[Upload],
    ) -> Result<Value> {
        self.request_with(method, path, body, uploads, |event| {
            diagnostics::emit(app, account, "REST", event);
        })
        .await
    }

    async fn request_with(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
        uploads: &[Upload],
        report: impl Fn(&Value),
    ) -> Result<Value> {
        let route = route_key(&method, path);
        let resources = path.split('?').next().unwrap_or(path);
        let started = Instant::now();
        let mut limits = self.limits.lock().await;
        for attempt in 0..=1 {
            let bucket = limits
                .routes
                .get(&route)
                .cloned()
                .unwrap_or_else(|| route.clone());
            if let Some(deadline) = [
                limits.global,
                limits.pace,
                limits.deadlines.get(&bucket).copied(),
            ]
            .into_iter()
            .flatten()
            .max()
            {
                sleep(deadline.saturating_duration_since(Instant::now())).await;
            }
            let mut request = self
                .client
                .request(method.clone(), format!("{}{path}", self.base_url))
                .header(AUTHORIZATION, self.auth.clone());
            if !uploads.is_empty() {
                request = request.multipart(form(
                    body.ok_or_else(|| AppError::input("Missing upload payload."))?,
                    uploads,
                )?);
            } else if let Some(body) = body {
                request = request.json(body);
            }
            let response = request.send().await.map_err(|_| network_error())?;
            limits.pace = Some(Instant::now() + Duration::from_millis(25));
            let status = response.status();
            let headers = response.headers().clone();
            let parsed = body_json(response).await?;
            let reset = header_seconds(&headers, "x-ratelimit-reset-after");
            let remaining = headers
                .get("x-ratelimit-remaining")
                .and_then(|value| value.to_str().ok())
                .and_then(|value| value.parse::<u64>().ok());
            let major = major_parameter(path);
            let actual_bucket = headers
                .get("x-ratelimit-bucket")
                .and_then(|value| value.to_str().ok())
                .map(|value| format!("{value}:{major}"))
                .unwrap_or(bucket);
            if limits.routes.len() >= 2048 {
                limits.routes.clear();
            }
            limits.routes.insert(route.clone(), actual_bucket.clone());
            limits
                .deadlines
                .retain(|_, deadline| *deadline > Instant::now());
            if remaining == Some(0)
                && let Some(reset) = reset
            {
                limits
                    .deadlines
                    .insert(actual_bucket.clone(), Instant::now() + reset);
            }
            report(&json!({
                "method":method.as_str(), "endpoint":resources, "status":status.as_u16(),
                "durationMs":started.elapsed().as_millis() as u64, "remaining":remaining,
                "resetAfterMs":reset.map(|duration| duration.as_millis() as u64),
                "request":body.map(diagnostics::summary), "response":diagnostics::summary(&parsed)
            }));
            if status.as_u16() == 429 {
                let retry = header_seconds(&headers, "retry-after")
                    .or_else(|| parsed["retry_after"].as_f64().and_then(seconds))
                    .unwrap_or(Duration::from_secs(2));
                let deadline = Instant::now() + retry;
                if parsed["global"] == true {
                    limits.global = Some(deadline);
                } else {
                    limits.deadlines.insert(actual_bucket, deadline);
                }
                if attempt == 0 && retry <= Duration::from_secs(8) {
                    continue;
                }
            }
            return if status.is_success() {
                Ok(parsed)
            } else {
                Err(AppError::discord(status.as_u16()))
            };
        }
        Err(AppError::discord(429))
    }
}

async fn body_json(mut response: reqwest::Response) -> Result<Value> {
    let status = response.status();
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| network_error())? {
        if body.len() + chunk.len() > MAX_RESPONSE {
            return Err(AppError::new(
                "response_limit",
                "Discord's response exceeded the local size limit.",
            ));
        }
        body.extend_from_slice(&chunk);
    }
    if body.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_slice(&body).or_else(|_| {
        if status.is_success() {
            Err(network_error())
        } else {
            Ok(Value::Null)
        }
    })
}

pub fn form(payload: &Value, uploads: &[Upload]) -> Result<Form> {
    if uploads.len() > 10 {
        return Err(AppError::input("Choose up to 10 files."));
    }
    let mut form = Form::new();
    let mut total = 0;
    let mut attachments = Vec::new();
    for (index, upload) in uploads.iter().enumerate() {
        let name = &upload.name;
        if name.is_empty()
            || name.len() > 255
            || name
                .chars()
                .any(|c| c.is_control() || matches!(c, '/' | '\\' | '"'))
            || upload.data.len() > 14 * 1024 * 1024
        {
            return Err(AppError::input(
                "One of the files exceeds the size or filename limit.",
            ));
        }
        let bytes = STANDARD
            .decode(&upload.data)
            .map_err(|_| AppError::input("An attachment could not be decoded."))?;
        total += bytes.len();
        if bytes.len() > 10 * 1024 * 1024 || total > 20 * 1024 * 1024 {
            return Err(AppError::input(
                "File size exceeds the 10 MiB per file or 20 MiB combined limit.",
            ));
        }
        form = form.part(
            format!("files[{index}]"),
            Part::bytes(bytes).file_name(name.clone()),
        );
        attachments.push(json!({"id":index, "filename":name}));
    }
    let mut payload = payload.clone();
    payload["attachments"] = json!(attachments);
    Ok(form.text("payload_json", payload.to_string()))
}

fn network_error() -> AppError {
    AppError::new(
        "network",
        "Could not communicate with Discord. Check your connection and try again.",
    )
}

fn seconds(value: f64) -> Option<Duration> {
    (value.is_finite() && (0.0..=86400.0).contains(&value))
        .then(|| Duration::from_secs_f64(value + 0.025))
}

pub fn header_seconds(headers: &HeaderMap, key: &str) -> Option<Duration> {
    seconds(headers.get(key)?.to_str().ok()?.parse().ok()?)
}

fn major_parameter(path: &str) -> &str {
    let mut parts = path.split('?').next().unwrap_or(path).split('/').skip(1);
    match parts.next() {
        Some("channels" | "guilds" | "webhooks") => parts.next().unwrap_or_default(),
        _ => "",
    }
}

fn route_key(method: &Method, path: &str) -> String {
    let major = major_parameter(path);
    let parts: Vec<_> = path
        .split('?')
        .next()
        .unwrap_or(path)
        .split('/')
        .map(|part| {
            if part != major && part.len() >= 16 && part.bytes().all(|byte| byte.is_ascii_digit()) {
                ":id"
            } else {
                part
            }
        })
        .collect();
    format!("{} {}", method.as_str(), parts.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rate_limit_routes_share_minor_ids_and_keep_major_ids() {
        let route = |path| route_key(&Method::DELETE, path);
        assert_eq!(
            route("/channels/123456789012345678/messages/123456789012345679"),
            route("/channels/123456789012345678/messages/123456789012345680?test=1")
        );
        assert_ne!(
            route("/channels/123456789012345678/messages/123456789012345679"),
            route("/channels/123456789012345681/messages/123456789012345679")
        );
        assert!(seconds(-1.0).is_none());
    }

    #[tokio::test]
    async fn mocked_discord_retries_a_rate_limit_and_reports_safe_metadata() {
        use std::{
            cell::RefCell,
            io::{BufRead, BufReader, Write},
            net::TcpListener,
        };
        let _ = rustls::crypto::ring::default_provider().install_default();
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        let address = listener.local_addr().expect("address");
        let server = std::thread::spawn(move || {
            for (status, body) in [
                (
                    "429 Too Many Requests",
                    r#"{"retry_after":0.01,"global":true}"#,
                ),
                (
                    "200 OK",
                    r#"{"id":"900000000000000001","content":"private fixture"}"#,
                ),
            ] {
                let (mut socket, _) = listener.accept().expect("accept");
                socket
                    .set_read_timeout(Some(Duration::from_secs(2)))
                    .expect("timeout");
                let mut reader = BufReader::new(&socket);
                let mut request = String::new();
                while reader.read_line(&mut request).expect("request line") > 0
                    && !request.ends_with("\r\n\r\n")
                {}
                assert!(request.starts_with("GET /channels/1/messages/2 HTTP/1.1"));
                write!(socket, "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).expect("response");
            }
        });
        let mut rest = Rest::new("synthetic_fixture_value").expect("REST client");
        rest.base_url = format!("http://{address}");
        let reported = RefCell::new(Vec::new());
        let result = rest
            .request_with(Method::GET, "/channels/1/messages/2", None, &[], |event| {
                reported.borrow_mut().push(event.clone())
            })
            .await
            .expect("Discord response");
        assert_eq!(result["content"], "private fixture");
        let reported = reported.into_inner();
        assert_eq!(reported[0]["status"], 429);
        assert_eq!(reported[1]["status"], 200);
        assert!(
            !serde_json::to_string(&reported)
                .expect("diagnostics JSON")
                .contains("private fixture")
        );
        server.join().expect("mocked server");
    }
}
