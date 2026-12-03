use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use tokio::sync::Mutex;

use crate::error::{AppError, Result};

#[derive(Default)]
pub struct UpdateGate(Mutex<()>);

#[derive(Serialize)]
pub struct UpdateStatus {
    enabled: bool,
    version: Option<String>,
    notes: Option<String>,
}

fn configured(app: &AppHandle) -> bool {
    cfg!(windows)
        && app
            .config()
            .plugins
            .0
            .get("updater")
            .and_then(|config| config["pubkey"].as_str())
            .is_some_and(|key| !key.is_empty())
        && !std::env::current_exe()
            .ok()
            .and_then(|path| {
                path.parent()
                    .map(|directory| directory.join("BotCord.portable"))
            })
            .is_some_and(|marker| marker.is_file())
}

async fn available(app: &AppHandle) -> Result<Option<Update>> {
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| AppError::new("updater", "The updater configuration is unavailable."))?;
    match updater.check().await {
        Ok(update) => Ok(update),
        Err(Error::ReleaseNotFound) => Ok(None),
        Err(_) => Err(AppError::new(
            "updater",
            "BotCord could not check the public release feed.",
        )),
    }
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<UpdateStatus> {
    let enabled = configured(&app);
    let update = if enabled {
        available(&app).await?
    } else {
        None
    };
    Ok(UpdateStatus {
        enabled,
        version: update.as_ref().map(|value| value.version.clone()),
        notes: update.and_then(|value| value.body),
    })
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    gate: State<'_, UpdateGate>,
    version: String,
) -> Result<()> {
    let _guard = gate
        .0
        .try_lock()
        .map_err(|_| AppError::new("updater", "An update is already in progress."))?;
    if !configured(&app) {
        return Err(AppError::new(
            "updater",
            "Automatic installation is unavailable for this build.",
        ));
    }
    let update = available(&app)
        .await?
        .filter(|update| update.version == version)
        .ok_or_else(|| {
            AppError::new(
                "updater",
                "The offered version has changed. Check for updates again.",
            )
        })?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|_| {
            AppError::new(
                "updater",
                "The download could not be verified or installed.",
            )
        })?;
    Ok(())
}
