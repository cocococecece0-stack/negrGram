// Shapes match the InputMessageContent constructors shipped with prebuilt-tdlib.
// No renderer-provided path ever enters these builders.
use crate::models::{id, kind, Json};
use serde_json::json;
use std::collections::{HashMap, HashSet};

pub fn valid_caption(value: &Json) -> bool {
    value.is_null()
        || value
            .as_str()
            .is_some_and(|s| s.encode_utf16().count() <= 1024)
}
pub fn local(path: &std::path::Path, photo: bool) -> Json {
    local_with_caption(path, photo, "")
}
pub fn local_with_caption(path: &std::path::Path, photo: bool, caption: &str) -> Json {
    let file = json!({"@type":"inputFileLocal","path":path});
    if photo {
        json!({"@type":"inputMessagePhoto","photo":{"@type":"inputPhoto","photo":file}, "caption":{"@type":"formattedText","text":caption,"entities":[]}})
    } else {
        json!({"@type":"inputMessageDocument","document":{"@type":"inputDocument","document":file,"disable_content_type_detection":true}, "caption":{"@type":"formattedText","text":caption,"entities":[]}})
    }
}

pub const MAX_BYTES: usize = 16 * 1024 * 1024;
pub fn safe_name(s: &str) -> bool {
    let lower = s.to_ascii_lowercase();
    let stem = lower.split('.').next().unwrap_or("");
    !s.trim().is_empty()
        && s.len() <= 160
        && !s.starts_with('.')
        && !s.ends_with([' ', '.'])
        && !s
            .chars()
            .any(|c| c.is_control() || "/\\:*?\"<>|".contains(c))
        && !matches!(
            stem,
            "con" | "prn" | "aux" | "nul" | "clock$" | "conin$" | "conout$"
        )
        && !((stem.starts_with("com") || stem.starts_with("lpt")) && stem.chars().count() == 4)
        && !lower.starts_with("td.binlog")
        && !lower.starts_with("td.sqlite")
        && !lower.ends_with(".session")
        && !lower.ends_with(".session-journal")
        && lower != "key_datas"
}
pub fn image_format(data: &[u8]) -> Option<&'static str> {
    if data.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if data.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") {
        Some("webp")
    } else {
        None
    }
}

