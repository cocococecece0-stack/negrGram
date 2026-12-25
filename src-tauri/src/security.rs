use crate::session::Session;
use argon2::{
    password_hash::{rand_core::OsRng, SaltString},
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};
pub type R<T> = Result<T, String>;
pub fn profile(base: &Path, n: u8) -> R<PathBuf> {
    match n {
        1 => Ok(base.to_owned()),
        2 | 3 => Ok(base.join(format!("account-{n}"))),
        _ => Err("Недопустимый аккаунт".into()),
    }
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
    base: PathBuf,
    hash: String,
    minutes: u64,
    locked: bool,
    last: Instant,
    retry: Instant,
    failures: u32,
    pub switching: bool,
}
pub type Guard = Mutex<Gate>;
impl Gate {
    pub fn new(base: PathBuf) -> R<Self> {
        let slot = std::fs::read_to_string(base.join("active"))
            .ok()
            .and_then(|x| x.parse().ok())
            .unwrap_or(1);
        let root = profile(&base, slot)?;
        std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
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
        Ok(Self {
            root,
            session: Session::new(slot)?,
            base,
            locked: !hash.is_empty(),
            hash,
            minutes,
            last: Instant::now(),
            retry: Instant::now(),
            failures: 0,
            switching: false,
        })
    }
    pub fn check(&self) -> R<()> {
        if self.locked
            || self.switching
            || (!self.hash.is_empty()
                && self.last.elapsed() >= Duration::from_secs(self.minutes * 60))
        {
            Err("Клиент заблокирован".into())
        } else {
            Ok(())
        }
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
            self.failures += 1;
            if self.failures >= 3 {
                self.retry = Instant::now() + Duration::from_secs(1 << (self.failures - 3).min(6))
            }
            return Err("Неверный PIN".into());
        }
        self.failures = 0;
        Ok(())
    }
    fn action(&mut self, op: &str, pin: &str, new_pin: &str, minutes: u64) -> R<Value> {
        match op {
            "state" => {}
            "unlock" => {
                self.verify(pin)?;
                self.locked = false;
                self.last = Instant::now()
            }
            "lock" => self.locked = !self.hash.is_empty(),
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
            json!({"locked":self.check().is_err(),"minutes":self.minutes,"enabled":!self.hash.is_empty(),"slot":self.session.slot,"generation":self.session.generation}),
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
        app.state::<Guard>()
            .lock()
            .unwrap()
            .action(&op, &pin, &new_pin, minutes)
    })
    .await
    .map_err(|e| e.to_string())?
}
pub fn lock(app: &tauri::AppHandle) {
    let mut g = app.state::<Guard>().inner().lock().unwrap();
    if !g.hash.is_empty() && !g.locked {
        g.locked = true;
        let _ = app.emit("locked", ());
    }
}
pub fn watch(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let mut g = app.state::<Guard>().inner().lock().unwrap();
        if !g.switching && !g.locked && g.check().is_err() {
            g.locked = true;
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
        assert_eq!(g.root, profile(dir.path(), current).unwrap());
        assert!(!g.accepts(&first));
        assert!(g.switch(next).unwrap());
    }
    let g = gate();
    assert_eq!(g.session.slot, first.slot);
    assert!(!g.accepts(&first)); // ABA: same profile, different TDLib client
}
