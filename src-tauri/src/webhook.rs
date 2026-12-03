use reqwest::{Client, Url};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use tauri::{AppHandle, State};
use tokio::sync::Mutex;

use crate::{
    credentials, diagnostics,
    error::{AppError, Result},
    ipc::snowflake,
    messages,
    rest::{self, Upload},
};

#[derive(Default)]
pub struct WebhookLimit(Mutex<Option<Instant>>);

fn url(value: &str) -> Result<(String, Url)> {
    let invalid = || AppError::input("Paste a Discord webhook URL from the destination channel.");
    let input = Url::parse(value.trim()).map_err(|_| invalid())?;
    if input.scheme() != "https"
        || input.host_str() != Some("discord.com")
        || !input.username().is_empty()
        || input.password().is_some()
        || input.port().is_some()
        || input.fragment().is_some()
        || input.query().is_some()
    {
        return Err(invalid());
    }
    let segments: Vec<_> = input.path_segments().ok_or_else(invalid)?.collect();
    let (id, token) = match segments.as_slice() {
        ["api", "webhooks", id, token] | ["api", "v10", "webhooks", id, token] => {
            (snowflake(id)?, token)
        }
        _ => return Err(invalid()),
    };
    if !(30..=180).contains(&token.len())
        || !token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    {
        return Err(invalid());
    }
    let target = Url::parse(&format!(
        "https://discord.com/api/v10/webhooks/{id}/{token}?wait=true&with_components=true"
    ))
    .map_err(|_| invalid())?;
    Ok((id.to_owned(), target))
}

#[tauri::command]
pub async fn send_webhook(
    app: AppHandle,
    limit: State<'_, WebhookLimit>,
    account_id: String,
    payload: Value,
    files: Vec<Upload>,
) -> Result<()> {
    let payload = messages::safe_payload(payload, false)?;
    let secret = tokio::task::spawn_blocking(|| credentials::prompt("Send through a Discord webhook", "Paste the destination webhook URL in the password field. Selecting OK sends the message."))
        .await.map_err(|_| AppError::new("webhook", "Could not open the native webhook dialog."))??;
    let (id, target) = url(&secret)?;
    drop(secret);
    let mut next = limit.0.lock().await;
    if let Some(deadline) = *next
        && deadline > Instant::now()
    {
        return Err(AppError::discord(429));
    }
    let started = Instant::now();
    let error = || {
        AppError::new(
            "webhook",
            "The Discord webhook request could not be completed.",
        )
    };
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| error())?;
    let request = client.post(target);
    let request = if files.is_empty() {
        request.json(&payload)
    } else {
        request.multipart(rest::form(&payload, &files)?)
    };
    let response = request.send().await.map_err(|_| error())?;
    let status = response.status();
    let retry = rest::header_seconds(response.headers(), "retry-after").or_else(|| {
        (response
            .headers()
            .get("x-ratelimit-remaining")
            .and_then(|value| value.to_str().ok())
            == Some("0"))
        .then(|| rest::header_seconds(response.headers(), "x-ratelimit-reset-after"))
        .flatten()
    });
    *next = retry
        .map(|duration| Instant::now() + duration)
        .or_else(|| (status.as_u16() == 429).then(|| Instant::now() + Duration::from_secs(2)));
    diagnostics::emit(
        &app,
        &account_id,
        "REST",
        &json!({
            "method":"POST", "endpoint":format!("/webhooks/{id}/[redacted]"), "status":status.as_u16(),
            "durationMs":started.elapsed().as_millis() as u64, "request":diagnostics::summary(&payload)
        }),
    );
    if status.is_success() {
        Ok(())
    } else {
        Err(AppError::discord(status.as_u16()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn webhook_targets_stay_on_the_official_origin() {
        assert!(url("https://discord.com.evil.example/api/webhooks/10/test").is_err());
        assert!(url("https://discord.com/api/webhooks/10/test?wait=true").is_err());
        assert!(
            url("https://discord.com/api/webhooks/10/synthetic_hook_credential_for_testing")
                .is_ok()
        );
    }
}
