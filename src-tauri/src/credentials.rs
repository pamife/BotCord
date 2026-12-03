use crate::error::{AppError, Result};
use zeroize::Zeroizing;

#[cfg(windows)]
fn entry(id: &str) -> Result<keyring::Entry> {
    keyring::Entry::new("BotCord.Discord", id).map_err(|_| credential_error())
}

fn credential_error() -> AppError {
    AppError::new(
        "credential_store",
        "Windows Credential Manager could not complete the operation.",
    )
}

#[cfg(windows)]
pub fn save(id: &str, token: &str) -> Result<()> {
    entry(id)?
        .set_password(token)
        .map_err(|_| credential_error())
}

#[cfg(windows)]
pub fn get(id: &str) -> Result<Zeroizing<String>> {
    entry(id)?
        .get_password()
        .map(Zeroizing::new)
        .map_err(|error| match error {
            keyring::Error::NoEntry => AppError::new(
                "missing_credential",
                "No token is saved for this bot. Add the account again.",
            ),
            _ => credential_error(),
        })
}

#[cfg(windows)]
pub fn delete(id: &str) -> Result<()> {
    match entry(id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(credential_error()),
    }
}

#[cfg(windows)]
pub fn prompt(dialog_title: &str, dialog_message: &str) -> Result<Zeroizing<String>> {
    use std::{
        iter::once,
        ptr::{null, null_mut},
    };
    use windows_sys::Win32::Security::Credentials::{
        CREDUI_FLAGS_ALWAYS_SHOW_UI, CREDUI_FLAGS_DO_NOT_PERSIST, CREDUI_FLAGS_GENERIC_CREDENTIALS,
        CREDUI_INFOW, CredUIPromptForCredentialsW,
    };

    let wide = |text: &str| text.encode_utf16().chain(once(0)).collect::<Vec<_>>();
    let title = wide(dialog_title);
    let explanation = wide(dialog_message);
    let target = wide("BotCord");
    let mut user = wide("BotCord");
    user.resize(128, 0);
    let mut password = Zeroizing::new(vec![0u16; 256]);
    let mut save = 0;
    let info = CREDUI_INFOW {
        cbSize: size_of::<CREDUI_INFOW>() as u32,
        hwndParent: null_mut(),
        pszMessageText: explanation.as_ptr(),
        pszCaptionText: title.as_ptr(),
        hbmBanner: null_mut(),
    };
    // Windows owns the dialog. Only its password buffer is read, and it is zeroed on drop.
    let result = unsafe {
        CredUIPromptForCredentialsW(
            &info,
            target.as_ptr(),
            null(),
            0,
            user.as_mut_ptr(),
            user.len() as u32,
            password.as_mut_ptr(),
            password.len() as u32,
            &mut save,
            CREDUI_FLAGS_GENERIC_CREDENTIALS
                | CREDUI_FLAGS_ALWAYS_SHOW_UI
                | CREDUI_FLAGS_DO_NOT_PERSIST,
        )
    };
    if result == 1223 {
        return Err(AppError::new(
            "cancelled",
            "Credential entry was cancelled.",
        ));
    }
    if result != 0 {
        return Err(credential_error());
    }
    let end = password
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(password.len());
    String::from_utf16(&password[..end])
        .map(Zeroizing::new)
        .map_err(|_| AppError::input("The credential is invalid."))
}

#[cfg(not(windows))]
pub fn prompt(_: &str, _: &str) -> Result<Zeroizing<String>> {
    Err(credential_error())
}
#[cfg(not(windows))]
pub fn save(_: &str, _: &str) -> Result<()> {
    Err(credential_error())
}
#[cfg(not(windows))]
pub fn get(_: &str) -> Result<Zeroizing<String>> {
    Err(credential_error())
}
#[cfg(not(windows))]
pub fn delete(_: &str) -> Result<()> {
    Err(credential_error())
}

pub fn bot_token(value: &str) -> Result<&str> {
    let token = value.trim().strip_prefix("Bot ").unwrap_or(value.trim());
    if !(30..=255).contains(&token.len())
        || token.split('.').count() != 3
        || !token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_'))
    {
        return Err(AppError::input(
            "Paste a Discord bot token from the Developer Portal.",
        ));
    }
    Ok(token)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_other_auth_schemes_and_header_injection() {
        assert!(bot_token("Bearer some-token").is_err());
        assert!(bot_token("Bot abcdefghijklmnopqrst.abcdef.test\r\nX-Test: true").is_err());
        assert!(bot_token("Bot abcdefghijklmnopqrst.abcdef.synthetic").is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn windows_credential_store_round_trip() {
        struct TestCredential(String);
        impl Drop for TestCredential {
            fn drop(&mut self) {
                let _ = delete(&self.0);
            }
        }
        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("system time")
            .as_nanos();
        let fixture = TestCredential(format!("test-{}-{timestamp}", std::process::id()));
        save(&fixture.0, "synthetic-botcord-credential").expect("save fixture");
        let stored = get(&fixture.0).expect("retrieve fixture");
        assert_eq!(stored.as_str(), "synthetic-botcord-credential");
        delete(&fixture.0).expect("remove fixture");
        assert_eq!(
            get(&fixture.0).expect_err("fixture removed").code,
            "missing_credential"
        );
    }
}
