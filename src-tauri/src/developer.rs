use reqwest::Method;
use serde::Deserialize;
use serde_json::Value;
use tauri::{AppHandle, State};

use crate::{
    error::{AppError, Result},
    ipc::snowflake,
    sessions::Sessions,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    action: String,
    guild_id: Option<String>,
    channel_id: Option<String>,
    id: Option<String>,
    #[serde(default)]
    payload: Value,
    confirmed: Option<bool>,
}

#[tauri::command]
pub async fn developer_request(
    app: AppHandle,
    sessions: State<'_, Sessions>,
    account_id: String,
    request: Request,
) -> Result<Value> {
    let account = sessions.account(&account_id).await?;
    let session = sessions.session(&account_id).await?;
    let guild_id = || snowflake(request.guild_id.as_deref().unwrap_or_default());
    let channel_id = || snowflake(request.channel_id.as_deref().unwrap_or_default());
    let resource_id = || snowflake(request.id.as_deref().unwrap_or_default());
    let app_id = snowflake(&account.application_id)?;
    let command_scope = || match request.guild_id.as_deref() {
        Some(id) if !id.is_empty() => Ok(format!(
            "/applications/{app_id}/guilds/{}/commands",
            guild_id()?
        )),
        _ => Ok(format!("/applications/{app_id}/commands")),
    };
    let (method, endpoint, payload) = match request.action.as_str() {
        "bot" => (Method::GET, "/users/@me".to_owned(), None),
        "gateway" => (Method::GET, "/gateway/bot".to_owned(), None),
        "guild" => (Method::GET, format!("/guilds/{}", guild_id()?), None),
        "channel" => (Method::GET, format!("/channels/{}", channel_id()?), None),
        "message" => (
            Method::GET,
            format!("/channels/{}/messages/{}", channel_id()?, resource_id()?),
            None,
        ),
        "command_list" => (
            Method::GET,
            format!("{}?with_localizations=true", command_scope()?),
            None,
        ),
        "command_create" => (
            Method::POST,
            command_scope()?,
            Some(command_payload(request.payload, true)?),
        ),
        "command_edit" => (
            Method::PATCH,
            format!("{}/{}", command_scope()?, resource_id()?),
            Some(command_payload(request.payload, false)?),
        ),
        "command_delete" => {
            if request.confirmed != Some(true) {
                return Err(AppError::input("Confirm command deletion first."));
            }
            (
                Method::DELETE,
                format!("{}/{}", command_scope()?, resource_id()?),
                None,
            )
        }
        _ => return Err(AppError::input("Choose a supported Discord API operation.")),
    };
    session
        .rest
        .request(&app, &account_id, method, &endpoint, payload.as_ref(), &[])
        .await
}

fn command_payload(payload: Value, creating: bool) -> Result<Value> {
    let object = payload
        .as_object()
        .ok_or_else(|| AppError::input("Enter a single application-command object."))?;
    let kind = payload["type"].as_u64().unwrap_or(1);
    if !matches!(kind, 1..=4) {
        return Err(AppError::input("Unknown application command type."));
    }
    if creating || object.contains_key("name") {
        let name = payload["name"]
            .as_str()
            .ok_or_else(|| AppError::input("Enter a command name."))?;
        let valid = (1..=32).contains(&name.chars().count())
            && (kind != 1
                || name
                    .chars()
                    .all(|c| c.is_alphanumeric() && !c.is_uppercase() || c == '_' || c == '-'));
        if !valid {
            return Err(AppError::input(
                "The command name is invalid for this command type.",
            ));
        }
    }
    if kind == 1
        && (creating || object.contains_key("description"))
        && !payload["description"]
            .as_str()
            .is_some_and(|text| (1..=100).contains(&text.chars().count()))
    {
        return Err(AppError::input(
            "Chat-input commands need a description of 1–100 characters.",
        ));
    }
    if let Some(options) = object.get("options") {
        validate_options(options, 0)?;
    }
    let allowed = [
        "name",
        "name_localizations",
        "description",
        "description_localizations",
        "options",
        "default_member_permissions",
        "nsfw",
        "integration_types",
        "contexts",
        "type",
        "handler",
    ];
    Ok(Value::Object(
        object
            .iter()
            .filter(|(key, _)| {
                allowed.contains(&key.as_str()) && (creating || key.as_str() != "type")
            })
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect(),
    ))
}

fn validate_options(value: &Value, depth: usize) -> Result<()> {
    let options = value
        .as_array()
        .filter(|items| items.len() <= 25 && depth <= 2)
        .ok_or_else(|| {
            AppError::input("Use at most 25 options at each of the supported nesting levels.")
        })?;
    let mut names = std::collections::HashSet::new();
    let mut optional_seen = false;
    for option in options {
        let name = option["name"]
            .as_str()
            .filter(|text| {
                (1..=32).contains(&text.chars().count())
                    && text
                        .chars()
                        .all(|c| c.is_alphanumeric() && !c.is_uppercase() || c == '_' || c == '-')
            })
            .ok_or_else(|| AppError::input("Every option needs a valid lowercase name."))?;
        if !names.insert(name)
            || !matches!(option["type"].as_u64(), Some(1..=11))
            || !option["description"]
                .as_str()
                .is_some_and(|text| (1..=100).contains(&text.chars().count()))
        {
            return Err(AppError::input(
                "Option names must be unique, with a supported type and description.",
            ));
        }
        if option["required"] == true {
            if optional_seen {
                return Err(AppError::input(
                    "Place required options before optional options.",
                ));
            }
        } else {
            optional_seen = true;
        }
        if let Some(nested) = option.get("options") {
            validate_options(nested, depth + 1)?;
        }
        if let Some(choices) = option.get("choices")
            && (!choices.as_array().is_some_and(|items| items.len() <= 25)
                || option["autocomplete"] == true)
        {
            return Err(AppError::input(
                "Use up to 25 choices per option, without combining choices and autocomplete.",
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn verifies_command_schema_and_strips_server_owned_fields() {
        let command = command_payload(
            json!({"name":"status","description":"Show status", "id":"123"}),
            true,
        )
        .expect("valid command");
        assert!(command.get("id").is_none());
        assert!(
            command_payload(json!({"name":"INVALID","description":"Show status"}), true).is_err()
        );
    }
}
