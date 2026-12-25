use aes_gcm::{
    aead::{rand_core::RngCore, OsRng},
    Aes256Gcm, KeyInit,
};
use rusqlite::{params, Connection};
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
mod records;
pub(crate) use records::bind;
use records::open;
#[cfg(test)]
use records::seal;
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
pub fn export_media(
    root: &Path,
    session: &crate::session::Session,
    chat: i64,
    id: i64,
) -> std::result::Result<Vec<u8>, String> {
    let db = Connection::open_with_flags(
        root.join("archive.sqlite"),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .map_err(|e| e.to_string())?;
    let key = cipher(true, session.slot).map_err(|e| e.to_string())?;
    bind(&db, key.clone()).map_err(|e| e.to_string())?;
    let generation: String = db
        .query_row("SELECT generation FROM archive_boot WHERE id=1", [], |r| {
            r.get(0)
        })
        .map_err(|_| "Архив ещё не готов")?;
    if generation != session.generation
        || !super::storage::may_open_media(&db, chat, id).map_err(|e| e.to_string())?
    {
        return Err("Недоступное вложение".into());
    }
    let data: Vec<u8> = db
        .query_row(
            "SELECT data FROM media WHERE chat=? AND id=? AND length(data)<=67108892",
            [chat, id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let bytes = open(&key, &data).map_err(|e| e.to_string())?;
    if !super::storage::may_open_media(&db, chat, id).map_err(|e| e.to_string())? {
        return Err("Доступ к архиву изменился".into());
    }
    Ok(bytes)
}
#[tauri::command]
pub async fn archived_media(
    app: tauri::AppHandle,
    chat: i64,
    id: i64,
    session: crate::session::Session,
) -> ResultBytes {
    use tauri::Manager;
    let epoch = crate::transfer::epoch(&app, &session)?;
    let root = app
        .state::<super::security::Guard>()
        .lock()
        .unwrap()
        .root
        .clone();
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = export_media(&root, &session, chat, id)?;
        if crate::transfer::epoch(&app, &session)? != epoch {
            return Err("Доступ к архиву изменился".into());
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}
/// Export the selected account's filtered archive; output path is always chosen
/// through the native save dialog. Cancellation never leaves a partial export.
#[tauri::command]
pub async fn export_archive(
    app: tauri::AppHandle,
    session: crate::session::Session,
    filter: serde_json::Value,
    format: String,
) -> std::result::Result<Option<usize>, String> {
    use tauri::Manager;
    use tauri_plugin_dialog::DialogExt;
    if !matches!(format.as_str(), "txt" | "json" | "html")
        || filter["query"].as_str().unwrap_or("").len() > 8192
        || !matches!(
            filter["event"].as_str(),
            None | Some("" | "edited" | "deleted")
        )
    {
        return Err("Некорректный фильтр архива".into());
    }
    let epoch = crate::transfer::epoch(&app, &session)?;
    let src = app
        .state::<super::security::Guard>()
        .lock()
        .unwrap()
        .root
        .join("archive.sqlite");
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = app
            .dialog()
            .file()
            .set_file_name(format!("negrGram-archive.{format}"))
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let (destination, mut tmp) = crate::transfer::stage(
            &app,
            &session,
            epoch,
            &path.into_path().map_err(|e| e.to_string())?,
        )?;
        let mut db = Connection::open_with_flags(src, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| e.to_string())?;
        bind(&db, cipher(true, session.slot).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let tx = db.transaction().map_err(|e| e.to_string())?;
        let state = |db: &Connection| {
            db.query_row(
                "SELECT generation,rev FROM archive_boot WHERE id=1",
                [],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)),
            )
            .map_err(|e| e.to_string())
        };
        let access = state(&tx)?;
        if access.0 != session.generation {
            return Err("Архив ещё не готов".into());
        }
        let check = || -> Result<()> {
            if crate::transfer::epoch(&app, &session)? != epoch {
                return Err("Экспорт прерван блокировкой".into());
            }
            Ok(())
        };
        let n = super::storage::export::write(&tx, &filter, &format, tmp.as_file_mut(), check)
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        if state(&db)? != access {
            return Err("Права архива изменились во время экспорта".into());
        }
        crate::transfer::publish(&app, &session, epoch, &destination, tmp)?;
        Ok(Some(n))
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
