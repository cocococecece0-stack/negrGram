//! Chat eligibility is refreshed from TDLib each boot; an unknown chat is not a cloud chat.
use super::{id, kind, params, Connection, Json, Result};
use rusqlite::OptionalExtension;
#[derive(Default)]
pub(crate) struct Chats(std::collections::HashMap<i64, (bool, bool, bool, bool)>);
impl Chats {
    pub(crate) fn observe(&mut self, db: &Connection, v: &Json) -> Result<()> {
        let c = if kind(v) == "updateNewChat" {
            &v["chat"]
        } else {
            v
        };
        let chat = if matches!(kind(v), "chat" | "updateNewChat") {
            id(&c["id"])
        } else {
            id(&v["chat_id"])
        };
        if chat == 0 {
            return Ok(());
        }
        match kind(v) {
            "chat" | "updateNewChat" => {
                let t = kind(&c["type"]);
                let cloud = matches!(
                    t,
                    "chatTypePrivate" | "chatTypeBasicGroup" | "chatTypeSupergroup"
                );
                self.0.insert(
                    chat,
                    (
                        cloud,
                        t == "chatTypePrivate",
                        c["has_protected_content"] != false,
                        c["message_auto_delete_time"].as_i64().unwrap_or(-1) != 0,
                    ),
                );
            }
            "updateChatHasProtectedContent" | "updateChatMessageAutoDeleteTime" => {
                if let Some(state) = self.0.get_mut(&chat) {
                    if kind(v) == "updateChatHasProtectedContent" {
                        state.2 = v["has_protected_content"] != false;
                    } else {
                        state.3 = v["message_auto_delete_time"].as_i64().unwrap_or(-1) != 0;
                    }
                }
            }
            _ => return Ok(()),
        }
        db.execute("INSERT INTO archive_access(chat,allowed) VALUES(?,?) ON CONFLICT(chat) DO UPDATE SET allowed=excluded.allowed WHERE allowed!=excluded.allowed",params![chat,self.can(chat,false)])?;
        Ok(())
    }
    pub(crate) fn can(&self, c: i64, personal: bool) -> bool {
        self.0.get(&c).is_some_and(|(cloud, dm, protected, timer)| {
            *cloud && (!personal || *dm) && !*protected && !*timer
        })
    }
}
pub(crate) fn restricted(m: &Json) -> bool {
    m["can_be_saved"] == false
        || !m["ephemeral_content"].is_null()
        || !m["receiver_id"].is_null()
        || id(&m["ephemeral_message_id"]) != 0
        || m["is_content_secret"] == true
        || m["content"]["is_secret"] == true
        || !m["self_destruct_type"].is_null()
        || [
            "auto_delete_in",
            "self_destruct_in",
            "ttl",
            "ttl_expires_in",
        ]
        .iter()
        .any(|k| m[*k].as_f64().unwrap_or(0.) != 0.)
}
pub(crate) fn ordinary(m: &Json) -> bool {
    let c = &m["content"];
    m.is_object()
        && id(&m["chat_id"]) != 0
        && id(&m["id"]) > 0
        && m["can_be_saved"] == true
        && !restricted(m)
        && m["sending_state"].is_null()
        && m["scheduling_state"].is_null()
        && matches!(
            kind(c),
            "messageText"
                | "messagePhoto"
                | "messageVideo"
                | "messageVideoNote"
                | "messageVoiceNote"
                | "messageAnimation"
                | "messageAudio"
                | "messageDocument"
                | "messageSticker"
                | "messagePoll"
        )
}
pub(crate) fn copied(m: &Json) -> Json {
    // Copy only the cloud message itself, never TDLib's nested reply preview,
    // message reference, forward context, or auxiliary private client metadata.
    let mut out = serde_json::Map::new();
    for k in [
        "@type",
        "chat_id",
        "id",
        "can_be_saved",
        "date",
        "edit_date",
        "sender_id",
        "is_outgoing",
        "content",
    ] {
        if let Some(v) = m.get(k) {
            out.insert(k.to_string(), v.clone());
        }
    }
    Json::Object(out)
}
pub(crate) fn allowed_saved(db: &Connection, c: i64, i: i64) -> Result<bool> {
    let data=db.query_row("SELECT unseal(m.data) FROM messages m JOIN archive_access a ON a.chat=m.chat AND a.allowed=1 WHERE m.chat=? AND m.id=? AND NOT EXISTS(SELECT 1 FROM archive_denied d WHERE d.chat=m.chat AND d.id=m.id)", [c,i],|r|r.get::<_,String>(0)).optional()?;
    Ok(data
        .and_then(|s| serde_json::from_str::<Json>(&s).ok())
        .is_some_and(|m| ordinary(&m)))
}

pub(crate) fn deny_existing(db: &Connection, c: i64, i: i64) -> Result<()> {
    db.execute(
        "INSERT OR IGNORE INTO archive_denied SELECT chat,id FROM messages WHERE chat=? AND id=?",
        [c, i],
    )?;
    // Only an explicit per-message TDLib restriction invalidates its saved data.
    // The SQLite trigger removes all of its versions, preserved media and refs.
    db.execute("DELETE FROM messages WHERE chat=? AND id=?", [c, i])?;
    Ok(())
}
