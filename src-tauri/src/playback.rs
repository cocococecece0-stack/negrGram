// The asset protocol never grants access to the account database. TDLib stores
// stickers and thumbnails in *subdirectories* of that database by default.
use crate::models::{flag, id, kind, Json};
use std::{
    collections::HashMap,
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::Manager;

pub fn leaf(profile: &Path, parent: &str, sub: &str) -> Option<PathBuf> {
    let profile = profile.canonicalize().ok()?;
    let dir = profile.join(parent);
    if dir.canonicalize().ok()? != dir {
        return None;
    }
    let leaf = dir.join(sub);
    (leaf.canonicalize().ok()? == leaf && leaf.is_dir()).then_some(leaf)
}
#[derive(Default)]
pub struct Observed {
    paths: HashMap<i64, (Option<PathBuf>, bool)>,
}
pub type Registry = Mutex<Observed>;
impl Observed {
    fn file(&mut self, f: &Json, update: bool) {
        let fid = id(&f["id"]);
        if fid <= 0 || (update && !self.paths.contains_key(&fid)) {
            return;
        }
        let path = if flag(&f["local"], "is_downloading_completed") {
            f["local"]["path"]
                .as_str()
                .filter(|p| !p.is_empty())
                .map(PathBuf::from)
        } else {
            None
        };
        if update {
            self.paths.insert(fid, (path, true));
        } else {
            // Eviction removes a capability, never adds new ones. Opening a chat can restore it.
            if !self.paths.contains_key(&fid) && self.paths.len() >= 8192 {
                self.paths.clear();
            }
            let prior = self.paths.entry(fid).or_insert((None, false));
            if !prior.1 && path.is_some() {
                prior.0 = path;
            }
        }
    }
    fn item(&mut self, item: &Json) {
        let key = match kind(item) {
            "animation" => "animation",
            "sticker" => "sticker",
            "voiceNote" => "voice",
            "videoNote" | "video" => "video",
            "audio" => "audio",
            _ => return,
        };
        self.file(&item[key], false);
        self.file(&item["thumbnail"]["file"], false);
    }
    fn message(&mut self, m: &Json) {
        if !crate::storage::ordinary(m) {
            return;
        }
        let c = &m["content"];
        for key in [
            "animation",
            "sticker",
            "voice_note",
            "video",
            "video_note",
            "audio",
        ] {
            self.item(&c[key]);
        }
        for size in c["photo"]["sizes"].as_array().into_iter().flatten() {
            self.file(&size["photo"], false);
        }
    }
    pub fn observe(&mut self, v: &Json) {
        match kind(v) {
            "file" => self.file(v, true),
            "updateFile" => self.file(&v["file"], true),
            "message" => self.message(v),
            "chat" => self.message(&v["last_message"]),
            "updateNewChat" => self.message(&v["chat"]["last_message"]),
            "updateNewMessage" | "updateMessageSendSucceeded" => self.message(&v["message"]),
            "messages" | "foundMessages" | "foundChatMessages" => {
                for m in v["messages"].as_array().into_iter().flatten() {
                    self.message(m);
                }
            }
            "stickerSet" if v["@extra"]["lookup"].is_string() => {
                for item in v["stickers"].as_array().into_iter().flatten().take(256) {
                    self.item(item);
                }
            }
            "animations" | "stickers" if v["@extra"]["lookup"].is_string() => {
                for item in v[kind(v)].as_array().into_iter().flatten().take(512) {
                    self.item(item);
                }
            }
            _ => {}
        }
    }
}
#[tauri::command]
pub async fn playback_bytes(
    app: tauri::AppHandle,
    session: crate::session::Session,
    file_id: i64,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let gate = app.state::<crate::security::Guard>();
        let (profile, epoch) = {
            let g = gate.lock().unwrap();
            g.check_session(&session)?;
            (g.root.clone(), g.epoch)
        };
        let p = app
            .state::<Registry>()
            .lock()
            .unwrap()
            .paths
            .get(&file_id)
            .and_then(|(path, _)| path.clone())
            .and_then(|p| p.canonicalize().ok())
            .ok_or("Файл недоступен")?;
        let root = profile.canonicalize().map_err(|_| "Каталог недоступен")?;
        let media = root.join("media");
        let common = media
            .canonicalize()
            .is_ok_and(|actual| actual == media && p.starts_with(&actual));
        let safe = common
            || ["stickers", "thumbnails"]
                .iter()
                .any(|sub| leaf(&root, "db", sub).is_some_and(|l| p.starts_with(l)));
        if !safe {
            return Err("Файл находится вне медиакеша".into());
        }
        let f = File::open(p).map_err(|_| "Файл недоступен")?;
        const MAX: u64 = 16 * 1024 * 1024;
        let meta = f.metadata().map_err(|_| "Файл недоступен")?;
        if !meta.is_file() || meta.len() > MAX {
            return Err("Файл слишком большой".into());
        }
        let mut bytes = Vec::new();
        f.take(MAX + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "Ошибка чтения")?;
        if bytes.is_empty() || bytes.len() as u64 > MAX {
            return Err("Некорректный размер файла".into());
        }
        gate.lock().unwrap().check_epoch(&session, epoch)?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn cache_subdirectories_are_confined() {
        let temp = tempfile::tempdir().unwrap();
        let a = temp.path().join("one");
        let b = temp.path().join("two");
        for p in [&a, &b] {
            std::fs::create_dir_all(p.join("db/profile_photos")).unwrap();
        }
        let dir = leaf(&a, "db", "profile_photos").unwrap();
        assert_eq!(dir, a.canonicalize().unwrap().join("db/profile_photos"));
        assert!(!b.join("db/profile_photos/1").starts_with(&dir));
        assert!(!a.join("db/td.binlog").starts_with(&dir));
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(b.join("db/profile_photos"), a.join("db/stickers")).unwrap();
            assert!(leaf(&a, "db", "stickers").is_none());
        }
    }
    #[test]
    fn arbitrary_download_does_not_become_read_capability() {
        let mut r = Observed::default();
        let f = json!({"@type":"file","id":7,"local":{"path":"x","is_downloading_completed":true}});
        r.observe(&f);
        assert!(!r.paths.contains_key(&7));
        r.observe(&json!({"@type":"stickers","stickers":[{"@type":"sticker","sticker":f}],"@extra":{"lookup":"ui"}}));
        assert_eq!(r.paths.get(&7), Some(&(Some(PathBuf::from("x")), false)));
        r.observe(&json!({"@type":"updateFile","file":{"id":7,"local":{"is_downloading_completed":false}}}));
        assert_eq!(r.paths.get(&7), Some(&(None, true)));
        r.observe(&json!({"@type":"stickers","stickers":[{"@type":"sticker","sticker":f}],"@extra":{"lookup":"ui"}}));
        assert_eq!(r.paths.get(&7), Some(&(None, true))); // stale embedded file cannot resurrect deleted bytes
        let mut r = Observed::default();
        r.file(&json!({"@type":"file","id":7}), false);
        r.file(&f, false);
        assert_eq!(r.paths.get(&7), Some(&(Some(PathBuf::from("x")), false)));
    }
}
