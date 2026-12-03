use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::{AppHandle, State};

use crate::{
    error::{AppError, Result},
    guilds,
    ipc::snowflake,
    permissions as perms,
    sessions::Sessions,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminArgs {
    guild_id: String,
    action: String,
    target: Option<String>,
    role_id: Option<String>,
    channel_id: Option<String>,
    confirmed: Option<bool>,
    #[serde(default)]
    payload: Value,
}

fn require(bits: u64, required: u64) -> Result<()> {
    if perms::allowed(bits, required) {
        Ok(())
    } else {
        Err(AppError::new(
            "missing_permission",
            "The bot is missing the required Discord permission.",
        ))
    }
}

fn fields(payload: &Value, fields: &[&str]) -> Value {
    Value::Object(
        fields
            .iter()
            .filter_map(|&name| {
                payload
                    .get(name)
                    .map(|value| (name.to_owned(), value.clone()))
            })
            .collect(),
    )
}

fn hide_webhook_secret(value: &mut Value) {
    match value {
        Value::Object(object) => {
            object.remove("token");
            object.remove("url");
        }
        Value::Array(children) => children.iter_mut().for_each(hide_webhook_secret),
        _ => {}
    }
}

#[tauri::command]
pub async fn manage_guild(
    app: AppHandle,
    sessions: State<'_, Sessions>,
    account_id: String,
    args: AdminArgs,
) -> Result<Value> {
    let guild_id = snowflake(&args.guild_id)?;
    let bot = snowflake(&account_id)?;
    let session = sessions.session(bot).await?;
    let rest = &session.rest;
    let context = guilds::context(&app, rest, bot, guild_id).await?;
    let target = || snowflake(args.target.as_deref().unwrap_or_default());
    let channel = || snowflake(args.channel_id.as_deref().unwrap_or_default());
    let role = || snowflake(args.role_id.as_deref().unwrap_or_default());
    let guild = format!("/guilds/{guild_id}");
    let action = args.action.as_str();

    if matches!(
        action,
        "kick"
            | "ban"
            | "unban"
            | "role_delete"
            | "channel_delete"
            | "overwrite_delete"
            | "webhook_delete"
    ) && args.confirmed != Some(true)
    {
        return Err(AppError::input(
            "Confirm this destructive change before continuing.",
        ));
    }
    let member_permission = match action {
        "nickname" => perms::MANAGE_NICKNAMES,
        "timeout" => perms::MODERATE_MEMBERS,
        "kick" => perms::KICK_MEMBERS,
        "ban" => perms::BAN_MEMBERS,
        "member_role_add" | "member_role_remove" => perms::MANAGE_ROLES,
        _ => 0,
    };
    let rank = perms::highest(&context.roles, &context.member, guild_id);
    let own_server = context.guild["owner_id"] == bot;
    if member_permission != 0 {
        require(context.base, member_permission)?;
        let user = target()?;
        if user == bot || context.guild["owner_id"] == user {
            return Err(AppError::input(
                "Discord protects the active bot and the server owner from this action.",
            ));
        }
        let member = rest
            .get(&app, bot, &format!("{guild}/members/{user}"))
            .await?;
        if !own_server && perms::highest(&context.roles, &member, guild_id) >= rank {
            return Err(AppError::input(
                "The target member's highest role is at or above the bot's highest role.",
            ));
        }
        if action == "timeout"
            && perms::allowed(
                perms::base(&context.guild, &context.roles, &member, user),
                perms::ADMINISTRATOR,
            )
        {
            return Err(AppError::input(
                "Discord protects administrators from timeouts.",
            ));
        }
    }
    if matches!(
        action,
        "member_role_add" | "member_role_remove" | "role_update" | "role_delete"
    ) {
        require(context.base, perms::MANAGE_ROLES)?;
        let role = role()?;
        let entry = context
            .roles
            .iter()
            .find(|item| item["id"] == role)
            .ok_or_else(|| AppError::input("Role was not found in this server."))?;
        if role == guild_id
            || entry["managed"] == true
            || (!own_server && perms::role_rank(entry) >= rank)
        {
            return Err(AppError::input(
                "Choose a non-managed role below the bot's highest role.",
            ));
        }
    }
    if matches!(action, "role_create" | "role_update")
        && let Some(value) = args.payload.get("permissions")
    {
        let permissions = value
            .as_str()
            .and_then(|value| value.parse::<u64>().ok())
            .ok_or_else(|| AppError::input("Permissions must be an unsigned integer string."))?;
        if !perms::allowed(context.base, permissions) {
            return Err(AppError::input(
                "The bot can only grant permissions it holds.",
            ));
        }
    }
    let selected_channel = if matches!(
        action,
        "channel_update"
            | "channel_delete"
            | "overwrite_set"
            | "overwrite_delete"
            | "webhooks"
            | "webhook_create"
            | "webhook_update"
            | "webhook_delete"
    ) {
        let details = rest
            .get(&app, bot, &format!("/channels/{}", channel()?))
            .await?;
        if details["guild_id"] != guild_id {
            return Err(AppError::input("Select a channel in this server."));
        }
        let bits = perms::channel(context.base, &context.guild, &details, &context.member, bot);
        let required = if action.starts_with("webhook") {
            perms::MANAGE_WEBHOOKS
        } else if action.starts_with("overwrite") {
            perms::MANAGE_ROLES
        } else {
            perms::MANAGE_CHANNELS
        };
        require(bits, required | perms::VIEW_CHANNEL)?;
        Some(details)
    } else {
        None
    };
    let field = |names: &[&str]| Some(fields(&args.payload, names));
    let (method, path, body) = match action {
        "member" => (Method::GET, format!("{guild}/members/{}", target()?), None),
        "nickname" => (
            Method::PATCH,
            format!("{guild}/members/{}", target()?),
            field(&["nick"]),
        ),
        "timeout" => (
            Method::PATCH,
            format!("{guild}/members/{}", target()?),
            field(&["communication_disabled_until"]),
        ),
        "kick" => (
            Method::DELETE,
            format!("{guild}/members/{}", target()?),
            None,
        ),
        "ban" => (
            Method::PUT,
            format!("{guild}/bans/{}", target()?),
            Some(json!({"delete_message_seconds":0})),
        ),
        "unban" => {
            require(context.base, perms::BAN_MEMBERS)?;
            (Method::DELETE, format!("{guild}/bans/{}", target()?), None)
        }
        "bans" => {
            require(context.base, perms::BAN_MEMBERS)?;
            (Method::GET, format!("{guild}/bans?limit=50"), None)
        }
        "member_role_add" | "member_role_remove" => (
            if action == "member_role_add" {
                Method::PUT
            } else {
                Method::DELETE
            },
            format!("{guild}/members/{}/roles/{}", target()?, role()?),
            None,
        ),
        "role_create" | "role_update" => {
            require(context.base, perms::MANAGE_ROLES)?;
            let create = action == "role_create";
            let path = if create {
                format!("{guild}/roles")
            } else {
                format!("{guild}/roles/{}", role()?)
            };
            (
                if create { Method::POST } else { Method::PATCH },
                path,
                field(&["name", "permissions", "colors", "hoist", "mentionable"]),
            )
        }
        "role_delete" => (Method::DELETE, format!("{guild}/roles/{}", role()?), None),
        "channel_create" => {
            require(context.base, perms::MANAGE_CHANNELS)?;
            (
                Method::POST,
                format!("{guild}/channels"),
                field(&[
                    "name",
                    "type",
                    "topic",
                    "parent_id",
                    "nsfw",
                    "rate_limit_per_user",
                ]),
            )
        }
        "channel_update" => (
            Method::PATCH,
            format!("/channels/{}", channel()?),
            field(&["name", "topic", "parent_id", "nsfw", "rate_limit_per_user"]),
        ),
        "channel_delete" => (Method::DELETE, format!("/channels/{}", channel()?), None),
        "overwrite_set" => {
            let channel_bits = selected_channel
                .as_ref()
                .map(|value| {
                    perms::channel(context.base, &context.guild, value, &context.member, bot)
                })
                .unwrap_or_default();
            if !matches!(args.payload["type"].as_u64(), Some(0 | 1)) {
                return Err(AppError::input(
                    "Choose a role (0) or member (1) overwrite.",
                ));
            }
            for field in ["allow", "deny"] {
                let value = args.payload[field]
                    .as_str()
                    .and_then(|value| value.parse::<u64>().ok())
                    .ok_or_else(|| {
                        AppError::input("Overwrite values must be unsigned integer strings.")
                    })?;
                require(channel_bits, value)?;
            }
            (
                Method::PUT,
                format!("/channels/{}/permissions/{}", channel()?, target()?),
                field(&["type", "allow", "deny"]),
            )
        }
        "overwrite_delete" => (
            Method::DELETE,
            format!("/channels/{}/permissions/{}", channel()?, target()?),
            None,
        ),
        "audit" => {
            require(context.base, perms::VIEW_AUDIT_LOG)?;
            (Method::GET, format!("{guild}/audit-logs?limit=30"), None)
        }
        "guild_update" => {
            require(context.base, perms::MANAGE_GUILD)?;
            (
                Method::PATCH,
                guild,
                field(&[
                    "name",
                    "description",
                    "verification_level",
                    "default_message_notifications",
                    "explicit_content_filter",
                ]),
            )
        }
        "webhooks" => (
            Method::GET,
            format!("/channels/{}/webhooks", channel()?),
            None,
        ),
        "webhook_create" => (
            Method::POST,
            format!("/channels/{}/webhooks", channel()?),
            field(&["name"]),
        ),
        "webhook_update" | "webhook_delete" => {
            let target = target()?;
            let webhooks = rest
                .get(&app, bot, &format!("/channels/{}/webhooks", channel()?))
                .await?;
            if !perms::list(&webhooks)
                .iter()
                .any(|hook| hook["id"] == target)
            {
                return Err(AppError::input("Select a webhook from this channel."));
            }
            (
                if action == "webhook_update" {
                    Method::PATCH
                } else {
                    Method::DELETE
                },
                format!("/webhooks/{target}"),
                if action == "webhook_update" {
                    field(&["name"])
                } else {
                    None
                },
            )
        }
        _ => return Err(AppError::input("Unknown server administration action.")),
    };
    let mut result = rest
        .request(&app, bot, method, &path, body.as_ref(), &[])
        .await?;
    if action.starts_with("webhook") {
        hide_webhook_secret(&mut result);
    }
    Ok(result)
}
