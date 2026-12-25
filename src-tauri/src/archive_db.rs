#[path = "storage/export.rs"]
pub(crate) mod export;
#[path = "storage/limits.rs"]
pub(super) mod limits;
#[path = "storage/policy.rs"]
pub(super) mod policy;
#[path = "storage/revisions.rs"]
pub(super) mod revisions;
pub(crate) use policy::ordinary;
pub(crate) fn may_open_media(db: &Connection, c: i64, i: i64) -> Result<bool> {
    policy::allowed_saved(db, c, i)
}
use crate::models::*;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::json;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub fn init(db: &Connection) -> Result<()> {
    db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS media(chat INTEGER,id INTEGER,data BLOB,PRIMARY KEY(chat,id));
CREATE TABLE IF NOT EXISTS attachments(file INTEGER,chat INTEGER,id INTEGER,PRIMARY KEY(file,chat,id));
CREATE TABLE IF NOT EXISTS messages(chat INTEGER,id INTEGER,data TEXT,is_deleted INTEGER DEFAULT 0,deleted_at INTEGER,PRIMARY KEY(chat,id));
CREATE TABLE IF NOT EXISTS message_history(chat INTEGER,id INTEGER,data TEXT,at INTEGER DEFAULT(unixepoch()));
CREATE INDEX IF NOT EXISTS versions ON message_history(chat,id);")?;
    limits::schema(db)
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
pub(super) fn preserve(db: &Connection, file: &Json, enabled: impl Fn(i64) -> bool) -> Result<()> {
    let Some(dbpath) = db.path() else {
        return Ok(());
    };
    let Some(root) = std::path::Path::new(dbpath).parent() else {
        return Ok(());
    };
    let Some(src) = file["local"]["path"].as_str().map(std::path::Path::new) else {
        return Ok(());
    };
    if !flag(&file["local"], "is_downloading_completed") {
        return Ok(());
    }
    let (Ok(src), Ok(media_root)) = (src.canonicalize(), root.join("media").canonicalize()) else {
        return Ok(());
    };
    if media_root.parent() != root.canonicalize().ok().as_deref()
        || !src.starts_with(&media_root)
        || !src.is_file()
    {
        return Ok(());
    }
    let mut st=db.prepare("SELECT chat,id FROM attachments WHERE file=? AND NOT EXISTS(SELECT 1 FROM media m WHERE m.chat=attachments.chat AND m.id=attachments.id)")?;
    for row in st.query_map([id(&file["id"])], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
    })? {
        let (c, i) = row?;
        if !enabled(c) || !policy::allowed_saved(db, c, i)? {
            continue;
        }
        use std::io::Read;
        const MAX: u64 = 64 * 1024 * 1024;
        let Ok(f) = std::fs::File::open(&src) else {
            continue;
        };
        if f.metadata()
            .map(|m| !m.is_file() || m.len() > MAX)
            .unwrap_or(true)
        {
            continue;
        }
        let mut data = Vec::new();
        if f.take(MAX + 1).read_to_end(&mut data).is_ok() && data.len() as u64 <= MAX {
            db.execute(
                "INSERT OR IGNORE INTO media VALUES(?,?,seal(?))",
                params![c, i, data],
            )?;
        }
    }
    Ok(())
}
pub(super) fn cache(db: &Connection, m: &Json, media: bool) -> Result<()> {
    if !ordinary(m) {
        if policy::restricted(m) && id(&m["id"]) > 0 {
            policy::deny_existing(db, id(&m["chat_id"]), id(&m["id"]))?;
        }
        return Ok(());
    }
    let (c, i) = (id(&m["chat_id"]), id(&m["id"]));
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM archive_denied WHERE chat=? AND id=?)",
        [c, i],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(());
    }
    let m = policy::copied(m);
    db.execute("INSERT INTO messages(chat,id,data,captured) VALUES(?,?,seal(?),unixepoch()) ON CONFLICT(chat,id) DO UPDATE SET data=excluded.data WHERE is_deleted=0",params![c,i,m.to_string()])?;
    if media {
        if let Some(f) = attachment(&m["content"]) {
            let file = id(&f["id"]);
            if file > 0 {
                db.execute(
                    "INSERT OR IGNORE INTO attachments VALUES(?,?,?)",
                    [file, c, i],
                )?;
                if flag(&f["local"], "is_downloading_completed") {
                    preserve(db, f, |chat| chat == c)?;
                }
            }
        }
    }
    Ok(())
}
pub(super) fn change(db: &Connection, v: &Json, s: &Json) -> Result<Vec<i64>> {
    let c = id(&v["chat_id"]);
    let i = id(&v["message_id"]);
    let mut retained = vec![];
    match kind(v) {
        "updateDeleteMessages"
            if s["archiveAntiDelete"] != false
                && flag(v, "is_permanent")
                && !flag(v, "from_cache") =>
        {
            for mid in v["message_ids"].as_array().into_iter().flatten() {
                if !policy::allowed_saved(db, c, id(mid))? {
                    continue;
                }
                retained.push(id(mid));
                db.execute("UPDATE messages SET is_deleted=1,deleted_at=unixepoch() WHERE chat=? AND id=? AND is_deleted=0",[c,id(mid)])?;
            }
        }
        "updateMessageContent" => {
            let old: Option<String> = db
                .query_row(
                    "SELECT unseal(data) FROM messages WHERE chat=? AND id=? AND is_deleted=0",
                    [c, i],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(data) = old {
                let mut m: Json = serde_json::from_str(&data)?;
                let next = &v["new_content"];
                if !ordinary(&m) {
                    return Ok(retained);
                }
                let old_content = m["content"].clone();
                m["content"] = next.clone();
                if !ordinary(&m) {
                    if policy::restricted(&m) || kind(next).starts_with("messageExpired") {
                        policy::deny_existing(db, c, i)?;
                    }
                    return Ok(retained);
                }
                if s["archiveAntiEdit"] != false && revisions::changed(&old_content, next) {
                    db.execute(
                        "INSERT INTO message_history(chat,id,data) VALUES(?,?,seal(?))",
                        params![c, i, old_content.to_string()],
                    )?;
                }
                if attachment(&old_content).map(|f| id(&f["id"]))
                    != attachment(next).map(|f| id(&f["id"]))
                {
                    db.execute("DELETE FROM attachments WHERE chat=? AND id=?", [c, i])?;
                    db.execute("DELETE FROM media WHERE chat=? AND id=?", [c, i])?;
                }
                cache(db, &m, s["archiveMedia"] == true)?;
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
    Ok(retained)
}
#[test]
fn edits_and_deletes() -> Result<()> {
    let db = Connection::open_in_memory()?;
    init(&db)?;
    use aes_gcm::KeyInit;
    crate::vault::bind(&db, aes_gcm::Aes256Gcm::new_from_slice(&[2; 32]).unwrap())?;
    db.execute("INSERT INTO archive_access VALUES(1,1)", [])?;
    cache(
        &db,
        &json!({"chat_id":1,"id":2,"can_be_saved":true,"content":{"@type":"messageText","text":"first"}}),
        false,
    )?;
    change(
        &db,
        &json!({"@type":"updateMessageContent","chat_id":1,"message_id":2,"new_content":{"@type":"messageText","text":"second"}}),
        &json!({}),
    )?;
    change(
        &db,
        &json!({"@type":"updateDeleteMessages","chat_id":1,"message_ids":[2],"is_permanent":true}),
        &json!({}),
    )?;
    for sql in [
        "SELECT count(*) FROM messages WHERE is_deleted=1 AND unseal(data) LIKE '%second%'",
        "SELECT count(*) FROM message_history WHERE unseal(data) LIKE '%first%'",
    ] {
        assert_eq!(db.query_row(sql, [], |r| r.get::<_, i64>(0))?, 1);
    }
    Ok(())
}
pub(super) fn clear(db: &Connection) -> Result<()> {
    db.execute_batch("DELETE FROM attachments;DELETE FROM media;DELETE FROM message_history;DELETE FROM messages;DELETE FROM archive_denied;UPDATE archive_boot SET rev=rev+1;")?;
    Ok(())
}
pub(super) fn timeline(db: &Connection, q: &Json) -> Result<Vec<Json>> {
    let mut skip = id(&q["offset"]).max(0);
    let mut result = vec![];
    walk_events(db, q, |row| {
        if skip > 0 {
            skip -= 1;
            return Ok(true);
        }
        result.push(row);
        Ok(result.len() < 51)
    })?;
    Ok(result)
}
fn walk_events(
    db: &Connection,
    q: &Json,
    mut visit: impl FnMut(Json) -> Result<bool>,
) -> Result<()> {
    let mut st = db.prepare(
        "SELECT chat,id,at,event,data FROM (
 SELECT chat,id,deleted_at at,'deleted' event,data,rowid seq FROM messages WHERE is_deleted=1
 UNION ALL SELECT chat,id,at,'edited',data,rowid FROM message_history)
 WHERE chat IN (SELECT chat FROM archive_access WHERE allowed=1) AND (?1=0 OR chat=?1) AND (?2='' OR event=?2)
 ORDER BY at DESC,seq DESC,event DESC",
    )?;
    let mut rows = st.query(params![
        id(&q["chat_id"]),
        q["event"].as_str().unwrap_or("")
    ])?;
    let needle = q["query"].as_str().unwrap_or("").to_lowercase();
    let mut decode = db.prepare("SELECT unseal(?1)")?;
    while let Some(row) = rows.next()? {
        if !policy::allowed_saved(db, row.get(0)?, row.get(1)?)? {
            continue;
        }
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
        if !visit(
            json!({"chat_id":row.get::<_,i64>(0)?,"id":row.get::<_,i64>(1)?,"at":row.get::<_,i64>(2)?,"event":event,"content":content}),
        )? {
            break;
        }
    }
    Ok(())
}
#[test]
fn timeline_encrypted_filters_and_clear() -> Result<()> {
    use aes_gcm::KeyInit;
    let d = tempfile::tempdir()?;
    let db = Connection::open(d.path().join("archive.sqlite"))?;
    init(&db)?;
    crate::vault::bind(&db, aes_gcm::Aes256Gcm::new_from_slice(&[5; 32]).unwrap())?;
    db.execute("INSERT INTO archive_access VALUES(-4,1)", [])?;
    cache(
        &db,
        &json!({"chat_id":-4,"id":7,"can_be_saved":true,"content":{"@type":"messageText","text":{"text":"Привет"}}}),
        false,
    )?;
    change(
        &db,
        &json!({"@type":"updateMessageContent","chat_id":-4,"message_id":7,"new_content":{"@type":"messageText","text":{"text":"private"}}}),
        &json!({}),
    )?;
    change(
        &db,
        &json!({"@type":"updateDeleteMessages","chat_id":-4,"message_ids":[7],"is_permanent":true}),
        &json!({}),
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

#[cfg(test)]
#[path = "storage/checks.rs"]
mod checks;
