use serde_json::Value;

pub const ADMINISTRATOR: u64 = 1 << 3;
pub const VIEW_CHANNEL: u64 = 1 << 10;
pub const MANAGE_CHANNELS: u64 = 1 << 4;
pub const MANAGE_GUILD: u64 = 1 << 5;
pub const MANAGE_ROLES: u64 = 1 << 28;
pub const MANAGE_WEBHOOKS: u64 = 1 << 29;
pub const VIEW_AUDIT_LOG: u64 = 1 << 7;
pub const KICK_MEMBERS: u64 = 1 << 1;
pub const BAN_MEMBERS: u64 = 1 << 2;
pub const MANAGE_NICKNAMES: u64 = 1 << 27;
pub const MODERATE_MEMBERS: u64 = 1 << 40;

pub fn bits(value: &Value) -> u64 {
    value
        .as_str()
        .and_then(|value| value.parse().ok())
        .unwrap_or_default()
}

pub fn list(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

pub fn allowed(bits: u64, required: u64) -> bool {
    bits & ADMINISTRATOR != 0 || bits & required == required
}

pub fn roles_of(member: &Value) -> &[Value] {
    list(&member["roles"])
}

pub fn base(guild: &Value, roles: &[Value], member: &Value, bot_id: &str) -> u64 {
    if guild["owner_id"] == bot_id {
        return u64::MAX;
    }
    roles
        .iter()
        .filter(|role| role["id"] == guild["id"] || roles_of(member).contains(&role["id"]))
        .fold(0, |base, role| base | bits(&role["permissions"]))
}

pub fn channel(base: u64, guild: &Value, channel: &Value, member: &Value, bot_id: &str) -> u64 {
    if allowed(base, ADMINISTRATOR) {
        return base;
    }
    let overwrites = list(&channel["permission_overwrites"]);
    let apply =
        |base, overwrite: &Value| (base & !bits(&overwrite["deny"])) | bits(&overwrite["allow"]);
    let mut value = overwrites
        .iter()
        .find(|item| item["type"] == 0 && item["id"] == guild["id"])
        .map_or(base, |item| apply(base, item));
    let (allow, deny) = overwrites
        .iter()
        .filter(|item| item["type"] == 0 && roles_of(member).contains(&item["id"]))
        .fold((0, 0), |(allow, deny), item| {
            (allow | bits(&item["allow"]), deny | bits(&item["deny"]))
        });
    value = (value & !deny) | allow;
    if let Some(item) = overwrites
        .iter()
        .find(|item| item["type"] == 1 && item["id"] == bot_id)
    {
        value = apply(value, item);
    }
    value
}

pub fn role_rank(role: &Value) -> (i64, std::cmp::Reverse<u64>) {
    (
        role["position"].as_i64().unwrap_or_default(),
        std::cmp::Reverse(
            role["id"]
                .as_str()
                .and_then(|v| v.parse().ok())
                .unwrap_or(u64::MAX),
        ),
    )
}

pub fn highest(roles: &[Value], member: &Value, guild_id: &str) -> (i64, std::cmp::Reverse<u64>) {
    roles
        .iter()
        .filter(|role| role["id"] == guild_id || roles_of(member).contains(&role["id"]))
        .map(role_rank)
        .max()
        .unwrap_or((0, std::cmp::Reverse(u64::MAX)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn overwrites_apply_everyone_roles_and_user_in_order() {
        let guild = json!({"id":"100", "owner_id":"1"});
        let member = json!({"roles":["200", "300"]});
        let roles = vec![
            json!({"id":"100","permissions":"1024"}),
            json!({"id":"200","permissions":"2048"}),
        ];
        let base = base(&guild, &roles, &member, "500");
        let text = json!({"permission_overwrites":[
            {"type":0,"id":"100","allow":"0","deny":"1024"},
            {"type":0,"id":"200","allow":"1024","deny":"0"},
            {"type":0,"id":"300","allow":"0","deny":"1024"},
            {"type":1,"id":"500","allow":"0","deny":"2048"}
        ]});
        assert_eq!(channel(base, &guild, &text, &member, "500"), VIEW_CHANNEL);
        assert!(allowed(
            channel(ADMINISTRATOR, &guild, &text, &member, "500"),
            VIEW_CHANNEL
        ));
    }
}
