use std::{path::PathBuf, time::Duration};

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, Result};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub username: String,
    pub avatar: Option<String>,
    pub application_id: String,
    pub flags: u64,
    pub message_content: bool,
}

#[derive(Clone)]
pub struct Database(PathBuf);

fn database_error() -> AppError {
    AppError::new("database", "BotCord could not access its local database.")
}

impl Database {
    pub fn new(path: PathBuf) -> Result<Self> {
        let db = Self(path);
        db.connect()?
            .execute_batch(
                "PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, profile TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS dms (
              account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
              id TEXT NOT NULL, channel TEXT NOT NULL, updated INTEGER NOT NULL,
              PRIMARY KEY(account, id)
            );",
            )
            .map_err(|_| database_error())?;
        Ok(db)
    }

    fn connect(&self) -> Result<Connection> {
        let db = Connection::open(&self.0).map_err(|_| database_error())?;
        db.busy_timeout(Duration::from_secs(3))
            .map_err(|_| database_error())?;
        db.pragma_update(None, "foreign_keys", true)
            .map_err(|_| database_error())?;
        Ok(db)
    }

    async fn run<T: Send + 'static>(
        &self,
        work: impl FnOnce(Connection) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let db = self.clone();
        tokio::task::spawn_blocking(move || work(db.connect()?))
            .await
            .map_err(|_| database_error())?
    }

    pub async fn list(&self) -> Result<Vec<Account>> {
        self.run(|db| {
            let mut query = db
                .prepare("SELECT profile FROM accounts ORDER BY rowid")
                .map_err(|_| database_error())?;
            query
                .query_map([], |row| row.get::<_, String>(0))
                .map_err(|_| database_error())?
                .map(|row| {
                    serde_json::from_str(&row.map_err(|_| database_error())?)
                        .map_err(|_| database_error())
                })
                .collect()
        })
        .await
    }

    pub async fn save(&self, account: Account) -> Result<()> {
        self.run(move |db| {
            let json = serde_json::to_string(&account).map_err(|_| database_error())?;
            db.execute("INSERT INTO accounts VALUES (?1, ?2) ON CONFLICT(id) DO UPDATE SET profile = excluded.profile", params![account.id, json])
                .map_err(|_| database_error())?;
            Ok(())
        }).await
    }

    pub async fn delete(&self, id: String) -> Result<()> {
        self.run(move |db| {
            db.execute("DELETE FROM accounts WHERE id = ?1", [id])
                .map_err(|_| database_error())?;
            Ok(())
        })
        .await
    }

    pub async fn dms(&self, id: String) -> Result<Vec<Value>> {
        self.run(move |db| {
            let mut query = db
                .prepare("SELECT channel FROM dms WHERE account = ?1 ORDER BY updated DESC")
                .map_err(|_| database_error())?;
            query
                .query_map([id], |row| row.get::<_, String>(0))
                .map_err(|_| database_error())?
                .map(|row| {
                    serde_json::from_str(&row.map_err(|_| database_error())?)
                        .map_err(|_| database_error())
                })
                .collect()
        })
        .await
    }

    pub async fn save_dm(&self, account: String, channel: Value) -> Result<()> {
        self.run(move |mut db| {
            let id = channel["id"].as_str().ok_or_else(database_error)?;
            let json = serde_json::to_string(&channel).map_err(|_| database_error())?;
            let transaction = db.transaction().map_err(|_| database_error())?;
            transaction.execute("INSERT INTO dms VALUES (?1, ?2, ?3, unixepoch()) ON CONFLICT(account,id) DO UPDATE SET channel=excluded.channel, updated=excluded.updated", params![account, id, json]).map_err(|_| database_error())?;
            transaction.execute("DELETE FROM dms WHERE account=?1 AND id NOT IN (SELECT id FROM dms WHERE account=?1 ORDER BY updated DESC LIMIT 200)", [&account]).map_err(|_| database_error())?;
            transaction.commit().map_err(|_| database_error())
        }).await
    }
}
