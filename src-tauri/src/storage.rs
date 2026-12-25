use super::models::*;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::json;
use std::{collections::HashSet, path::PathBuf, sync::mpsc::Receiver};
use tauri::AppHandle;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub fn init(db: &Connection) -> Result<()> {
    db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS media(chat INTEGER,id INTEGER,data BLOB,PRIMARY KEY(chat,id));
CREATE TABLE IF NOT EXISTS attachments(file INTEGER,chat INTEGER,id INTEGER,PRIMARY KEY(file,chat,id));
CREATE TABLE IF NOT EXISTS messages(chat INTEGER,id INTEGER,data TEXT,is_deleted INTEGER DEFAULT 0,deleted_at INTEGER,PRIMARY KEY(chat,id));
CREATE TABLE IF NOT EXISTS message_history(chat INTEGER,id INTEGER,data TEXT,at INTEGER DEFAULT(unixepoch()));
CREATE INDEX IF NOT EXISTS versions ON message_history(chat,id);")?;
    Ok(())
}
fn attachment(c: &Json) -> Option<&Json> {
    match kind(c) {
        "messagePhoto" => Some(&c["photo"]["sizes"].as_array()?.last()?["photo"]),
        "messageVideo" => Some(&c["video"]["video"]),
        "messageVideoNote" => Some(&c["video_note"]["video"]),
        "messageDocument" => Some(&c["document"]["document"]),
        "messageVoiceNote" => Some(&c["voice_note"]["voice"]),
        _ => None,
    }
}
fn preserve(db: &Connection, file: &Json) -> Result<()> {
    let Some(dbpath) = db.path() else {
        return Ok(());
    };
    let Some(root) = std::path::Path::new(dbpath).parent() else {
        return Ok(());
    };
    let Some(src) = file["local"]["path"].as_str().map(std::path::Path::new) else {
        return Ok(());
    };
    if !src.starts_with(root.join("media")) || !src.is_file() {
        return Ok(());
    }
    let mut st=db.prepare("SELECT chat,id FROM attachments WHERE file=? AND NOT EXISTS(SELECT 1 FROM media m WHERE m.chat=attachments.chat AND m.id=attachments.id)")?;
    for row in st.query_map([id(&file["id"])], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
    })? {
        let (c, i) = row?;
        if src.metadata().map(|m| m.len()).unwrap_or(u64::MAX) <= 64 * 1024 * 1024 {
            if let Ok(data) = std::fs::read(src) {
                db.execute(
                    "INSERT OR IGNORE INTO media VALUES(?,?,seal(?))",
                    params![c, i, data],
                )?;
            }
        }
    }
    Ok(())
}
fn cache(db: &Connection, m: &Json) -> Result<()> {
    if m.is_object()
        && m["self_destruct_type"].is_null()
        && m["is_content_secret"] != true
        && m["sending_state"].is_null()
    {
        if let Some(file) = attachment(&m["content"]) {
            db.execute(
                "INSERT OR IGNORE INTO attachments VALUES(?,?,?)",
                [id(&file["id"]), id(&m["chat_id"]), id(&m["id"])],
            )?;
        }
        db.execute("INSERT INTO messages(chat,id,data) VALUES(?,?,seal(?)) ON CONFLICT(chat,id) DO UPDATE SET data=excluded.data WHERE is_deleted=0",params![id(&m["chat_id"]),id(&m["id"]),m.to_string()])?;
        if let Some(file) = attachment(&m["content"]) {
            if flag(&file["local"], "is_downloading_completed") {
                preserve(db, file)?;
            }
        }
    }
    Ok(())
}
fn change(db: &Connection, v: &Json) -> Result<()> {
    let c = id(&v["chat_id"]);
    let i = id(&v["message_id"]);
    match kind(v) {
        "updateDeleteMessages" if flag(v, "is_permanent") && !flag(v, "from_cache") => {
            for mid in v["message_ids"].as_array().into_iter().flatten() {
                db.execute("UPDATE messages SET is_deleted=1,deleted_at=unixepoch() WHERE chat=? AND id=? AND is_deleted=0",[c,id(mid)])?;
            }
        }
        "updateMessageContent" => {
            let old: Option<String> = db
                .query_row(
                    "SELECT unseal(data) FROM messages WHERE chat=? AND id=?",
                    [c, i],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(data) = old {
                let mut m: Json = serde_json::from_str(&data)?;
                let next = &v["new_content"];
                if m["content"]["text"] != next["text"]
                    || m["content"]["caption"] != next["caption"]
                {
                    db.execute(
                        "INSERT INTO message_history(chat,id,data) VALUES(?,?,seal(?))",
                        params![c, i, m["content"].to_string()],
                    )?;
                }
                m["content"] = next.clone();
                cache(db, &m)?;
            }
        }
        "updateMessageEdited" => {
            db.execute(
                "UPDATE messages SET data=seal(json_set(unseal(data),'$.edit_date',?)) WHERE chat=? AND id=?",
                [id(&v["edit_date"]), c, i],
            )?;
        }
        _ => (),
    }
    Ok(())
}
pub fn worker(
    app: &AppHandle,
    root: PathBuf,
    rx: Receiver<Json>,
    mut s: Json,
    session: crate::session::Session,
) -> Result<()> {
    let mut db = Connection::open(root.join("archive.sqlite"))?;
    init(&db)?;
    let unlocked = super::vault::unlock(&mut db, &root).is_ok();
    session.send(app, "td", json!({"@type":"vault","ready":unlocked}))?;
    if unlocked {
        db.execute("DELETE FROM attachments", [])?;
    }
    let mut private = HashSet::new();
    while let Ok(first) = rx.recv() {
        let t = db.transaction()?;
        let mut out = vec![];
        for mut v in std::iter::once(first).chain(rx.try_iter().take(127)) {
            let c = id(&v["chat_id"]);
            let enabled = |c: i64| {
                unlocked
                    && flag(&s, "archive")
                    && (!flag(&s, "personal") || private.contains(&c))
                    && !s["except"]
                        .as_str()
                        .unwrap_or("")
                        .split([',', ' '])
                        .any(|x| x.parse::<i64>() == Ok(c))
            };
            match kind(&v) {
                "settings" => {
                    s = v["value"].clone();
                    if let Err(e) = save(&root, &s) {
                        session.failure(app, e.to_string())?;
                    }
                    continue;
                }
                "updateFile"
                    if unlocked
                        && flag(&s, "archive")
                        && flag(&v["file"]["local"], "is_downloading_completed") =>
                {
                    preserve(&t, &v["file"])?
                }
                "clear" | "timeline" if !unlocked => {
                    session.failure(app, "Архив заблокирован")?;
                    continue;
                }
                "clear" => clear(&t)?,
                "timeline" => v["items"] = json!(timeline(&t, &v)?),
                "archive" | "history" => {
                    if !unlocked {
                        continue;
                    }
                    let sql = if kind(&v) == "archive" {
                        "SELECT json_set(unseal(data),'$.deleted_at',deleted_at,'$.saved',EXISTS(SELECT 1 FROM media m WHERE m.chat=messages.chat AND m.id=messages.id)) FROM messages WHERE chat=?1 AND is_deleted=1 AND id<?2 ORDER BY id DESC LIMIT 200"
                    } else {
                        "SELECT json_object('content',json(unseal(data)),'at',at) FROM message_history WHERE chat=?1 AND id=?2 ORDER BY rowid DESC"
                    };
                    let mut st = t.prepare(sql)?;
                    let mut a = vec![];
                    for row in st
                        .query_map([c, v["message_id"].as_i64().unwrap_or(i64::MAX)], |r| {
                            r.get::<_, String>(0)
                        })?
                    {
                        a.push(serde_json::from_str::<Json>(&row?)?)
                    }
                    v["items"] = json!(a);
                }
                "updateNewChat" => {
                    let m = &v["chat"];
                    let chat = id(&m["id"]);
                    if kind(&m["type"]) == "chatTypePrivate" {
                        private.insert(chat);
                    }
                    if unlocked
                        && flag(&s, "archive")
                        && (!flag(&s, "personal") || private.contains(&chat))
                        && !s["except"]
                            .as_str()
                            .unwrap_or("")
                            .split([',', ' '])
                            .any(|x| x.parse::<i64>() == Ok(chat))
                    {
                        cache(&t, &m["last_message"])?;
                    }
                    v = json!({"@type":"chat","id":chat,"title":m["title"],"type":m["type"],"photo":m["photo"],"last_read_outbox_message_id":m["last_read_outbox_message_id"],"notification_settings":m["notification_settings"],"unread_count":m["unread_count"],"last_message":m["last_message"]});
                }
                "messages" | "foundChatMessages" | "foundMessages" => {
                    for m in v["messages"].as_array().into_iter().flatten() {
                        if enabled(id(&m["chat_id"])) {
                            cache(&t, m)?
                        }
                    }
                }
                "updateNewMessage" | "updateMessageSendSucceeded" | "updateChatLastMessage" => {
                    for m in [&v["message"], &v["last_message"]] {
                        if enabled(id(&m["chat_id"])) {
                            cache(&t, m)?
                        }
                    }
                }
                "updateDeleteMessages" | "updateMessageContent" | "updateMessageEdited" => {
                    if enabled(c) {
                        change(&t, &v)?;
                        v["retained"] = json!(true);
                    }
                }
                "updateUser" | "user" => {
                    // Keep only the metadata used by the UI for both update
                    // events and direct user responses. Null photo means it
                    // was removed; @extra identifies getMe.
                    let u = if kind(&v) == "updateUser" {
                        &v["user"]
                    } else {
                        &v
                    };
                    v = json!({"@type":"user","id":u["id"],"first_name":u["first_name"],"last_name":u["last_name"],"profile_photo":u["profile_photo"],"status":u["status"],"type":u["type"],"verification_status":u["verification_status"],"is_verified":u["is_verified"],"@extra":v["@extra"]});
                }
                _ => (),
            }
            out.push(v)
        }
        t.commit()?;
        if out.iter().any(|v| kind(v) == "clear") {
            db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
        }
        for v in out {
            session.send(app, "td", v)?;
        }
    }
    Ok(())
}
#[test]
fn edits_and_deletes() -> Result<()> {
    let db = Connection::open_in_memory()?;
    init(&db)?;
    use aes_gcm::KeyInit;
    super::vault::bind(&db, aes_gcm::Aes256Gcm::new_from_slice(&[2; 32]).unwrap())?;
    cache(&db, &json!({"chat_id":1,"id":2,"content":{"text":"first"}}))?;
    change(
        &db,
        &json!({"@type":"updateMessageContent","chat_id":1,"message_id":2,"new_content":{"text":"second"}}),
    )?;
    change(
        &db,
        &json!({"@type":"updateDeleteMessages","chat_id":1,"message_ids":[2],"is_permanent":true}),
    )?;
    for sql in [
        "SELECT count(*) FROM messages WHERE is_deleted=1 AND unseal(data) LIKE '%second%'",
        "SELECT count(*) FROM message_history WHERE unseal(data) LIKE '%first%'",
    ] {
        assert_eq!(db.query_row(sql, [], |r| r.get::<_, i64>(0))?, 1);
    }
    Ok(())
}
fn save(root: &std::path::Path, s: &Json) -> Result<()> {
    let f = tempfile::NamedTempFile::new_in(root)?;
    serde_json::to_writer(f.as_file(), s)?;
    f.as_file().sync_all()?;
    f.persist(root.join("negrgram_settings.json"))?;
    #[cfg(unix)]
    std::fs::File::open(root)?.sync_all()?;
    Ok(())
}
#[test]
fn settings_roundtrip() -> Result<()> {
    let d = tempfile::tempdir()?;
    let s = json!({"ghost":true,"except":"1,2","performance":"Баланс","font":17,"archive":true});
    save(d.path(), &json!({}))?;
    save(d.path(), &s)?;
    assert_eq!(
        serde_json::from_slice::<Json>(&std::fs::read(d.path().join("negrgram_settings.json"))?)?,
        s
    );
    Ok(())
}
fn clear(db: &Connection) -> Result<()> {
    db.execute_batch("DELETE FROM attachments;DELETE FROM media;DELETE FROM message_history;DELETE FROM messages;")?;
    Ok(())
}
fn timeline(db: &Connection, q: &Json) -> Result<Vec<Json>> {
    let mut st = db.prepare(
        "SELECT chat,id,at,event,data FROM (
 SELECT chat,id,deleted_at at,'deleted' event,data,rowid seq FROM messages WHERE is_deleted=1
 UNION ALL SELECT chat,id,at,'edited',data,rowid FROM message_history)
 WHERE (?1=0 OR chat=?1) AND (?2='' OR event=?2)
 ORDER BY at DESC,seq DESC,event DESC",
    )?;
    let mut rows = st.query(params![
        id(&q["chat_id"]),
        q["event"].as_str().unwrap_or("")
    ])?;
    let needle = q["query"].as_str().unwrap_or("").to_lowercase();
    let mut skip = id(&q["offset"]);
    let mut result = vec![];
    let mut decode = db.prepare("SELECT unseal(?1)")?;
    while let Some(row) = rows.next()? {
        let data: String = decode.query_row([row.get::<_, Vec<u8>>(4)?], |r| r.get(0))?;
        let v: Json = serde_json::from_str(&data)?;
        let event: String = row.get(3)?;
        let content = if event == "edited" { &v } else { &v["content"] };
        if !needle.is_empty()
            && ![
                &content["text"]["text"],
                &content["caption"]["text"],
                &content["document"]["file_name"],
            ]
            .iter()
            .any(|x| {
                x.as_str()
                    .is_some_and(|t| t.to_lowercase().contains(&needle))
            })
        {
            continue;
        }
        if skip > 0 {
            skip -= 1;
            continue;
        }
        result.push(json!({"chat_id":row.get::<_,i64>(0)?,"id":row.get::<_,i64>(1)?,"at":row.get::<_,i64>(2)?,"event":event,"content":content}));
        if result.len() == 51 {
            break;
        }
    }
    Ok(result)
}
#[test]
fn timeline_encrypted_filters_and_clear() -> Result<()> {
    use aes_gcm::KeyInit;
    let d = tempfile::tempdir()?;
    let db = Connection::open(d.path().join("archive.sqlite"))?;
    init(&db)?;
    super::vault::bind(&db, aes_gcm::Aes256Gcm::new_from_slice(&[5; 32]).unwrap())?;
    cache(
        &db,
        &json!({"chat_id":-4,"id":7,"content":{"text":{"text":"Привет"}}}),
    )?;
    change(
        &db,
        &json!({"@type":"updateMessageContent","chat_id":-4,"message_id":7,"new_content":{"text":{"text":"private"}}}),
    )?;
    change(
        &db,
        &json!({"@type":"updateDeleteMessages","chat_id":-4,"message_ids":[7],"is_permanent":true}),
    )?;
    assert_eq!(timeline(&db, &json!({}))?.len(), 2);
    assert_eq!(
        timeline(
            &db,
            &json!({"query":"ПРИВЕТ","event":"edited","chat_id":-4})
        )?
        .len(),
        1
    );
    assert!(timeline(&db, &json!({"event":"deleted","chat_id":3}))?.is_empty());
    assert_eq!(
        timeline(&db, &json!({"query":"private","event":"deleted"}))?.len(),
        1
    );
    assert_eq!(
        db.query_row(
            "SELECT typeof(data)='blob' AND instr(data,'private')=0 FROM messages",
            [],
            |r| r.get::<_, bool>(0)
        )?,
        true
    );
    clear(&db)?;
    assert!(timeline(&db, &json!({}))?.is_empty());
    Ok(())
}
