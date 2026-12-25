// Each process owns exactly one TDLib client and immutable account directory.
// Include a fresh boot identity even for 1 -> 2 -> 1: a slot is not a session.
use crate::security::Guard;
use argon2::password_hash::rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct Session {
    pub slot: u8,
    pub generation: String,
}

impl Session {
    pub fn new(slot: u8) -> Result<Self, String> {
        let mut bytes = [0; 16];
        OsRng
            .try_fill_bytes(&mut bytes)
            .map_err(|e| e.to_string())?;
        Ok(Self {
            slot,
            generation: format!("{:032x}", u128::from_le_bytes(bytes)),
        })
    }

    pub fn is_current(&self, app: &AppHandle) -> bool {
        app.state::<Guard>().lock().unwrap().accepts(self)
    }

    pub fn send<T: Serialize>(
        &self,
        app: &AppHandle,
        event: &str,
        payload: T,
    ) -> tauri::Result<()> {
        // Serialize publication with Gate::switch; JS independently checks the
        // envelope because a previously dispatched event may still be queued.
        let guard = app.state::<Guard>();
        let g = guard.lock().unwrap();
        if g.accepts(self) {
            app.emit(
                event,
                serde_json::json!({"session": self, "payload": payload}),
            )?;
        }
        Ok(())
    }

    pub fn failure(&self, app: &AppHandle, message: impl ToString) -> tauri::Result<()> {
        self.send(app, "failure", message.to_string())
    }
}
