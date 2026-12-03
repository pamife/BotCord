use serde::Serialize;
use serde_json::Value;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Signal<'a> {
    account_id: &'a str,
    name: &'a str,
    time: u64,
    data: &'a Value,
}

pub fn emit(app: &AppHandle, account_id: &str, name: &str, data: &Value) {
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let _ = app.emit_to(
        "main",
        "botcord-signal",
        Signal {
            account_id,
            name,
            time,
            data,
        },
    );
}

// Keep diagnostic metadata separate from message data. The JSON inspector should never
// receive interaction tokens, webhook URLs, session IDs, or private message bodies.
pub fn summary(value: &Value) -> Value {
    match value {
        Value::Array(values) => serde_json::json!({ "items": values.len() }),
        Value::Object(object) => {
            let mut keys: Vec<_> = object
                .keys()
                .filter(|key| {
                    matches!(
                        key.as_str(),
                        "id" | "type"
                            | "guild_id"
                            | "channel_id"
                            | "message_id"
                            | "content"
                            | "embeds"
                            | "components"
                            | "attachments"
                            | "name"
                            | "user"
                            | "roles"
                            | "messages"
                            | "threads"
                            | "code"
                    )
                })
                .cloned()
                .collect();
            keys.sort();
            serde_json::json!({ "fields": keys, "id": value["id"].as_str(), "channel_id": value["channel_id"].as_str(), "guild_id": value["guild_id"].as_str() })
        }
        _ => Value::Null,
    }
}