// TDLib's local message IDs are scoped to a chat. A temp upload must remain
// alive until that exact message is acknowledged; two different chats can
// have the same local ID, and request serials are not message IDs.
pub struct StagedUploads<T> {
    pending: HashMap<i64, T>,
    sending: HashMap<(i64, i64), T>,
}
impl<T> Default for StagedUploads<T> {
    fn default() -> Self {
        Self {
            pending: HashMap::new(),
            sending: HashMap::new(),
        }
    }
}
impl<T> StagedUploads<T> {
    pub fn full(&self) -> bool {
        self.pending.len() + self.sending.len() >= 32
    }
    pub fn add(&mut self, serial: i64, file: T) {
        self.pending.insert(serial, file);
    }
    pub fn observe(&mut self, v: &Json) {
        if let Some(serial) = v["@extra"]["voice"].as_i64() {
            if let Some(file) = self.pending.remove(&serial) {
                if kind(v) == "message" && !v["sending_state"].is_null() {
                    self.sending.insert((id(&v["chat_id"]), id(&v["id"])), file);
                }
            }
        }
        if matches!(
            kind(v),
            "updateMessageSendSucceeded" | "updateMessageSendFailed"
        ) {
            self.sending
                .remove(&(id(&v["message"]["chat_id"]), id(&v["old_message_id"])));
        }
    }
}
#[derive(Default)]
pub struct Shelf {
    stickers: HashSet<i64>,
    animations: HashSet<i64>,
    packs: HashSet<String>,
    packed: HashMap<String, HashSet<i64>>,
}
impl Shelf {
    pub fn observe(&mut self, v: &Json) {
        if kind(v) == "stickerSets" {
            self.packs = v["sets"]
                .as_array()
                .into_iter()
                .flatten()
                .take(128)
                .filter_map(|x| x["id"].as_str().map(str::to_owned))
                .collect();
            self.packed.retain(|k, _| self.packs.contains(k));
            return;
        }
        if kind(v) == "stickerSet" {
            if let Some(id) = v["id"].as_str().filter(|s| self.packs.contains(*s)) {
                let ids = v["stickers"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .take(256)
                    .map(|x| crate::models::id(&x["sticker"]["id"]))
                    .filter(|i| *i > 0)
                    .collect();
                self.packed.insert(id.to_owned(), ids);
            }
            return;
        }
        let (items, field, set) = match kind(v) {
            "stickers" => ("stickers", "sticker", &mut self.stickers),
            "animations" => ("animations", "animation", &mut self.animations),
            _ => return,
        };
        let Some(a) = v[items].as_array() else { return };
        set.clear();
        set.extend(
            a.iter()
                .take(512)
                .map(|obj| id(&obj[field]["id"]))
                .filter(|i| *i > 0),
        );
    }
    pub fn has_pack(&self, key: &str) -> bool {
        self.packs.contains(key)
    }
    pub fn content(&self, k: &str, file: i64) -> Option<Json> {
        let f = json!({"@type":"inputFileId","id":file});
        match k {
            "sticker"
                if self.stickers.contains(&file)
                    || self.packed.values().any(|set| set.contains(&file)) =>
            {
                Some(
                    json!({"@type":"inputMessageSticker","sticker":{"@type":"inputSticker","sticker":f}}),
                )
            }
            "animation" if self.animations.contains(&file) => Some(
                json!({"@type":"inputMessageAnimation","animation":{"@type":"inputAnimation","animation":f}}),
            ),
            _ => None,
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn staged_uploads_keep_files_scoped_to_chat_even_with_identical_message_id() {
        let mut files = StagedUploads::default();
        files.add(1, "a.png");
        files.add(2, "b.png");
        for (seq, chat) in [(1, 12), (2, 13)] {
            files.observe(&json!({"@type":"message","id":111,"chat_id":chat,"sending_state":{"@type":"messageSendingStatePending"},"@extra":{"voice":seq}}));
        }
        assert_eq!(files.sending.len(), 2);
        files.observe(&json!({"@type":"updateMessageSendSucceeded","old_message_id":111,"message":{"chat_id":12}}));
        assert_eq!(files.sending.get(&(13, 111)), Some(&"b.png"));
        files.observe(&json!({"@type":"updateMessageSendFailed","old_message_id":111,"message":{"chat_id":13}}));
        assert!(files.sending.is_empty());
        assert!(files.pending.is_empty());
    }
    #[test]
    fn caption_counts_utf16_units_and_is_included_in_the_same_message() {
        assert!(valid_caption(&json!(null)));
        assert!(valid_caption(&json!("😀".repeat(512))));
        assert!(!valid_caption(&json!("😀".repeat(513))));
        assert!(!valid_caption(&json!({"text":"renderer object"})));
        for photo in [true, false] {
            let v = local_with_caption(std::path::Path::new("fixture.png"), photo, "Подпись 📸");
            assert_eq!(
                v["caption"],
                json!({"@type":"formattedText","text":"Подпись 📸","entities":[]})
            );
        }
    }
    #[test]
    fn picked_attachments_match_tdlib_schema() {
        let p = std::path::Path::new("test.png");
        for (photo, k, inner) in [
            (true, "photo", "inputPhoto"),
            (false, "document", "inputDocument"),
        ] {
            let v = local(p, photo);
            assert_eq!(v[k]["@type"], inner);
            assert_eq!(v[k][k]["@type"], "inputFileLocal");
        }
    }
    #[test]
    fn caption_is_unicode_bounded_and_sent_in_the_same_message() {
        let p = std::path::Path::new("photo.png");
        let content = local_with_caption(p, true, "Привет 📸");
        assert_eq!(content["caption"]["text"], "Привет 📸");
        assert!(valid_caption(&json!("📸".repeat(512))));
        assert!(!valid_caption(&json!("📸".repeat(513))));
        assert!(!valid_caption(&json!({"text":"not accepted"})));
    }
    #[test]
    fn stage_only_named_bytes_not_paths() {
        for bad in [
            "../x",
            "C:\\a",
            "name.",
            "CON.txt",
            "photo:stream",
            "a.session",
            "тест/фото",
        ] {
            assert!(!safe_name(bad), "{bad}");
        }
        assert!(safe_name("Фото 25 декабря.png"));
        assert_eq!(image_format(b"not a png"), None);
    }
    #[test]
    fn shelves_are_native_session_scoped_and_typed() {
        let mut shelf = Shelf::default();
        shelf.observe(&json!({"@type":"stickers","stickers":[{"sticker":{"id":15}}]}));
        assert!(shelf.content("animation", 15).is_none());
        assert!(shelf.content("sticker", 16).is_none());
        assert_eq!(
            shelf.content("sticker", 15).unwrap()["sticker"]["sticker"]["id"],
            15
        );
        assert!(Shelf::default().content("sticker", 15).is_none());
    }
}
