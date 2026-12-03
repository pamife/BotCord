use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
}

impl AppError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            status: None,
        }
    }

    pub fn input(message: impl Into<String>) -> Self {
        Self::new("invalid_input", message)
    }

    pub fn discord(status: u16) -> Self {
        let message = match status {
            400 => "Discord rejected the request. Check the input and message or component limits.",
            401 => "Discord rejected the bot token. Add the account again with its current token.",
            403 => {
                "Discord denied access. Check the bot's permissions, role hierarchy, or the user's DM settings."
            }
            404 => "Discord could not find this resource, or the bot no longer has access.",
            429 => "Discord is rate limiting this request. Try again after the rate limit resets.",
            500..=599 => "Discord is temporarily unavailable.",
            _ => "Discord did not accept the request.",
        };
        Self {
            code: "discord_response",
            message: message.into(),
            status: Some(status),
        }
    }
}

pub type Result<T> = std::result::Result<T, AppError>;
