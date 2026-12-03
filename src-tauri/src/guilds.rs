use serde_json::{Value, json};
use tauri::AppHandle;

use crate::{
    error::{AppError, Result},
    permissions,
    rest::Rest,
};

pub async fn archived_threads(
    app: &AppHandle,
    rest: &Rest,
    account: &str,
    channel_id: &str,
) -> Result<Value> {
    let path = format!("/channels/{channel_id}");
    let channel = rest.get(app, account, &path).await?;
    let mut found = archive_pages(
        app,
        rest,
        account,
        &format!("{path}/threads/archived/public"),
        false,
    )
    .await?;
    if channel["type"] == 0
        && let Some(guild) = channel["guild_id"].as_str()
    {
        let context = context(app, rest, account, guild).await?;
        let bits = permissions::channel(
            context.base,
            &context.guild,
            &channel,
            &context.member,
            account,
        );
        let (endpoint, joined) = if permissions::allowed(bits, 1 << 34) {
            (format!("{path}/threads/archived/private"), false)
        } else {
            (format!("{path}/users/@me/threads/archived/private"), true)
        };
        match archive_pages(app, rest, account, &endpoint, joined).await {
            Ok(private) => found.extend(private),
            Err(error) if matches!(error.status, Some(403 | 404)) => {}
            Err(error) => return Err(error),
        }
    }
    Ok(json!(found))
}

async fn archive_pages(
    app: &AppHandle,
    rest: &Rest,
    account: &str,
    path: &str,
    cursor_is_id: bool,
) -> Result<Vec<Value>> {
    let mut threads = Vec::new();
    let mut cursor = None::<String>;
    for _ in 0..4 {
        let query = cursor.as_deref().map_or_else(
            || format!("{path}?limit=50"),
            |value| format!("{path}?limit=50&before={}", crate::ipc::encode(value)),
        );
        let data = rest.get(app, account, &query).await?;
        let page = permissions::list(&data["threads"]);
        threads.extend_from_slice(page);
        if data["has_more"] != true {
            break;
        }
        let next = page.last().and_then(|thread| {
            if cursor_is_id {
                thread["id"].as_str()
            } else {
                thread["thread_metadata"]["archive_timestamp"].as_str()
            }
        });
        if next.is_none() || next == cursor.as_deref() {
            break;
        }
        cursor = next.map(str::to_owned);
    }
    Ok(threads)
}

pub async fn list(app: &AppHandle, rest: &Rest, account: &str) -> Result<Value> {
    let mut result = Vec::new();
    let mut after = None;
    for _ in 0..15 {
        let path = after.map_or_else(
            || "/users/@me/guilds?limit=200".to_owned(),
            |id| format!("/users/@me/guilds?limit=200&after={id}"),
        );
        let value = rest.get(app, account, &path).await?;
        let page = permissions::list(&value);
        result.extend_from_slice(page);
        if page.len() < 200 {
            break;
        }
        after = page
            .last()
            .and_then(|guild| guild["id"].as_str())
            .and_then(|id| id.parse::<u64>().ok());
        if after.is_none() {
            break;
        }
    }
    Ok(json!(result))
}

pub struct GuildContext {
    pub guild: Value,
    pub roles: Vec<Value>,
    pub member: Value,
    pub base: u64,
}

pub async fn context(
    app: &AppHandle,
    rest: &Rest,
    account: &str,
    guild: &str,
) -> Result<GuildContext> {
    let guild_path = format!("/guilds/{guild}?with_counts=true");
    let role_path = format!("/guilds/{guild}/roles");
    let member_path = format!("/guilds/{guild}/members/{account}");
    let (guild, roles, member) = tokio::try_join!(
        rest.get(app, account, &guild_path),
        rest.get(app, account, &role_path),
        rest.get(app, account, &member_path)
    )?;
    let roles = permissions::list(&roles).to_vec();
    let base = permissions::base(&guild, &roles, &member, account);
    Ok(GuildContext {
        guild,
        roles,
        member,
        base,
    })
}

pub async fn workspace(app: &AppHandle, rest: &Rest, account: &str, guild: &str) -> Result<Value> {
    let channels_path = format!("/guilds/{guild}/channels");
    let threads_path = format!("/guilds/{guild}/threads/active");
    let (context, mut channels, threads) = tokio::join!(
        context(app, rest, account, guild),
        rest.get(app, account, &channels_path),
        rest.get(app, account, &threads_path)
    );
    let context = context?;
    let Some(channels) = channels
        .as_mut()
        .map_err(|error| AppError {
            code: error.code,
            message: error.message.clone(),
            status: error.status,
        })?
        .as_array_mut()
    else {
        return Err(AppError::new(
            "discord_response",
            "Discord returned an unexpected channel list.",
        ));
    };
    channels.sort_by_key(|item| item["position"].as_i64().unwrap_or_default());
    channels.retain_mut(|channel| {
        let bits = permissions::channel(
            context.base,
            &context.guild,
            channel,
            &context.member,
            account,
        );
        channel["permissions"] = json!(bits.to_string());
        permissions::allowed(bits, permissions::VIEW_CHANNEL)
    });
    if let Ok(threads) = threads {
        let allowed: Vec<_> = permissions::list(&threads["threads"])
            .iter()
            .filter_map(|thread| {
                let parent = channels
                    .iter()
                    .find(|item| item["id"] == thread["parent_id"])?;
                let mut thread = thread.clone();
                thread["permissions"] = parent["permissions"].clone();
                Some(thread)
            })
            .collect();
        channels.extend(allowed);
    }
    Ok(
        json!({ "channels":channels, "guild":context.guild, "roles":context.roles, "self":context.member, "guildPermissions":context.base.to_string() }),
    )
}
