use serde_json::{Value, json};
use tauri::AppHandle;

use crate::{error::Result, permissions::list, rest::Rest};

pub async fn available(app: &AppHandle, rest: &Rest, account: &str, guild: &str) -> Result<Value> {
    let source = rest
        .get(app, account, &format!("/guilds/{guild}/emojis"))
        .await?;
    let emojis = list(&source);
    let mut roles = vec![json!(guild)];
    if emojis
        .iter()
        .any(|emoji| emoji["available"] != false && !list(&emoji["roles"]).is_empty())
        && let Ok(member) = rest
            .get(app, account, &format!("/guilds/{guild}/members/{account}"))
            .await
    {
        roles.extend_from_slice(list(&member["roles"]));
    }
    Ok(json!(usable(emojis, &roles)))
}

fn usable(emojis: &[Value], roles: &[Value]) -> Vec<Value> {
    emojis
        .iter()
        .filter_map(|emoji| {
            let allowed = list(&emoji["roles"]);
            let id = emoji["id"].as_str()?;
            let name = emoji["name"].as_str()?;
            if emoji["available"] == false
                || !allowed.is_empty() && !allowed.iter().any(|role| roles.contains(role))
            {
                return None;
            }
            Some(json!({"id":id, "name":name, "animated":emoji["animated"] == true}))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn honors_availability_and_role_restrictions_and_strips_creator_data() {
        let data = json!([
            {"id":"1","name":"smile","roles":[],"user":{"id":"99"}},
            {"id":"2","name":"wave","roles":["7"],"animated":true},
            {"id":"3","name":"locked","roles":["8"]},
            {"id":"4","name":"boost","available":false,"roles":[]}
        ]);
        assert_eq!(
            usable(list(&data), &[json!("7")]),
            vec![
                json!({"id":"1","name":"smile","animated":false}),
                json!({"id":"2","name":"wave","animated":true})
            ]
        );
    }
}
