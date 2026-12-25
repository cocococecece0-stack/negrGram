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
        let mut g = guard.lock().unwrap();
        if g.accepts(self) {
            let envelope = serde_json::json!({"session": self, "payload": payload});
            if g.check().is_err() {
                g.mailbox.keep(event, envelope);
            } else {
                app.emit(event, envelope)?;
            }
        }
        Ok(())
    }

    pub fn failure(&self, app: &AppHandle, message: impl ToString) -> tauri::Result<()> {
        self.send(app, "failure", message.to_string())
    }
}

// Do not emit private events into the renderer while PIN/Panic is active.
// An idle account can receive thousands of updates. Fall back to a fresh
// TDLib read when the bounded native queue is full instead of growing RAM.
#[derive(Default)]
pub struct Mailbox {
    queued: Vec<(String, serde_json::Value)>,
    bytes: usize,
    overflow: bool,
}
impl Mailbox {
    fn keep(&mut self, event: &str, value: serde_json::Value) {
        if self.overflow {
            return;
        }
        self.bytes = self.bytes.saturating_add(value.to_string().len());
        if self.bytes > 4 * 1024 * 1024 || self.queued.len() == 512 {
            self.overflow = true;
            self.queued.clear();
        } else {
            self.queued.push((event.to_owned(), value));
        }
    }
    pub fn flush(&mut self, app: &AppHandle, session: &Session) {
        let pending = std::mem::take(self);
        if pending.overflow {
            let _ = app.emit(
                "td",
                serde_json::json!({"session":session,"payload":{"@type":"refreshAfterLock"}}),
            );
        } else {
            for (event, value) in pending.queued {
                let _ = app.emit(&event, value);
            }
        }
    }
}

#[test]
fn locked_mailbox_is_bounded_and_releases_payloads_on_overflow() {
    let mut b = Mailbox::default();
    for _ in 0..513 {
        b.keep("td", serde_json::json!({"x":1}));
    }
    assert!(b.overflow);
    assert!(b.queued.is_empty());
    let mut big = Mailbox::default();
    big.keep("td", serde_json::json!("x".repeat(4 * 1024 * 1024)));
    assert!(big.overflow);
    assert!(big.queued.is_empty());
}
