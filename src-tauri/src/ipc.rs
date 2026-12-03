use reqwest::{Method, Url};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::{AppHandle, State};

use crate::{
    credentials,
    database::Account,
    error::{AppError, Result},
    guilds, messages, permissions,
    rest::{Rest, Upload},
    sessions::Sessions,
};

pub fn snowflake(value: &str) -> Result<&str> {
    if !value.starts_with('0')
        && value.len() <= 20
        && !value.is_empty()
        && value.bytes().all(|byte| byte.is_ascii_digit())
        && value.parse::<u64>().is_ok()
    {
        Ok(value)
    } else {
        Err(AppError::input("Enter a valid Discord ID."))
    }
}

#[tauri::command]
pub async fn accounts(sessions: State<'_, Sessions>) -> Result<Vec<Account>> {
    sessions.db.list().await
}

#[tauri::command]
pub async fn add_account(app: AppHandle, sessions: State<'_, Sessions>) -> Result<Account> {
    let _guard = sessions.accounts_lock.lock().await;
    let token = tokio::task::spawn_blocking(|| {
        credentials::prompt(
            "Connect a Discord bot",
            "Paste your Discord bot token in the password field.",
        )
    })
    .await
    .map_err(|_| {
        AppError::new(
            "credential_dialog",
            "Could not open the native credential dialog.",
        )
    })??;
    let validated = credentials::bot_token(&token)?;
    let rest = Rest::new(validated)?;
    let user = rest.get(&app, "", "/users/@me").await?;
    if user["bot"] != true {
        return Err(AppError::input("BotCord supports Discord bot accounts."));
    }
    let id = user["id"]
        .as_str()
        .ok_or_else(|| AppError::input("Discord returned an invalid bot profile."))?
        .to_owned();
    snowflake(&id)?;
    let application = rest.get(&app, &id, "/applications/@me").await?;
    let flags = application["flags"].as_u64().unwrap_or_default();
    let existing = sessions
        .db
        .list()
        .await?
        .into_iter()
        .find(|item| item.id == id);
    let account = Account {
        id: id.clone(),
        username: user["username"]
            .as_str()
            .unwrap_or("Discord bot")
            .to_owned(),
        avatar: user["avatar"].as_str().map(str::to_owned),
        application_id: application["id"].as_str().unwrap_or(&id).to_owned(),
        flags,
        message_content: existing.is_some_and(|item| item.message_content)
            && flags & ((1 << 18) | (1 << 19)) != 0,
    };
    let copy = zeroize::Zeroizing::new(validated.to_owned());
    let credential_id = id.clone();
    tokio::task::spawn_blocking(move || credentials::save(&credential_id, &copy))
        .await
        .map_err(|_| AppError::new("credential_store", "Could not save the bot token."))??;
    if let Err(error) = sessions.db.save(account.clone()).await {
        let _ = credentials::delete(&id);
        return Err(error);
    }
    sessions.disconnect(&app, &id).await;
    Ok(account)
}

#[tauri::command]
pub async fn remove_account(
    app: AppHandle,
    sessions: State<'_, Sessions>,
    account_id: String,
) -> Result<()> {
    let _guard = sessions.accounts_lock.lock().await;
    sessions.account(&account_id).await?;
    sessions.disconnect(&app, &account_id).await;
    let id = account_id.clone();
    tokio::task::spawn_blocking(move || credentials::delete(&id))
        .await
        .map_err(|_| AppError::new("credential_store", "Could not remove the bot token."))??;
    sessions.db.delete(account_id).await
}

#[tauri::command]
pub async fn connect_account(
    app: AppHandle,
    sessions: State<'_, Sessions>,
    account_id: String,
) -> Result<()> {
    sessions.connect(app, &account_id).await
}

