use crate::error::{AppError, Result};
use serde_json::{Value, json};

pub fn safe_payload(input: Value, editing: bool) -> Result<Value> {
    let object = input
        .as_object()
        .ok_or_else(|| AppError::input("Provide a message object."))?;
    let mut payload = json!({"allowed_mentions":{"parse":[],"replied_user":false}});
    for field in [
        "content",
        "embeds",
        "components",
        "flags",
        "message_reference",
    ] {
        if let Some(value) = object.get(field) {
            payload[field] = value.clone();
        }
    }
    if let Some(content) = object.get("content") {
        let text = content
            .as_str()
            .ok_or_else(|| AppError::input("Message content must be text."))?;
        if text.chars().count() > 2000 {
            return Err(AppError::input(
                "Discord limits messages to 2,000 characters.",
            ));
        }
    }
    if let Some(reference) = object.get("message_reference") {
        let id = reference["message_id"]
            .as_str()
            .ok_or_else(|| AppError::input("Invalid message reference."))?;
        crate::ipc::snowflake(id)?;
        payload["message_reference"] = json!({"message_id":id,"fail_if_not_exists":true});
    }
    if editing && object.contains_key("message_reference") {
        return Err(AppError::input("A message reply target cannot be changed."));
    }
    if let Some(flags) = object.get("flags")
        && !matches!(
            flags.as_u64(),
            Some(0 | 4 | 4096 | 4100 | 32768 | 32772 | 36864 | 36868)
        )
    {
        return Err(AppError::input(
            "This message uses unsupported message flags.",
        ));
    }
    crate::components::validate(&payload)?;
    Ok(payload)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn caller_cannot_override_allowed_mentions() {
        let payload = safe_payload(json!({"content":"@everyone","allowed_mentions":{"parse":["everyone"]},"nonce":"invalid"}), false).expect("valid message");
        assert_eq!(payload["allowed_mentions"]["parse"], json!([]));
        assert!(payload.get("nonce").is_none());
    }
}
