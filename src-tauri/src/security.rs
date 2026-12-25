use crate::session::Session;
use argon2::{
    password_hash::{rand_core::OsRng, SaltString},
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager};
pub type R<T> = Result<T, String>;
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn cooldown(base: &Path) -> R<(u32, Instant)> {
    match std::fs::read(base.join("pin-attempts.json")) {
        Ok(bytes) => {
            let (n, until): (u32, u64) =
                serde_json::from_slice(&bytes).map_err(|_| "Некорректный счётчик попыток PIN")?;
            Ok((
                n,
                Instant::now() + Duration::from_secs(until.saturating_sub(now()).min(64)),
            ))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok((0, Instant::now())),
        Err(e) => Err(e.to_string()),
    }
}
pub fn profile(base: &Path, n: u8) -> R<PathBuf> {
    match n {
        1 => Ok(base.to_owned()),
        2 | 3 => Ok(base.join(format!("account-{n}"))),
        _ => Err("Недопустимый аккаунт".into()),
    }
}
pub fn attachment(base: &Path, path: &Path) -> R<PathBuf> {
    let base = base.canonicalize().map_err(|e| e.to_string())?;
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !path.is_file()
        || path.starts_with(base)
        || name.is_empty()
        || name.starts_with("td.binlog")
        || name.starts_with("td.sqlite")
        || name.ends_with(".session")
        || name.ends_with(".session-journal")
        || name == "key_datas"
    {
        return Err("Нельзя отправить файл приложения или сессии".into());
    }
    Ok(path)
}
pub fn atomic(path: &Path, data: &[u8]) -> R<()> {
    use std::io::Write;
    let save = || -> std::io::Result<()> {
        let mut f = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
        f.write_all(data)?;
        f.as_file().sync_all()?;
        f.persist(path)?;
        Ok(())
    };
    save().map_err(|e| e.to_string())
}
pub struct Gate {
    pub root: PathBuf,
    pub session: Session,
    pub(crate) base: PathBuf,
    hash: String,
    minutes: u64,
    locked: bool,
    last: Instant,
    retry: Instant,
    failures: u32,
    pub epoch: u64,
    pub mailbox: crate::session::Mailbox,
    pub switching: bool,
    pub logging_out: bool,
    pub was_bound: bool,
    pub interrupted_logout: bool,
}
pub type Guard = Mutex<Gate>;
impl Gate {
    pub fn new(base: PathBuf) -> R<Self> {
        let slot = std::fs::read_to_string(base.join("active"))
            .ok()
            .and_then(|x| x.parse().ok())
            .unwrap_or(1);
        profile(&base, slot)?;
        std::fs::create_dir_all(&base).map_err(|e| e.to_string())?;
        let interrupted_logout = crate::account_slots::recover(&base, slot)?;
        let root = crate::account_slots::current(&base, slot)?;
        std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        let was_bound = crate::account_slots::was_bound(&root)?;
        let path = base.join("lock.json");
        let mut hash = String::new();
        let mut minutes = 5;
        if path.try_exists().map_err(|e| e.to_string())? {
            (hash, minutes) =
                serde_json::from_slice(&std::fs::read(path).map_err(|e| e.to_string())?)
                    .map_err(|e| e.to_string())?;
            PasswordHash::new(&hash).map_err(|e| e.to_string())?;
            if !(1..=1440).contains(&minutes) {
                return Err("Неверный таймаут".into());
            }
        }
        let (failures, retry) = if hash.is_empty() {
            (0, Instant::now())
        } else {
            cooldown(&base)?
        };
        Ok(Self {
            root,
            session: Session::new(slot)?,
            base,
            locked: !hash.is_empty(),
            hash,
            minutes,
            last: Instant::now(),
            retry,
            failures,
            epoch: 0,
            mailbox: Default::default(),
            switching: false,
            logging_out: false,
            was_bound,
            interrupted_logout,
        })
    }
    pub fn check(&self) -> R<()> {
        if self.locked
            || self.logging_out
            || self.switching
            || (!self.hash.is_empty()
                && self.last.elapsed() >= Duration::from_secs(self.minutes * 60))
        {
            Err("Клиент заблокирован".into())
        } else {
            Ok(())
        }
    }
    fn shield(&mut self) {
        if !self.locked {
            self.epoch = self.epoch.wrapping_add(1);
            self.locked = true;
        }
    }
    pub fn check_session(&self, session: &Session) -> R<()> {
        self.check()?;
        if !self.accepts(session) {
            return Err("Сеанс аккаунта сменился".into());
        }
        Ok(())
    }
    pub fn check_epoch(&self, session: &Session, epoch: u64) -> R<()> {
        self.check_session(session)?;
        if self.epoch != epoch {
            return Err("Действие отменено после блокировки".into());
        }
        Ok(())
    }
    fn verify(&mut self, pin: &str) -> R<()> {
        if self.hash.is_empty() {
            return Ok(());
        }
        if Instant::now() < self.retry {
            return Err("Слишком много попыток. Подождите несколько секунд".into());
        }
        let hash = PasswordHash::new(&self.hash).map_err(|e| e.to_string())?;
        if Argon2::default()
            .verify_password(pin.as_bytes(), &hash)
            .is_err()
        {
            self.failures = self.failures.saturating_add(1);
            let delay = if self.failures >= 3 {
                1u64 << (self.failures - 3).min(6)
            } else {
                0
            };
            self.retry = Instant::now() + Duration::from_secs(delay);
            atomic(
                &self.base.join("pin-attempts.json"),
                &serde_json::to_vec(&(self.failures, now() + delay)).map_err(|e| e.to_string())?,
            )?;
            return Err("Неверный PIN".into());
        }
        if self.failures != 0 {
            atomic(&self.base.join("pin-attempts.json"), b"[0,0]")?;
        }
        self.failures = 0;
        Ok(())
    }
    fn action(&mut self, op: &str, pin: &str, new_pin: &str, minutes: u64) -> R<Value> {
        match op {
            "state" => {}
            "ackLogout" => {
                self.check()?;
                crate::account_slots::acknowledge(&self.base, self.session.slot)?;
                self.interrupted_logout = false;
            }
            "unlock" => {
                if self.switching {
                    return Err("Сеанс аккаунта сменился".into());
                }
                if self.check().is_err() {
                    self.shield();
                }
                self.verify(pin)?;
                self.locked = false;
                self.last = Instant::now()
            }
            "lock" | "panic" => self.shield(),
            "activity" => {
                self.check()?;
                self.last = Instant::now()
            }
            "change" => {
                self.check()?;
                self.verify(pin)?;
                let path = self.base.join("lock.json");
                if new_pin.is_empty() {
                    std::fs::remove_file(path).map_err(|e| e.to_string())?;
                    self.hash.clear();
                } else {
                    if !(6..=12).contains(&new_pin.len())
                        || !new_pin.bytes().all(|x| x.is_ascii_digit())
                        || !(1..=1440).contains(&minutes)
                    {
                        return Err("Введите от 6 до 12 цифр".into());
                    }
                    let hash = Argon2::default()
                        .hash_password(new_pin.as_bytes(), &SaltString::generate(&mut OsRng))
                        .map_err(|e| e.to_string())?
                        .to_string();
                    atomic(&path, &serde_json::to_vec(&(&hash, minutes)).unwrap())?;
                    self.hash = hash;
                    self.minutes = minutes;
                    self.last = Instant::now();
                }
            }
            _ => return Err("Неизвестная операция".into()),
        }
        Ok(
            json!({"locked":self.check().is_err(),"minutes":self.minutes,"enabled":!self.hash.is_empty(),"interruptedLogout":self.interrupted_logout,"slot":self.session.slot,"generation":self.session.generation}),
        )
    }
    pub fn accepts(&self, session: &Session) -> bool {
        !self.switching && &self.session == session
    }
    pub fn switch(&mut self, n: u8) -> R<bool> {
        self.check()?;
        if self.session.slot == n {
            return Ok(false);
        }
        profile(&self.base, n)?;
        atomic(&self.base.join("active"), n.to_string().as_bytes())?;
        self.switching = true;
        Ok(true)
    }
}
#[tauri::command]
pub async fn security(
    app: tauri::AppHandle,
    op: String,
    pin: String,
    new_pin: String,
    minutes: u64,
) -> R<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        if pin.len() > 64 || new_pin.len() > 64 {
            return Err("Недопустимый PIN".into());
        }
        let guard = app.state::<Guard>();
        let mut g = guard.lock().unwrap();
        let state = g.action(&op, &pin, &new_pin, minutes)?;
        if op == "panic" || op == "lock" {
            let _ = app.emit("locked", ());
        }
        if op == "unlock" {
            let session = g.session.clone();
            g.mailbox.flush(&app, &session);
        }
        Ok(state)
    })
    .await
    .map_err(|e| e.to_string())?
}
pub fn lock(app: &tauri::AppHandle) {
    let mut g = app.state::<Guard>().inner().lock().unwrap();
    if !g.hash.is_empty() && !g.locked {
        g.shield();
        let _ = app.emit("locked", ());
    }
}
pub fn watch(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let mut g = app.state::<Guard>().inner().lock().unwrap();
        if !g.switching && !g.logging_out && !g.locked && g.check().is_err() {
            g.shield();
            let _ = app.emit("locked", ());
        }
    });
}
#[test]
fn pin_lifecycle() {
    let dir = tempfile::tempdir().unwrap();
    let mut g = Gate::new(dir.path().into()).unwrap();
    g.action("change", "", "184609", 1).unwrap();
    assert!(g.hash.starts_with("$argon2id$"));
    let mut g = Gate::new(dir.path().into()).unwrap();
    assert!(g.check().is_err());
    assert!(g.action("unlock", "123456", "", 0).is_err());
    g.action("unlock", "184609", "", 0).unwrap();
    g.check().unwrap();
    g.last -= Duration::from_secs(61);
    assert!(g.action("activity", "", "", 0).is_err());
    g.action("unlock", "184609", "", 0).unwrap();
    g.action("change", "184609", "", 0).unwrap();
    Gate::new(dir.path().into()).unwrap().check().unwrap();
}

