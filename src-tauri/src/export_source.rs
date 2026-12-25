// Media exports are capabilities derived from TDLib messages, not paths the
// WebView supplies. Protected/unknown chats and time-limited content fail closed.
use crate::models::{id, kind, Json};
use std::{collections::HashMap, path::PathBuf, sync::Mutex};
pub type Registry = Mutex<Sources>;
#[derive(Default)]
pub struct Sources {
    chats: HashMap<i64, (bool, bool, bool)>,
    messages: HashMap<(i64, i64), i64>,
    files: HashMap<i64, Option<PathBuf>>,
}
impl Sources {
    pub fn chat(&self, c: i64) -> bool {
        self.chats.get(&c) == Some(&(true, true, true))
    }
    pub fn source(&self, c: i64, m: i64) -> Option<PathBuf> {
        if !self.chat(c) {
            return None;
        }
        self.files.get(self.messages.get(&(c, m))?)?.clone()
    }
    fn message(&mut self, m: &Json) {
        let key = (id(&m["chat_id"]), id(&m["id"]));
        self.messages.remove(&key);
        if !self.chat(key.0) || !crate::storage::ordinary(m) {
            return;
        }
        let c = &m["content"];
        let f = match kind(c) {
            "messagePhoto" => &c["photo"]["sizes"]
                .as_array()
                .and_then(|a| a.last())
                .unwrap_or(&Json::Null)["photo"],
            "messageVideo" => &c["video"]["video"],
            _ => return,
        };
        let file = id(&f["id"]);
        if file <= 0 {
            return;
        }
        // Eviction can only revoke an export. Reopening/reloading restores it.
        if self.messages.len() >= 16_384 || self.files.len() >= 16_384 {
            self.messages.clear();
            self.files.clear();
        }
        self.messages.insert(key, file);
        self.files.entry(file).or_insert_with(|| local(f));
    }
    pub fn observe(&mut self, v: &Json) {
        match kind(v) {
            "chat" | "updateNewChat" => {
                let c = if kind(v) == "chat" { v } else { &v["chat"] };
                self.chats.insert(
                    id(&c["id"]),
                    (
                        matches!(
                            kind(&c["type"]),
                            "chatTypePrivate" | "chatTypeBasicGroup" | "chatTypeSupergroup"
                        ),
                        c["has_protected_content"] == false,
                        c["message_auto_delete_time"] == 0,
                    ),
                );
                self.message(&c["last_message"]);
            }
            "updateChatHasProtectedContent" | "updateChatMessageAutoDeleteTime" => {
                let c = id(&v["chat_id"]);
                if let Some(c) = self.chats.get_mut(&c) {
                    if kind(v) == "updateChatHasProtectedContent" {
                        c.1 = v["has_protected_content"] == false
                    } else {
                        c.2 = v["message_auto_delete_time"] == 0
                    }
                }
                if !self.chat(c) {
                    self.messages.retain(|(k, _), _| *k != c);
                }
            }
            "updateDeleteMessages" => {
                if let Some(ids) = v["message_ids"].as_array() {
                    for m in ids {
                        self.messages.remove(&(id(&v["chat_id"]), id(m)));
                    }
                }
            }
            "updateMessageContent"
            | "updateMessageContentOpened"
            | "updateMessageEphemeralContent" => {
                self.messages
                    .remove(&(id(&v["chat_id"]), id(&v["message_id"])));
            }
            "updateFile" | "file" => {
                let f = if kind(v) == "file" { v } else { &v["file"] };
                if let Some(path) = self.files.get_mut(&id(&f["id"])) {
                    *path = local(f);
                }
            }
            "message" => self.message(v),
            "updateNewMessage" | "updateMessageSendSucceeded" => self.message(&v["message"]),
            "updateChatLastMessage" => self.message(&v["last_message"]),
            "messages" | "foundChatMessages" | "foundMessages" => {
                if let Some(ms) = v["messages"].as_array() {
                    for m in ms {
                        self.message(m);
                    }
                }
            }
            _ => {}
        }
    }
}
fn local(f: &Json) -> Option<PathBuf> {
    if f["local"]["is_downloading_completed"] != true {
        return None;
    }
    f["local"]["path"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
}

#[test]
fn protected_messages_never_acquire_a_file_capability() {
    use serde_json::json;
    let mut src = Sources::default();
    let c = json!({"@type":"chat","id":5,"type":{"@type":"chatTypePrivate"},"has_protected_content":false,"message_auto_delete_time":0});
    let mut m = json!({"@type":"message","id":9,"chat_id":5,"can_be_saved":true,"content":{"@type":"messagePhoto","photo":{"sizes":[{"photo":{"id":7,"local":{"is_downloading_completed":false}}}]}}});
    src.observe(&m);
    assert!(src.source(5, 9).is_none());
    src.observe(&c);
    src.observe(&m);
    assert!(src.source(5, 9).is_none());
    src.observe(&json!({"@type":"updateFile","file":{"id":7,"local":{"is_downloading_completed":true,"path":"/cache/photo"}}}));
    assert_eq!(src.source(5, 9), Some("/cache/photo".into()));
    src.observe(&json!({"@type":"updateMessageEphemeralContent","chat_id":5,"message_id":9}));
    assert!(src.source(5, 9).is_none());
    m["ephemeral_content"] = json!({"@type":"messageText"});
    src.observe(&m);
    assert!(src.source(5, 9).is_none());
    src.observe(
        &json!({"@type":"updateChatHasProtectedContent","chat_id":5,"has_protected_content":true}),
    );
    assert!(!src.chat(5));
}
