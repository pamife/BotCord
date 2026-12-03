#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod admin;
mod components;
mod credentials;
mod database;
mod developer;
mod diagnostics;
mod emojis;
mod error;
mod gateway;
mod guilds;
mod ipc;
mod messages;
mod permissions;
mod rest;
mod sessions;
mod updates;
mod webhook;

use tauri::Manager;

fn main() {
    let _ = rustls::crypto::ring::default_provider().install_default();
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let path = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&path)?;
            let database = database::Database::new(path.join("botcord.sqlite"))
                .map_err(|error| std::io::Error::other(error.message))?;
            app.manage(sessions::Sessions::new(database));
            app.manage(webhook::WebhookLimit::default());
            app.manage(updates::UpdateGate::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            admin::manage_guild,
            developer::developer_request,
            webhook::send_webhook,
            updates::check_update,
            updates::install_update,
            ipc::accounts,
            ipc::add_account,
            ipc::remove_account,
            ipc::connect_account,
            ipc::disconnect_account,
            ipc::set_message_content,
            ipc::discord,
            ipc::open_url
        ])
        .run(tauri::generate_context!())
        .expect("BotCord failed to initialize");
}
