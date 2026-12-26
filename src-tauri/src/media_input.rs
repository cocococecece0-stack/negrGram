// Shapes match the InputMessageContent constructors shipped with prebuilt-tdlib.
// No renderer-provided path ever enters these builders.
use crate::models::{id, kind, Json};
use serde_json::json;
use std::collections::{HashMap, HashSet};

pub fn local(path: &std::path::Path, photo: bool) -> Json {
    let file = json!({"@type":"inputFileLocal","path":path});
    if photo {
        json!({"@type":"inputMessagePhoto","photo":{"@type":"inputPhoto","photo":file}, "caption":{"@type":"formattedText","text":"","entities":[]}})
    } else {
        json!({"@type":"inputMessageDocument","document":{"@type":"inputDocument","document":file,"disable_content_type_detection":true}, "caption":{"@type":"formattedText","text":"","entities":[]}})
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
