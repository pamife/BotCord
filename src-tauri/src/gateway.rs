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

#[derive(Clone, Copy)]
pub struct Features {
    pub content: bool,
    pub members: bool,
    pub presence: bool,
}

impl Features {
    pub fn from_application_flags(flags: u64, content: bool) -> Self {
        Self {
            content: content && flags & ((1 << 18) | (1 << 19)) != 0,
            members: flags & ((1 << 14) | (1 << 15)) != 0,
            presence: flags & ((1 << 12) | (1 << 13)) != 0,
        }
    }

    fn intents(self) -> Intents {
        let mut intents = Intents::GUILDS
            | Intents::GUILD_EMOJIS_AND_STICKERS
            | Intents::GUILD_MESSAGES
            | Intents::DIRECT_MESSAGES
            | Intents::GUILD_MESSAGE_REACTIONS
            | Intents::DIRECT_MESSAGE_REACTIONS;
        if self.content {
            intents |= Intents::MESSAGE_CONTENT;
        }
        if self.members {
            intents |= Intents::GUILD_MEMBERS;
        }
        if self.presence {
            intents |= Intents::GUILD_PRESENCES;
        }
        intents
    }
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
    mut features: Features,
) {
    let mut shard = Shard::new(ShardId::ONE, token.to_string(), features.intents());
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
                            let data = event_payload(name, packet.d, features.presence);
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
                if status == Some(4014) && (features.members || features.presence) {
                    features.members = false;
                    features.presence = false;
                    sequence = None;
                    diagnostics::emit(
                        &app,
                        &id,
                        "CONNECTION",
                        &json!({
                            "state":"reconnecting", "detail":"Discord denied member or presence access. Reconnecting with basic intents."
                        }),
                    );
                    shard = Shard::new(ShardId::ONE, token.to_string(), features.intents());
                    continue;
                }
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
            | "GUILD_ROLE_CREATE"
            | "GUILD_ROLE_UPDATE"
            | "GUILD_ROLE_DELETE"
            | "GUILD_MEMBER_ADD"
            | "GUILD_MEMBER_UPDATE"
            | "GUILD_MEMBER_REMOVE"
            | "GUILD_EMOJIS_UPDATE"
            | "PRESENCE_UPDATE"
            | "THREAD_CREATE"
            | "THREAD_UPDATE"
            | "THREAD_DELETE"
    )
}

fn event_payload(name: &str, data: Value, presence_enabled: bool) -> Value {
    match name {
        "READY" | "RESUMED" => Value::Null,
        "PRESENCE_UPDATE" => json!({
            "guild_id": data["guild_id"], "user": { "id": data["user"]["id"] },
            "status": data["status"]
        }),
        "GUILD_CREATE" => {
            let members = crate::permissions::list(&data["members"]);
            let raw_presences = crate::permissions::list(&data["presences"]);
            let presences: Vec<_> = if presence_enabled {
                raw_presences.iter().take(10000).filter_map(|presence| {
                    Some(json!({ "id": presence["user"]["id"].as_str()?, "status": presence["status"].as_str()? }))
                }).collect()
            } else {
                Vec::new()
            };
            let total = data["member_count"].as_u64();
            let complete = members.len() <= 250 && total == Some(members.len() as u64);
            json!({
                "guild_id": data["id"], "total": total,
                "members": members.iter().take(250).collect::<Vec<_>>(), "membershipComplete": complete,
                "canTrackPresence": presence_enabled, "presenceComplete": presence_enabled
                    && data["presences"].is_array() && complete,
                "presences": presences,
            })
        }
        _ => data,
    }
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

    #[test]
    fn member_and_presence_events_use_documented_intents_and_payloads() {
        let features = Features::from_application_flags((1 << 13) | (1 << 15), true);
        assert!(
            features
                .intents()
                .contains(Intents::GUILD_MEMBERS | Intents::GUILD_PRESENCES)
        );
        assert!(!features.intents().contains(Intents::MESSAGE_CONTENT));
        assert!(allowed_dispatch("GUILD_EMOJIS_UPDATE"));
        assert!(allowed_dispatch("GUILD_ROLE_UPDATE"));
        assert!(allowed_dispatch("GUILD_MEMBER_UPDATE"));
        let value = json!({"id":"1","member_count":2,"members":[{"user":{"id":"2"}}],
             "presences":[{"user":{"id":"2"},"status":"online","activities":[{"name":"Private activity"}]}]});
        let snapshot = event_payload("GUILD_CREATE", value.clone(), true);
        assert_eq!(snapshot["total"], 2);
        assert_eq!(snapshot["presenceComplete"], false);
        assert_eq!(snapshot["presences"], json!([{"id":"2","status":"online"}]));
        assert_eq!(
            event_payload("GUILD_CREATE", value, false)["presences"],
            json!([])
        );
    }
}
