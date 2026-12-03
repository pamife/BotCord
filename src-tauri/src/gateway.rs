use std::{collections::HashSet, time::Duration};

use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::AppHandle;
use twilight_gateway::{Intents, Message, Shard, ShardId};
use zeroize::Zeroizing;

use crate::{database::Database, diagnostics};

#[derive(Deserialize)]
struct Packet {
    op: u8,
    s: Option<u64>,
    t: Option<String>,
    #[serde(default)]
    d: Value,
}

fn keep_dispatch(sequence: &mut Option<u64>, next: Option<u64>, ready: bool) -> bool {
    if ready {
        *sequence = None;
    }
    match next {
        Some(next) if sequence.is_some_and(|last| next <= last) => false,
        Some(next) => {
            *sequence = Some(next);
            true
        }
        None => true,
    }
}

pub async fn run(
    app: AppHandle,
    db: Database,
    id: String,
    token: Zeroizing<String>,
    content: bool,
) {
    let mut intents = Intents::GUILDS
        | Intents::GUILD_MESSAGES
        | Intents::DIRECT_MESSAGES
        | Intents::GUILD_MESSAGE_REACTIONS
        | Intents::DIRECT_MESSAGE_REACTIONS;
    if content {
        intents |= Intents::MESSAGE_CONTENT;
    }
    let mut shard = Shard::new(ShardId::ONE, token.to_string(), intents);
    drop(token);
    diagnostics::emit(&app, &id, "CONNECTION", &json!({ "state":"connecting" }));
    let mut sequence = None;
    let mut dms = db
        .dms(id.clone())
        .await
        .unwrap_or_default()
        .into_iter()
        .filter_map(|channel| channel["id"].as_str().map(str::to_owned))
        .collect::<HashSet<_>>();
    while let Some(message) = shard.next().await {
        match message {
            Ok(Message::Text(text)) => {
                let Ok(packet) = serde_json::from_str::<Packet>(&text) else {
                    continue;
                };
                match packet.op {
                    0 => {
                        let Some(name) = packet.t.as_deref() else {
                            continue;
                        };
                        if !keep_dispatch(&mut sequence, packet.s, name == "READY") {
                            continue;
                        }
                        if matches!(name, "READY" | "RESUMED") {
                            diagnostics::emit(
                                &app,
                                &id,
                                "CONNECTION",
                                &json!({ "state":"online" }),
                            );
                        }
                        diagnostics::emit(
                            &app,
                            &id,
                            "GATEWAY",
                            &json!({ "event":name, "sequence":packet.s, "data":diagnostics::summary(&packet.d) }),
                        );
                        if name == "MESSAGE_CREATE"
                            && packet.d["guild_id"].is_null()
                            && let Some(dm) = dm_from_message(&packet.d, &id)
                            && let Some(dm_id) = dm["id"].as_str()
                            && dms.insert(dm_id.to_owned())
                        {
                            if dms.len() > 400 {
                                dms.clear();
                            }
                            let db = db.clone();
                            let id_for_save = id.clone();
                            let copy = dm.clone();
                            tokio::spawn(async move {
                                let _ = db.save_dm(id_for_save, copy).await;
                            });
                            diagnostics::emit(&app, &id, "CHANNEL_CREATE", &dm);
                        }
                        if allowed_dispatch(name) {
                            let data = if matches!(name, "READY" | "RESUMED" | "GUILD_CREATE") {
                                Value::Null
                            } else {
                                packet.d
                            };
                            diagnostics::emit(&app, &id, name, &data);
                        }
                    }
                    11 => {
                        let latency = shard
                            .latency()
                            .average()
                            .map(|delay| delay.as_millis() as u64);
                        diagnostics::emit(
                            &app,
                            &id,
                            "CONNECTION",
                            &json!({ "state":"online", "latency":latency }),
                        );
                    }
                    _ => {}
                }
            }
            Ok(Message::Close(frame)) => {
                let status = frame.as_ref().map(|frame| frame.code);
                if let Some(detail) = fatal_close(status) {
                    diagnostics::emit(
                        &app,
                        &id,
                        "CONNECTION",
                        &json!({ "state":"failed", "detail":detail, "closeCode":status }),
                    );
                    return;
                }
                diagnostics::emit(
                    &app,
                    &id,
                    "CONNECTION",
                    &json!({ "state":"reconnecting", "closeCode":status }),
                );
            }
            Err(_) => {
                diagnostics::emit(
                    &app,
                    &id,
                    "CONNECTION",
                    &json!({ "state":"reconnecting", "detail":"Gateway connection interrupted." }),
                );
                // Twilight backs off its own connection attempts and resumes with the previous sequence.
                tokio::time::sleep(Duration::from_millis(350)).await;
            }
        }
    }
    diagnostics::emit(&app, &id, "CONNECTION", &json!({ "state":"offline" }));
}

fn fatal_close(code: Option<u16>) -> Option<&'static str> {
    match code {
        Some(4004) => Some("Discord rejected the saved token."),
        Some(4010..=4012) => {
            Some("Discord requires a different shard configuration for this application.")
        }
        Some(4013 | 4014) => Some(
            "Discord rejected the selected Gateway intents. Check Message Content in the Developer Portal.",
        ),
        _ => None,
    }
}

fn allowed_dispatch(name: &str) -> bool {
    matches!(
        name,
        "READY"
            | "RESUMED"
            | "MESSAGE_CREATE"
            | "MESSAGE_UPDATE"
            | "MESSAGE_DELETE"
            | "MESSAGE_DELETE_BULK"
            | "MESSAGE_REACTION_ADD"
            | "MESSAGE_REACTION_REMOVE"
            | "MESSAGE_REACTION_REMOVE_ALL"
            | "MESSAGE_REACTION_REMOVE_EMOJI"
            | "CHANNEL_CREATE"
            | "CHANNEL_UPDATE"
            | "CHANNEL_DELETE"
            | "GUILD_CREATE"
            | "GUILD_UPDATE"
            | "GUILD_DELETE"
            | "THREAD_CREATE"
            | "THREAD_UPDATE"
            | "THREAD_DELETE"
    )
}

fn dm_from_message(message: &Value, id: &str) -> Option<Value> {
    let channel = message["channel_id"].as_str()?;
    let author = &message["author"];
    if author["id"].as_str()? == id {
        return None;
    }
    Some(json!({
        "id":channel, "type":1, "last_message_id":message["id"],
        "recipients":[{ "id":author["id"], "username":author["username"], "avatar":author["avatar"], "global_name":author["global_name"] }]
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resumed_sequence_drops_replays_and_new_ready_resets_it() {
        let mut sequence = None;
        assert!(keep_dispatch(&mut sequence, Some(99), true));
        assert!(!keep_dispatch(&mut sequence, Some(99), false));
        assert!(!keep_dispatch(&mut sequence, Some(98), false));
        assert!(keep_dispatch(&mut sequence, Some(101), false));
        assert!(keep_dispatch(&mut sequence, Some(1), true));
        assert!(fatal_close(Some(4014)).is_some());
        assert!(fatal_close(Some(4009)).is_none());
    }
}
