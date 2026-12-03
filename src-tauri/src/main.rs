#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod admin;
mod credentials;
mod database;
mod diagnostics;
mod error;
mod gateway;
mod guilds;
mod ipc;
mod messages;
mod permissions;
mod rest;
mod sessions;

use tauri::Manager;

fn main() {
    let _ = rustls::crypto::ring::default_provider().install_default();
    tauri::Builder::default()
        .setup(|app| {
            let path = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&path)?;
            let database = database::Database::new(path.join("botcord.sqlite"))
                .map_err(|error| std::io::Error::other(error.message))?;
            app.manage(sessions::Sessions::new(database));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            admin::manage_guild,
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
