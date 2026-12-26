//! Per-native-session avatar downloads and a path-free IPC fallback.
//! Only file IDs observed in TDLib chat/user photos are eligible for the
//! fallback. Files from messages or supplied paths are not a read capability.
use crate::models::{flag, id, kind, Json};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::json;
use std::{
    collections::HashMap,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};

const MAX_AVATAR: u64 = 5 * 1024 * 1024;
const RETRY_DELAY: Duration = Duration::from_secs(15);
const MAX_ATTEMPTS: u8 = 3;

#[derive(Default)]
struct Entry {
    wanted: bool,
    can_download: bool,
    downloading: bool,
    path: Option<PathBuf>,
    attempts: u8,
    retry_after: Option<Instant>,
    has_file_update: bool,
}

#[derive(Default)]
pub struct Files {
    entries: HashMap<i64, Entry>,
    fallbacks: HashMap<i64, i64>,
}
pub type Registry = Mutex<Files>;

fn usable(file: &Json) -> bool {
    id(&file["id"]) > 0
        && (flag(&file["local"], "can_be_downloaded")
            || flag(&file["local"], "is_downloading_active")
            || flag(&file["local"], "is_downloading_completed"))
}

impl Files {
    fn note_file(&mut self, file: &Json, authoritative: bool, now: Instant) {
        let file_id = id(&file["id"]);
        if file_id <= 0 {
            return;
        }
        let entry = if authoritative {
            // Ordinary message files must never become avatar capabilities.
            let Some(entry) = self.entries.get_mut(&file_id) else {
                return;
            };
            entry
        } else {
            self.entries.entry(file_id).or_default()
        };
        let local = &file["local"];
        if !authoritative && entry.has_file_update {
            // Chat/user objects can lag behind a more recent updateFile.
            return;
        }
        entry.has_file_update |= authoritative;
        if flag(local, "is_downloading_completed") {
            let path = local["path"]
                .as_str()
                .filter(|s| !s.is_empty())
                .map(PathBuf::from);
            if authoritative || entry.path.is_none() {
                entry.path = path;
            }
            entry.downloading = false;
            entry.attempts = 0;
            entry.retry_after = None;
        } else if authoritative {
            // A file can be deleted or a pending transfer can be stopped.
            // Unlike embedded photo snapshots, authoritative updates may
            // invalidate a previously-completed path.
            if entry.path.take().is_some() {
                entry.attempts = 0;
            }
            if entry.downloading && !flag(local, "is_downloading_active") {
                entry.retry_after = Some(now + RETRY_DELAY);
            }
            entry.downloading = flag(local, "is_downloading_active");
        } else if flag(local, "is_downloading_active") && entry.path.is_none() {
            entry.downloading = true;
        }
        entry.can_download = flag(local, "can_be_downloaded");
    }

    fn photo(&mut self, photo: &Json, now: Instant) {
        for file in [&photo["small"], &photo["big"]] {
            self.note_file(file, false, now);
        }
        let small = &photo["small"];
        let big = &photo["big"];
        let small_id = id(&small["id"]);
        let big_id = id(&big["id"]);
        if usable(small) && usable(big) && small_id != big_id {
            self.fallbacks.insert(small_id, big_id);
        }
        // A downloaded variant costs no additional bandwidth; otherwise
        // prefer TDLib's 160x160 thumbnail and only download the larger
        // variant when the preferred one is unavailable.
        let preferred = [small_id, big_id]
            .into_iter()
            .find(|id| self.entries.get(id).is_some_and(|e| e.path.is_some()))
            .or_else(|| {
                [small, big]
                    .into_iter()
                    .find(|file| usable(file))
                    .map(|f| id(&f["id"]))
            });
        if let Some(file_id) = preferred {
            self.entries.get_mut(&file_id).unwrap().wanted = true;
        }
    }

    pub fn observe(&mut self, v: &Json, now: Instant) {
        match kind(v) {
            "updateNewChat" => self.photo(&v["chat"]["photo"], now),
            "chat" => self.photo(&v["photo"], now),
            "updateChatPhoto" => self.photo(&v["photo"], now),
            "updateUser" => self.photo(&v["user"]["profile_photo"], now),
            "user" => self.photo(&v["profile_photo"], now),
            "updateFile" => self.note_file(&v["file"], true, now),
            "file" => self.note_file(v, true, now),
            _ => {}
        }
    }

