use aes_gcm::{
    aead::{rand_core::RngCore, Aead, OsRng},
    Aes256Gcm, KeyInit, Nonce,
};
use rusqlite::{functions::FunctionFlags, params, Connection};
use std::path::Path;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn cipher(existing: bool, slot: u8) -> Result<Aes256Gcm> {
    let entry = keyring::Entry::new("app.negrgram.desktop", &format!("archive-v{slot}"))?;
    let secret = match entry.get_secret() {
        Ok(k) => k,
        Err(keyring::Error::NoEntry) if !existing => {
            let mut key = [0; 32];
            OsRng.fill_bytes(&mut key);
            entry.set_secret(&key)?;
            if entry.get_secret()? != key {
                return Err("Ключ не сохранён".into());
            }
            key.to_vec()
        }
        Err(e) => return Err(e.into()),
    };
    Aes256Gcm::new_from_slice(&secret).map_err(|_| "Неверный размер ключа".into())
}
fn seal(key: &Aes256Gcm, plain: &[u8]) -> rusqlite::Result<Vec<u8>> {
    let mut nonce = [0; 12];
    OsRng.fill_bytes(&mut nonce);
    let mut data = nonce.to_vec();
    data.extend(
        key.encrypt(Nonce::from_slice(&nonce), plain)
            .map_err(|_| rusqlite::Error::InvalidQuery)?,
    );
    Ok(data)
}
fn open(key: &Aes256Gcm, data: &[u8]) -> rusqlite::Result<Vec<u8>> {
    if data.len() < 28 {
        return Err(rusqlite::Error::InvalidQuery);
    }
    key.decrypt(Nonce::from_slice(&data[..12]), &data[12..])
        .map_err(|_| {
            rusqlite::Error::UserFunctionError("Не удалось проверить подлинность архива".into())
        })
}
pub fn bind(db: &Connection, key: Aes256Gcm) -> Result<()> {
    let enc = key.clone();
    let flags = FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DIRECTONLY;
    db.create_scalar_function("seal", 1, flags, move |ctx| {
        seal(&enc, ctx.get_raw(0).as_bytes()?)
    })?;
    db.create_scalar_function("unseal", 1, flags, move |ctx| {
        let bytes = open(&key, ctx.get_raw(0).as_blob()?)?;
        String::from_utf8(bytes).map_err(|e| rusqlite::Error::UserFunctionError(Box::new(e)))
    })?;
    Ok(())
}
pub fn unlock(db: &mut Connection, root: &Path) -> Result<()> {
    let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    bind(
        db,
        cipher(
            version != 0,
            match root.file_name().and_then(|x| x.to_str()) {
                Some("account-2") => 2,
                Some("account-3") => 3,
                _ => 1,
            },
        )?,
    )?;
    migrate(db, root, version)?;
    let marker: String = db.query_row("SELECT unseal(data) FROM verifier", [], |r| r.get(0))?;
    if marker != "negrGram" {
        return Err("Неверный ключ архива".into());
    }
    Ok(())
}
fn migrate(db: &mut Connection, root: &Path, version: i64) -> Result<()> {
    if version == 0 {
        let tx = db.transaction()?;
        tx.execute_batch(
            "CREATE TABLE verifier(data BLOB);INSERT INTO verifier VALUES(seal('negrGram'));",
        )?;
        let dir = root.join("retained");
        if dir.is_dir() {
            for item in std::fs::read_dir(&dir)? {
                let path = item?.path();
                if !path.is_file() || path.is_symlink() {
                    continue;
                }
                if let Some((Ok(c), Ok(i))) = path
                    .file_stem()
                    .and_then(|x| x.to_str())
                    .and_then(|x| x.split_once('_'))
                    .map(|(a, b)| (a.parse::<i64>(), b.parse::<i64>()))
                {
                    tx.execute(
                        "INSERT INTO media VALUES(?,?,seal(?))",
                        params![c, i, std::fs::read(path)?],
                    )?;
                }
            }
        }
        tx.execute_batch("UPDATE messages SET data=seal(json_remove(data,'$.saved'));UPDATE message_history SET data=seal(data);PRAGMA user_version=1;")?;
        tx.commit()?;
    }
    if version <= 1 {
        let marker: String = db.query_row("SELECT unseal(data) FROM verifier", [], |r| r.get(0))?;
        if marker != "negrGram" {
            return Err("Неверный ключ архива".into());
        }
        db.execute_batch("VACUUM;PRAGMA wal_checkpoint(TRUNCATE);")?;
        let dir = root.join("retained");
        if dir.is_dir() {
            for item in std::fs::read_dir(&dir)? {
                let p = item?.path();
                if let Some((Ok(c), Ok(i))) = p
                    .file_stem()
                    .and_then(|x| x.to_str())
                    .and_then(|x| x.split_once('_'))
                    .map(|(a, b)| (a.parse::<i64>(), b.parse::<i64>()))
                {
                    if db.query_row(
                        "SELECT EXISTS(SELECT 1 FROM media WHERE chat=? AND id=?)",
                        [c, i],
                        |r| r.get::<_, bool>(0),
                    )? {
                        std::fs::remove_file(p)?
                    }
                }
            }
        }
        db.execute_batch("PRAGMA user_version=2;")?;
    }
    Ok(())
}
#[tauri::command]
pub async fn archived_media(
    app: tauri::AppHandle,
    chat: i64,
    id: i64,
) -> std::result::Result<tauri::ipc::Response, String> {
    use tauri::Manager;
    let (path, slot) = {
        let guard = app.state::<super::security::Guard>();
        let g = guard.lock().unwrap();
        g.check()?;
        (g.root.join("archive.sqlite"), g.session.slot)
    };
    tauri::async_runtime::spawn_blocking(move || -> ResultBytes {
        let db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| e.to_string())?;
        let data: Vec<u8> = db
            .query_row(
                "SELECT data FROM media WHERE chat=? AND id=?",
                [chat, id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        open(&cipher(true, slot).map_err(|e| e.to_string())?, &data)
            .map(tauri::ipc::Response::new)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
type ResultBytes = std::result::Result<tauri::ipc::Response, String>;
#[test]
fn authenticated_encryption() {
    let key = Aes256Gcm::new_from_slice(&[1; 32]).unwrap();
    let mut a = seal(&key, b"secret").unwrap();
    assert_ne!(a, seal(&key, b"secret").unwrap());
    assert_eq!(open(&key, &a).unwrap(), b"secret");
    assert!(open(&Aes256Gcm::new_from_slice(&[2; 32]).unwrap(), &a).is_err());
    a[13] ^= 1;
    assert!(open(&key, &a).is_err());
}
#[test]
fn migrate_legacy() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let root = dir.path();
    let mut db = Connection::open(root.join("archive.sqlite"))?;
    super::storage::init(&db)?;
    db.execute(
        "INSERT INTO messages(chat,id,data) VALUES(1,2,?)",
        [r#"{"text":"legacy"}"#],
    )?;
    std::fs::create_dir(root.join("retained"))?;
    std::fs::write(root.join("retained/1_2.jpg"), b"media")?;
    bind(&db, Aes256Gcm::new_from_slice(&[4; 32]).unwrap())?;
    migrate(&mut db, root, 0)?;
    assert_eq!(
        db.query_row("SELECT unseal(data) FROM media", [], |r| r
            .get::<_, String>(0))?,
        "media"
    );
    assert_eq!(
        db.query_row("SELECT unseal(data) FROM messages", [], |r| r
            .get::<_, String>(0))?,
        r#"{"text":"legacy"}"#
    );
    assert!(!root.join("retained/1_2.jpg").exists());
    Ok(())
}
