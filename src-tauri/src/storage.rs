#[path = "archive_db.rs"]
mod db;
use crate::models::*;
use db::{change, clear, limits, policy, preserve, revisions::snapshot, timeline};
pub(crate) use db::{export, init, may_open_media, ordinary};
use rusqlite::{Connection, OptionalExtension};
use serde_json::json;
use std::{path::PathBuf, sync::mpsc::Receiver};
use tauri::AppHandle;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
// updateNewChat is also the initial snapshot when TDLib replays its cached
// chats after a process restart. Keep its positions (including 64-bit order
// strings); waiting for a later updateChatPosition leaves restored chats hidden.
fn chat_snapshot(m: &Json) -> Json {
    json!({"@type":"chat","id":m["id"],"title":m["title"],"positions":m["positions"],"draft_message":m["draft_message"],"type":m["type"],"has_protected_content":m["has_protected_content"],"message_auto_delete_time":m["message_auto_delete_time"],"photo":m["photo"],"last_read_outbox_message_id":m["last_read_outbox_message_id"],"notification_settings":m["notification_settings"],"unread_count":m["unread_count"],"last_message":m["last_message"]})
}
#[cfg(test)]
mod chat_restore_tests {
    use super::*;
    #[test]
    fn restored_chat_preserves_folder_positions_and_last_message() {
        let positions = json!([{"list":{"@type":"chatListMain"},"order":"9223372036854775800","is_pinned":true},
            {"list":{"@type":"chatListFolder","chat_folder_id":4},"order":"8712345678901234567","is_pinned":false}]);
        let message = json!({"@type":"message","chat_id":12,"id":123,"content":{"@type":"messageText","text":{"text":"existing chat"}}});
        let raw = json!({"id":12,"title":"Saved chat","positions":positions,"last_message":message,"draft_message":{"input_message_text":{"text":{"text":"draft"}}}});
        let snapshot = chat_snapshot(&raw);
        assert_eq!(snapshot["positions"], positions);
        assert_eq!(snapshot["last_message"], message);
        assert_eq!(snapshot["draft_message"], raw["draft_message"]);
        assert_eq!(snapshot["id"], 12);
    }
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
    if unlocked {
        let tx = db.transaction()?;
        tx.execute_batch("DELETE FROM attachments; DELETE FROM archive_access;")?;
        tx.execute(
            "INSERT OR REPLACE INTO archive_boot(id,generation) VALUES(1,?)",
            [&session.generation],
        )?;
        tx.commit()?;
        limits::apply(&db, &s)?;
    }
    session.send(app, "td", json!({"@type":"vault","ready":unlocked}))?;
    let mut chats = policy::Chats::default();
    let mut last_limits = std::time::Instant::now();
    loop {
        use std::sync::mpsc::RecvTimeoutError;
        let first = match rx.recv_timeout(std::time::Duration::from_secs(60)) {
            Ok(v) => v,
            Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => {
                if unlocked {
                    limits::apply(&db, &s)?;
                }
                continue;
            }
        };
        let t = db.transaction()?;
        let mut out = vec![];
        for mut v in std::iter::once(first).chain(rx.try_iter().take(127)) {
            let c = id(&v["chat_id"]);
            if unlocked {
                chats.observe(&t, &v)?;
                // Revocations still apply when recording was subsequently disabled.
                if (kind(&v) == "updateMessageEphemeralContent"
                    && !v["ephemeral_content"].is_null())
                    || (kind(&v) == "updateMessageContent"
                        && (v["new_content"]["is_secret"] == true
                            || kind(&v["new_content"]).starts_with("messageExpired")))
                {
                    policy::deny_existing(&t, c, id(&v["message_id"]))?;
                }
                for m in [
                    &v,
                    &v["message"],
                    &v["last_message"],
                    &v["chat"]["last_message"],
                ]
                .into_iter()
                .chain(v["messages"].as_array().into_iter().flatten())
                {
                    if policy::restricted(m) && id(&m["chat_id"]) != 0 && id(&m["id"]) > 0 {
                        policy::deny_existing(&t, id(&m["chat_id"]), id(&m["id"]))?;
                    }
                }
            }
            let enabled = |c: i64| {
                unlocked
                    && flag(&s, "archive")
                    && chats.can(c, flag(&s, "personal"))
                    && !crate::privacy_settings::except(s["except"].as_str(), c)
            };
            match kind(&v) {
                "workspaceVault" => {
                    if !unlocked {
                        session.failure(app, "Workspace vault locked")?;
                        continue;
                    }
                    match crate::workspace_vault::apply(&t, &v) {
                        Ok(snapshot) => v = snapshot,
                        Err(e) => {
                            session.failure(app, e.to_string())?;
                            continue;
                        }
                    }
                }
                "settings" => {
                    let new = v["value"].clone();
                    if unlocked
                        && (new["archiveDays"] != s["archiveDays"]
                            || new["archiveMB"] != s["archiveMB"])
                    {
                        limits::apply(&t, &new)?;
                    }
                    s = new;
                    if let Err(e) = save(&root, &s) {
                        session.failure(app, e.to_string())?;
                    }
                    continue;
                }
                "updateFile"
                    if unlocked
                        && flag(&s, "archiveMedia")
                        && flag(&v["file"]["local"], "is_downloading_completed") =>
                {
                    preserve(&t, &v["file"], enabled)?
                }
                "clear" | "timeline" if !unlocked => {
                    session.failure(app, "Архив заблокирован")?;
                    continue;
                }
                "clear" => clear(&t)?,
                "timeline" => v["items"] = json!(timeline(&t, &v)?),
                "archive" | "history" => {
                    if !unlocked
                        || !chats.can(c, false)
                        || (kind(&v) == "history"
                            && !policy::allowed_saved(&t, c, id(&v["message_id"]))?)
                    {
                        v["items"] = json!([]);
                        out.push(v);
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
                        let item = serde_json::from_str::<Json>(&row?)?;
                        if kind(&v) == "history"
                            || (ordinary(&item) && policy::allowed_saved(&t, c, id(&item["id"]))?)
                        {
                            a.push(item);
                        }
                    }
                    if kind(&v) == "history" {
                        let mut after = t
                            .query_row(
                                "SELECT unseal(data) FROM messages WHERE chat=? AND id=?",
                                [c, id(&v["message_id"])],
                                |r| r.get::<_, String>(0),
                            )
                            .optional()?
                            .and_then(|v| serde_json::from_str::<Json>(&v).ok())
                            .map(|m| m["content"].clone());
                        for version in &mut a {
                            let before = version["content"].clone();
                            if let Some(next) = after {
                                version["after"] = next;
                            }
                            after = Some(before);
                        }
                    }
                    v["items"] = json!(a);
                }
                "updateNewChat" => {
                    let m = &v["chat"];
                    let chat = id(&m["id"]);
                    if enabled(chat) && id(&m["last_message"]["chat_id"]) == chat {
                        snapshot(
                            &t,
                            &m["last_message"],
                            flag(&s, "archiveMedia"),
                            s["archiveAntiEdit"] != false,
                        )?;
                    }
                    v = chat_snapshot(m);
                }
                "messages" | "foundChatMessages" | "foundMessages" => {
                    for m in v["messages"].as_array().into_iter().flatten() {
                        if enabled(id(&m["chat_id"])) {
                            snapshot(
                                &t,
                                m,
                                flag(&s, "archiveMedia"),
                                s["archiveAntiEdit"] != false,
                            )?
                        }
                    }
                }
                "updateNewMessage" | "updateMessageSendSucceeded" | "updateChatLastMessage" => {
                    for m in [&v["message"], &v["last_message"]] {
                        if enabled(id(&m["chat_id"])) {
                            snapshot(
                                &t,
                                m,
                                flag(&s, "archiveMedia"),
                                s["archiveAntiEdit"] != false,
                            )?
                        }
                    }
                }
                "updateDeleteMessages" | "updateMessageContent" | "updateMessageEdited" => {
                    if enabled(c) {
                        let ids = change(&t, &v, &s)?;
                        if !ids.is_empty() {
                            let mut st=t.prepare("SELECT json_set(unseal(data),'$.deleted_at',deleted_at,'$.saved',EXISTS(SELECT 1 FROM media x WHERE x.chat=m.chat AND x.id=m.id)) FROM messages m WHERE chat=? AND id=? AND is_deleted=1")?;
                            let mut copies = vec![];
                            for i in ids {
                                let raw: String = st.query_row([c, i], |r| r.get(0))?;
                                copies.push(serde_json::from_str::<Json>(&raw)?);
                            }
                            v["retained_messages"] = json!(copies);
                        }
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
                    let usernames = u["usernames"].clone();
                    v = json!({"@type":"user","id":u["id"],"first_name":u["first_name"],"last_name":u["last_name"],"profile_photo":u["profile_photo"],"status":u["status"],"type":u["type"],"verification_status":u["verification_status"],"is_verified":u["is_verified"],"@extra":v["@extra"]});
                    if v["@extra"]["lookup"].is_string() {
                        v["usernames"] = usernames;
                    }
                }
                _ => (),
            }
            out.push(v)
        }
        if last_limits.elapsed() >= std::time::Duration::from_secs(60) && unlocked {
            limits::apply(&t, &s)?;
            last_limits = std::time::Instant::now();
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