    // One async download for each distinct observed avatar file ID; use
    // lower priority than downloads initiated by the user.
    pub fn pending(&mut self, now: Instant) -> Vec<Json> {
        for (&small, &big) in &self.fallbacks {
            if self.entries.get(&small).is_some_and(|e| {
                e.wanted
                    && e.path.is_none()
                    && !e.downloading
                    && (!e.can_download || e.attempts >= MAX_ATTEMPTS)
            }) {
                if let Some(e) = self.entries.get_mut(&big) {
                    e.wanted = true;
                }
            }
        }
        self.entries
            .iter_mut()
            .filter_map(|(&file_id, entry)| {
                if !entry.wanted
                    || !entry.can_download
                    || entry.downloading
                    || entry.path.is_some()
                    || entry.attempts >= MAX_ATTEMPTS
                    || entry.retry_after.is_some_and(|t| t > now)
                {
                    return None;
                }
                entry.attempts += 1;
                entry.downloading = true;
                Some(json!({
                    "@type":"downloadFile","file_id":file_id,"priority":5,
                    "synchronous":false,"@extra":{"avatarDownload":file_id}
                }))
            })
            .collect()
    }

    // If a manual media request is also for an avatar, use the same download
    // state rather than issuing a concurrent duplicate.
    pub fn manual(&mut self, q: &Json) -> bool {
        let Some(entry) = self.entries.get_mut(&id(&q["file_id"])) else {
            return false;
        };
        if entry.path.is_some() {
            // A regular media component may need a fresh authoritative file
            // response after its bounded JS cache evicted the previous path.
            return false;
        }
        entry.wanted = true;
        if !entry.downloading {
            // The regular scheduler can retry an unsuccessful transfer.
            entry.attempts = 0;
            entry.retry_after = None;
        }
        true
    }

    pub fn failed(&mut self, file_id: i64, now: Instant) {
        if let Some(entry) = self.entries.get_mut(&file_id) {
            entry.downloading = false;
            entry.retry_after = Some(now + RETRY_DELAY);
        }
    }

    fn path(&self, file_id: i64) -> Option<PathBuf> {
        self.entries.get(&file_id)?.path.clone()
    }
}

// Resolve the application-owned profile directories without permitting an
// account's media directory to be a symlink to another profile or anywhere
// else. Canonicalize the base (macOS may alias user home paths).
pub fn media_root(base: &Path, slot: u8) -> std::io::Result<PathBuf> {
    let base = base.canonicalize()?;
    let profile = crate::account_slots::current(&base, slot).map_err(std::io::Error::other)?;
    std::fs::create_dir_all(&profile)?;
    if profile.canonicalize()? != profile {
        return Err(std::io::ErrorKind::PermissionDenied.into());
    }
    let expected = profile.join("media");
    std::fs::create_dir_all(&expected)?;
    let actual = expected.canonicalize()?;
    if actual != expected || !actual.is_dir() {
        return Err(std::io::ErrorKind::PermissionDenied.into());
    }
    Ok(actual)
}