#[test]
fn switches_one_slot_at_a_time_even_when_returning_to_the_same_slot() {
    let dir = tempfile::tempdir().unwrap();
    let gate = || Gate::new(dir.path().into()).unwrap();
    let mut g = gate();
    let first = g.session.clone();
    assert!(g.accepts(&first));
    assert!(!g.switch(1).unwrap());
    assert!(g.switch(0).is_err());
    assert!(g.switch(2).unwrap());
    assert!(g.switch(3).is_err()); // a second click cannot overwrite "active"
    assert!(!g.accepts(&first));
    for (current, next) in [(2, 3), (3, 1)] {
        let mut g = gate();
        assert_eq!(g.session.slot, current);
        // Compare the expected directory in the same canonical representation
        // as Gate::root, while still checking the exact profile selected.
        assert_eq!(
            g.root,
            profile(dir.path(), current)
                .unwrap()
                .canonicalize()
                .unwrap()
        );
        assert!(!g.accepts(&first));
        assert!(g.switch(next).unwrap());
    }
    let g = gate();
    assert_eq!(g.session.slot, first.slot);
    assert!(!g.accepts(&first)); // ABA: same profile, different TDLib client
}

#[test]
fn panic_invalidates_file_picker_even_after_unlock_without_pin() {
    let t = tempfile::tempdir().unwrap();
    let mut g = Gate::new(t.path().into()).unwrap();
    let s = g.session.clone();
    let e = g.epoch;
    assert!(g.check_epoch(&s, e).is_ok());
    let state = g.action("panic", "", "", 0).unwrap();
    assert_eq!(state["enabled"], false);
    assert_eq!(state["locked"], true);
    assert!(g.action("activity", "", "", 0).is_err());
    g.action("unlock", "", "", 0).unwrap();
    assert!(g.check_session(&s).is_ok());
    assert!(g.check_epoch(&s, e).is_err());
}
#[test]
fn sensitive_attachments_are_denied_even_with_an_os_picker() {
    let t = tempfile::tempdir().unwrap();
    let base = t.path().join("app");
    std::fs::create_dir(&base).unwrap();
    for p in [
        base.join("settings.json"),
        t.path().join("tg.session"),
        t.path().join("td.binlog"),
    ] {
        std::fs::write(&p, b"x").unwrap();
        assert!(attachment(&base, &p).is_err());
    }
    let doc = t.path().join("hello.pdf");
    std::fs::write(&doc, b"document").unwrap();
    assert!(attachment(&base, &doc).is_ok());
}
#[test]
fn pin_retry_survives_process_restart() {
    let t = tempfile::tempdir().unwrap();
    let mut g = Gate::new(t.path().into()).unwrap();
    g.action("change", "", "124678", 2).unwrap();
    atomic(
        &t.path().join("pin-attempts.json"),
        &serde_json::to_vec(&(7, now() + 32)).unwrap(),
    )
    .unwrap();
    let mut next = Gate::new(t.path().into()).unwrap();
    assert!(next.action("unlock", "124678", "", 0).is_err());
    assert_eq!(next.failures, 7);
}
