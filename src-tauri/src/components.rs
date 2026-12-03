use serde_json::Value;

use crate::error::{AppError, Result};

const ROOT: &[u64] = &[1, 9, 10, 12, 13, 14, 17];
const CONTAINER: &[u64] = &[1, 9, 10, 12, 13, 14];
const ROW: &[u64] = &[2, 3, 5, 6, 7, 8];

pub fn validate(payload: &Value) -> Result<()> {
    let v2 = payload["flags"].as_u64().unwrap_or_default() & 32768 != 0;
    if !v2 {
        return Ok(());
    }
    if payload["content"]
        .as_str()
        .is_some_and(|text| !text.is_empty())
        || payload["embeds"]
            .as_array()
            .is_some_and(|items| !items.is_empty())
    {
        return Err(AppError::input(
            "Components V2 messages cannot include legacy content or embeds.",
        ));
    }
    let items = children(&payload["components"], 40)?;
    let mut count = 0;
    for component in items {
        visit(component, ROOT, &mut count)?;
    }
    Ok(())
}

fn children(value: &Value, max: usize) -> Result<&[Value]> {
    value
        .as_array()
        .filter(|items| !items.is_empty() && items.len() <= max)
        .map(Vec::as_slice)
        .ok_or_else(|| AppError::input(format!("This component group requires 1–{max} entries.")))
}

fn visit(value: &Value, allowed: &[u64], count: &mut usize) -> Result<()> {
    *count += 1;
    if *count > 40 {
        return Err(AppError::input(
            "Discord allows at most 40 components per message.",
        ));
    }
    let kind = value["type"]
        .as_u64()
        .filter(|kind| allowed.contains(kind))
        .ok_or_else(|| AppError::input("A component is in an unsupported position."))?;
    let children_to_visit = match kind {
        1 => {
            let items = children(&value["components"], 5)?;
            if items.len() > 1 && items.iter().any(|item| item["type"] != 2) {
                return Err(AppError::input(
                    "An Action Row holds up to five buttons or one select menu.",
                ));
            }
            Some((items, ROW))
        }
        9 => {
            visit(&value["accessory"], &[2, 11], count)?;
            Some((children(&value["components"], 3)?, &[10][..]))
        }
        17 => Some((children(&value["components"], 10)?, CONTAINER)),
        10 => {
            if !value["content"]
                .as_str()
                .is_some_and(|text| !text.trim().is_empty() && text.chars().count() <= 4000)
            {
                return Err(AppError::input("Text Displays need 1–4,000 characters."));
            }
            None
        }
        12 => {
            children(&value["items"], 10)?;
            None
        }
        3 => {
            children(&value["options"], 25)?;
            None
        }
        13 => {
            if !value["file"]["url"]
                .as_str()
                .is_some_and(|url| url.starts_with("attachment://"))
            {
                return Err(AppError::input(
                    "A File component requires an attachment URL.",
                ));
            }
            None
        }
        _ => None,
    };
    if let Some((items, allowed)) = children_to_visit {
        for component in items {
            visit(component, allowed, count)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn rejects_legacy_content_and_invalid_component_positions() {
        let root = json!({"flags":32768,"components":[{"type":17,"components":[{"type":10,"content":"Release ready"}]}]});
        assert!(validate(&root).is_ok());
        assert!(
            validate(&json!({"flags":32768,"content":"legacy","components":root["components"]}))
                .is_err()
        );
        assert!(
            validate(&json!({"flags":32768,"components":[{"type":17,"components":[{"type":2}]}]}))
                .is_err()
        );
    }
}
