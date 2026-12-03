use std::{collections::HashMap, sync::Arc};

use serde_json::json;
use tauri::AppHandle;
use tokio::{sync::Mutex, task::JoinHandle};
use zeroize::Zeroizing;

use crate::{
    credentials,
    database::{Account, Database},
    diagnostics,
    error::{AppError, Result},
    gateway,
    rest::Rest,
};

pub struct Session {
    pub rest: Rest,
    gateway: Mutex<Option<JoinHandle<()>>>,
}

pub struct Sessions {
    pub db: Database,
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    pub accounts_lock: Mutex<()>,
}

impl Sessions {
    pub fn new(db: Database) -> Self {
        Self {
            db,
            sessions: Mutex::default(),
            accounts_lock: Mutex::default(),
        }
    }

    pub async fn account(&self, id: &str) -> Result<Account> {
        self.db
            .list()
            .await?
            .into_iter()
            .find(|account| account.id == id)
            .ok_or_else(|| AppError::input("Select a saved bot account."))
    }

    pub async fn token(id: String) -> Result<Zeroizing<String>> {
        tokio::task::spawn_blocking(move || credentials::get(&id))
            .await
            .map_err(|_| AppError::new("credential_store", "Could not read the saved token."))?
    }

    pub async fn session(&self, id: &str) -> Result<Arc<Session>> {
        let mut sessions = self.sessions.lock().await;
        if let Some(session) = sessions.get(id) {
            return Ok(session.clone());
        }
        self.account(id).await?;
        let token = Self::token(id.to_owned()).await?;
        let session = Arc::new(Session {
            rest: Rest::new(&token)?,
            gateway: Mutex::default(),
        });
        sessions.insert(id.to_owned(), session.clone());
        Ok(session)
    }

    pub async fn connect(&self, app: AppHandle, id: &str) -> Result<()> {
        let _guard = self.accounts_lock.lock().await;
        let account = self.account(id).await?;
        let session = self.session(id).await?;
        let mut handle = session.gateway.lock().await;
        if handle.as_ref().is_some_and(|task| !task.is_finished()) {
            return Ok(());
        }
        let info = session.rest.get(&app, id, "/gateway/bot").await?;
        if info["session_start_limit"]["remaining"].as_u64() == Some(0) {
            return Err(AppError::new(
                "gateway_limit",
                "This bot has exhausted Discord's session starts. Try again after the reset.",
            ));
        }
        let token = Self::token(id.to_owned()).await?;
        let flags = session.rest.get(&app, id, "/applications/@me").await?["flags"]
            .as_u64()
            .unwrap_or(account.flags);
        *handle = Some(tokio::spawn(gateway::run(
            app,
            self.db.clone(),
            id.to_owned(),
            token,
            gateway::Features::from_application_flags(flags, account.message_content),
        )));
        Ok(())
    }

    pub async fn disconnect(&self, app: &AppHandle, id: &str) {
        if let Some(session) = self.sessions.lock().await.remove(id)
            && let Some(task) = session.gateway.lock().await.take()
        {
            task.abort();
            let _ = task.await;
        }
        diagnostics::emit(app, id, "CONNECTION", &json!({"state":"offline"}));
    }
}