#[tauri::command]
pub async fn disconnect_account(
    app: AppHandle,
    sessions: State<'_, Sessions>,
    account_id: String,
) -> Result<()> {
    let _guard = sessions.accounts_lock.lock().await;
    sessions.account(&account_id).await?;
    sessions.disconnect(&app, &account_id).await;
    Ok(())
}

#[tauri::command]
pub async fn set_message_content(
    app: AppHandle,
    sessions: State<'_, Sessions>,
    account_id: String,
    enabled: bool,
) -> Result<Account> {
    let _guard = sessions.accounts_lock.lock().await;
    let mut account = sessions.account(&account_id).await?;
    if enabled {
        let session = sessions.session(&account_id).await?;
        let application = session
            .rest
            .get(&app, &account_id, "/applications/@me")
            .await?;
        account.flags = application["flags"].as_u64().unwrap_or_default();
        if account.flags & ((1 << 18) | (1 << 19)) == 0 {
            return Err(AppError::input(
                "Enable Message Content Intent for this bot in the Discord Developer Portal first.",
            ));
        }
    }
    account.message_content = enabled;
    sessions.db.save(account.clone()).await?;
    sessions.disconnect(&app, &account_id).await;
    Ok(account)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Args {
    guild_id: Option<String>,
    channel_id: Option<String>,
    message_id: Option<String>,
    user_id: Option<String>,
    before: Option<String>,
    after: Option<String>,
    query: Option<String>,
    emoji: Option<String>,
    remove: Option<bool>,
    mass_mentions_confirmed: Option<bool>,
    payload: Option<Value>,
    #[serde(default)]
    files: Vec<Upload>,
}

impl Args {
    fn guild(&self) -> Result<&str> {
        snowflake(self.guild_id.as_deref().unwrap_or_default())
    }
    fn channel(&self) -> Result<&str> {
        snowflake(self.channel_id.as_deref().unwrap_or_default())
    }
    fn message(&self) -> Result<&str> {
        snowflake(self.message_id.as_deref().unwrap_or_default())
    }
    fn user(&self) -> Result<&str> {
        snowflake(self.user_id.as_deref().unwrap_or_default())
    }
}

#[tauri::command]
pub async fn discord(
    app: AppHandle,
    sessions: State<'_, Sessions>,
    account_id: String,
    operation: String,
    args: Args,
) -> Result<Value> {
    snowflake(&account_id)?;
    let session = sessions.session(&account_id).await?;
    let rest = &session.rest;
    let id = account_id.as_str();
    match operation.as_str() {
        "guilds" => guilds::list(&app, rest, id).await,
        "guild" => guilds::workspace(&app, rest, id, args.guild()?).await,
        "guild_emojis" => crate::emojis::available(&app, rest, id, args.guild()?).await,
        "dms" => Ok(json!(sessions.db.dms(account_id).await?)),
        "dm" => {
            let recipient = args.user()?;
            let result = rest
                .request(
                    &app,
                    id,
                    Method::POST,
                    "/users/@me/channels",
                    Some(&json!({"recipient_id":recipient})),
                    &[],
                )
                .await?;
            sessions.db.save_dm(account_id, result.clone()).await?;
            Ok(result)
        }
        "messages" | "message" => {
            let mut path = format!("/channels/{}/messages?limit=50", args.channel()?);
            if operation == "message" {
                path.push_str(&format!("&around={}", args.message()?));
            } else if let Some(before) = &args.before {
                path.push_str(&format!("&before={}", snowflake(before)?));
            }
            rest.get(&app, id, &path).await
        }
        "message_exact" => {
            rest.get(
                &app,
                id,
                &format!("/channels/{}/messages/{}", args.channel()?, args.message()?),
            )
            .await
        }
        "send" | "edit" => {
            let editing = operation == "edit";
            let mut path = format!("/channels/{}/messages", args.channel()?);
            if editing {
                path.push_str(&format!("/{}", args.message()?));
            }
            let mut payload = messages::safe_payload(args.payload.unwrap_or_default(), editing)?;
            if !editing && args.mass_mentions_confirmed == Some(true) {
                payload["allowed_mentions"]["parse"] = json!(["everyone"]);
            }
            rest.request(
                &app,
                id,
                if editing { Method::PATCH } else { Method::POST },
                &path,
                Some(&payload),
                &args.files,
            )
            .await
        }
        "delete" => {
            rest.request(
                &app,
                id,
                Method::DELETE,
                &format!("/channels/{}/messages/{}", args.channel()?, args.message()?),
                None,
                &[],
            )
            .await
        }
        "react" => {
            let emoji = args
                .emoji
                .as_deref()
                .ok_or_else(|| AppError::input("Choose a reaction."))?;
            if emoji.is_empty() || emoji.len() > 100 {
                return Err(AppError::input("Invalid reaction."));
            }
            let emoji = encode(emoji);
            rest.request(
                &app,
                id,
                if args.remove == Some(true) {
                    Method::DELETE
                } else {
                    Method::PUT
                },
                &format!(
                    "/channels/{}/messages/{}/reactions/{emoji}/@me",
                    args.channel()?,
                    args.message()?
                ),
                None,
                &[],
            )
            .await
        }
        "pins" => {
            let result = rest
                .get(
                    &app,
                    id,
                    &format!("/channels/{}/messages/pins?limit=50", args.channel()?),
                )
                .await?;
            Ok(json!(
                permissions::list(&result["items"])
                    .iter()
                    .map(|item| &item["message"])
                    .collect::<Vec<_>>()
            ))
        }
        "pin" | "unpin" => {
            rest.request(
                &app,
                id,
                if operation == "pin" {
                    Method::PUT
                } else {
                    Method::DELETE
                },
                &format!(
                    "/channels/{}/messages/pins/{}",
                    args.channel()?,
                    args.message()?
                ),
                None,
                &[],
            )
            .await
        }
        "member" => {
            let guild = args.guild()?;
            let user = args.user()?;
            rest.get(&app, id, &format!("/guilds/{guild}/members/{user}"))
                .await
        }
        "members" => {
            let guild = args.guild()?;
            if let Some(query) = args.query.as_deref().filter(|query| !query.is_empty()) {
                let query = encode(&query.chars().take(100).collect::<String>());
                rest.get(
                    &app,
                    id,
                    &format!("/guilds/{guild}/members/search?limit=30&query={query}"),
                )
                .await
            } else {
                let mut path = format!("/guilds/{guild}/members?limit=50");
                if let Some(after) = &args.after {
                    path.push_str(&format!("&after={}", snowflake(after)?));
                }
                rest.get(&app, id, &path).await
            }
        }
        "archive" => guilds::archived_threads(&app, rest, id, args.channel()?).await,
        _ => Err(AppError::input("Unknown Discord operation.")),
    }
}

pub fn encode(value: &str) -> String {
    url::form_urlencoded::byte_serialize(value.as_bytes())
        .collect::<String>()
        .replace('+', "%20")
}

#[tauri::command]
pub async fn open_url(url: String) -> Result<()> {
    let url = Url::parse(&url).map_err(|_| AppError::input("Invalid link."))?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(AppError::input(
            "Open an HTTPS link without embedded credentials.",
        ));
    }
    tokio::task::spawn_blocking(move || open::that(url.as_str()))
        .await
        .map_err(|_| AppError::new("open_url", "Could not open the link."))?
        .map_err(|_| AppError::new("open_url", "Could not open the link."))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn snowflakes_keep_string_precision_and_disallow_path_segments() {
        let id = "18446744073709551615";
        assert_eq!(
            serde_json::to_string(snowflake(id).expect("snowflake")).expect("serialize"),
            format!("\"{id}\"")
        );
        assert!(snowflake("18446744073709551616").is_err());
        assert!(snowflake("1/../2").is_err());
    }
}