fn image_data(root: &Path, path: &Path) -> Option<String> {
    let path = path.canonicalize().ok()?;
    if !path.starts_with(root) || !path.is_file() {
        return None;
    }
    let file = std::fs::File::open(path).ok()?;
    let metadata = file.metadata().ok()?;
    if !metadata.is_file() || metadata.len() > MAX_AVATAR {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(MAX_AVATAR + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > MAX_AVATAR {
        return None;
    }
    let mime = if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "image/jpeg"
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "image/webp"
    } else {
        return None;
    };
    Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

#[tauri::command]
pub async fn avatar_data(
    app: tauri::AppHandle,
    session: crate::session::Session,
    file_id: i64,
) -> Result<Option<String>, String> {
    use tauri::Manager;
    // A small bounded read, but keep disk I/O off the UI event loop.
    tauri::async_runtime::spawn_blocking(move || {
        let gate = app.state::<crate::security::Guard>();
        let g = gate.lock().unwrap();
        g.check()?;
        if !g.accepts(&session) {
            return Err("Сеанс аккаунта сменился".into());
        }
        let registry = app.state::<Registry>();
        let Some(path) = registry.lock().unwrap().path(file_id) else {
            return Ok(None);
        };
        // g stays locked throughout the read. The frontend also rejects
        // stale session results if switching occurs afterward.
        let base = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
        let root = media_root(&base, session.slot).map_err(|e| e.to_string())?;
        // TDLib classifies profile photos as Secure: with a separate files_directory
        // the default home is db/profile_photos, not media. Never scope the entire db.
        Ok(image_data(&root, &path).or_else(|| {
            let leaf = crate::playback::leaf(&g.root, "db", "profile_photos")?;
            image_data(&leaf, &path)
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn file(file_id: i64, active: bool, complete: bool, path: &str) -> Json {
        json!({"@type":"file","id":file_id,"local":{
            "path":path,"can_be_downloaded":true,
            "is_downloading_active":active,"is_downloading_completed":complete
        }})
    }

    #[test]
    fn secure_avatar_cache_inside_db_is_readable_without_opening_db_or_another_slot() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("one");
        let other = tmp.path().join("two");
        for p in [&root, &other] {
            std::fs::create_dir_all(p.join("db/profile_photos")).unwrap();
        }
        for p in [
            root.join("db/profile_photos/7.jpg"),
            root.join("db/td.binlog"),
            other.join("db/profile_photos/7.jpg"),
        ] {
            std::fs::write(&p, [0xff, 0xd8, 0xff, 0x00]).unwrap();
        }
        let leaf = crate::playback::leaf(&root, "db", "profile_photos").unwrap();
        assert!(image_data(&leaf, &root.join("db/profile_photos/7.jpg")).is_some());
        assert!(image_data(&leaf, &root.join("db/td.binlog")).is_none());
        assert!(image_data(&leaf, &other.join("db/profile_photos/7.jpg")).is_none());
    }
    #[test]
    fn chat_and_user_photo_updates_share_download_and_prefer_small() {
        let mut f = Files::default();
        let now = Instant::now();
        let photo = json!({"small":file(1,false,false,""),"big":file(2,false,false,"")});
        let v = json!({"@type":"updateNewChat","chat":{"photo":photo}});
        f.observe(&v, now);
        f.observe(
            &json!({"@type":"updateUser","user":{"profile_photo":photo}}),
            now,
        );
        let pending = f.pending(now);
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0]["file_id"], 1);
        assert!(f.pending(now).is_empty());
        assert!(f.manual(&json!({"file_id":1})));
        f.observe(&v, now);
        assert!(f.pending(now).is_empty());
        f.observe(
            &json!({"@type":"updateFile","file":file(1,false,true,"first.jpg")}),
            now,
        );
        assert_eq!(f.path(1), Some(PathBuf::from("first.jpg")));
        f.observe(&v, now); // stale nested photo is not an authoritative deletion
        assert_eq!(f.path(1), Some(PathBuf::from("first.jpg")));
        assert!(f.pending(now).is_empty());
    }

    #[test]
    fn fallback_big_retry_and_session_local_invalidation() {
        let mut f = Files::default();
        let now = Instant::now();
        f.observe(
            &json!({"@type":"user","profile_photo":{"big":file(8,false,false,"")}}),
            now,
        );
        assert_eq!(f.pending(now)[0]["file_id"], 8);
        f.failed(8, now);
        assert!(f.pending(now).is_empty());
        let later = now + RETRY_DELAY;
        assert_eq!(f.pending(later)[0]["file_id"], 8);
        f.observe(&file(8, false, true, "done.png"), later);
        assert!(f.path(8).is_some());
        assert!(Files::default().path(8).is_none()); // same id, new account
        f.observe(&file(8, false, false, ""), later);
        assert!(f.path(8).is_none());
        f.observe(
            &json!({"@type":"user","profile_photo":{"big":file(8,false,true,"done.png")}}),
            later,
        );
        assert!(f.path(8).is_none()); // stale embedded path cannot resurrect a deleted file
        f.observe(&file(999, false, true, "arbitrary.txt"), later);
        assert!(f.path(999).is_none());
    }

    #[test]
    fn uses_large_variant_only_after_small_cannot_be_downloaded() {
        let mut f = Files::default();
        let now = Instant::now();
        f.observe(&json!({"@type":"chat","photo":{"small":file(11,false,false,""),"big":file(12,false,false,"")}}), now);
        for i in 0..MAX_ATTEMPTS {
            let t = now + RETRY_DELAY * u32::from(i);
            assert_eq!(f.pending(t)[0]["file_id"], 11);
            f.failed(11, t);
        }
        assert_eq!(
            f.pending(now + RETRY_DELAY * u32::from(MAX_ATTEMPTS))[0]["file_id"],
            12
        );
    }

    #[test]
    fn image_fallback_is_size_type_and_profile_scoped() {
        let tmp = tempfile::tempdir().unwrap();
        let a = media_root(tmp.path(), 1).unwrap();
        let b = media_root(tmp.path(), 2).unwrap();
        let jpeg = [0xff, 0xd8, 0xff, 0xd9];
        let inside = a.join("avatar.jpg");
        let outside = b.join("avatar.jpg");
        std::fs::write(&inside, jpeg).unwrap();
        std::fs::write(&outside, jpeg).unwrap();
        assert_eq!(
            image_data(&a, &inside),
            Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(jpeg)))
        );
        assert!(image_data(&a, &outside).is_none());
        std::fs::write(&inside, b"<svg/>").unwrap();
        assert!(image_data(&a, &inside).is_none());
        std::fs::File::create(&inside)
            .unwrap()
            .set_len(MAX_AVATAR + 1)
            .unwrap();
        assert!(image_data(&a, &inside).is_none());
        #[cfg(unix)]
        {
            let link = a.join("link.jpg");
            std::os::unix::fs::symlink(&outside, &link).unwrap();
            assert!(image_data(&a, &link).is_none());
            let c = tmp.path().join("account-3");
            std::os::unix::fs::symlink(tmp.path().join("account-2"), c).unwrap();
            assert!(media_root(tmp.path(), 3).is_err());
        }
    }
}
