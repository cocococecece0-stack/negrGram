// Reachable only from the OS file picker. The WebView supplies no local paths.
use crate::models::{Client, Json};
use crate::session::Session;
use serde_json::json;
use std::{
    io::Read,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

static PICKER: AtomicBool = AtomicBool::new(false);
struct PickerGuard;
impl PickerGuard {
    fn acquire() -> Option<Self> {
        PICKER
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Self)
    }
}
impl Drop for PickerGuard {
    fn drop(&mut self) {
        PICKER.store(false, Ordering::Release);
    }
}

fn payload_with_caption(
    chat: i64,
    paths: Vec<PathBuf>,
    caption: &str,
    photo: bool,
) -> Result<Json, &'static str> {
    if !crate::media_input::valid_caption(&json!(caption)) {
        return Err("Подпись должна быть не длиннее 1024 символов");
    }
    if !(1..=if photo { 10 } else { 1 }).contains(&paths.len()) {
        return Err("Выберите от 1 до 10 фотографий или один файл");
    }
    let contents: Vec<_> = paths
        .iter()
        .enumerate()
        .map(|(i, p)| {
            crate::media_input::local_with_caption(p, photo, if i == 0 { caption } else { "" })
        })
        .collect();
    Ok(if contents.len() == 1 {
        json!({"@type":"sendMessage","chat_id":chat,"input_message_content":contents[0]})
    } else {
        json!({"@type":"sendMessageAlbum","chat_id":chat,"input_message_contents":contents})
    })
}
fn validate_photo(path: &Path) -> Result<(), &'static str> {
    let file = std::fs::File::open(path).map_err(|_| "Фотография недоступна")?;
    let metadata = file.metadata().map_err(|_| "Фотография недоступна")?;
    if !metadata.is_file() || metadata.len() == 0 || metadata.len() > 10 * 1024 * 1024 {
        return Err(
            "Размер фото должен быть от 1 байта до 10 МБ. Большие фотографии отправляйте как файлы",
        );
    }
    let mut data = Vec::with_capacity(32);
    file.take(32)
        .read_to_end(&mut data)
        .map_err(|_| "Фотография недоступна")?;
    crate::media_input::image_format(&data)
        .map(|_| ())
        .ok_or("Выберите фотографии JPEG, PNG или WebP")
}
pub fn choose(
    app: &tauri::AppHandle,
    session: &Session,
    chat: i64,
    ticket: u64,
    photo: bool,
    caption: String,
    extra: Json,
) {
    let Some(picker) = PickerGuard::acquire() else {
        let _ = session.send(
            app,
            "td",
            json!({"@type":"error","message":"Окно выбора файла уже открыто","@extra":extra}),
        );
        return;
    };
    let handle = app.clone();
    let session = session.clone();
    let done = move |selected: Option<Vec<tauri_plugin_dialog::FilePath>>| {
        let _picker = picker;
        let gate = handle.state::<crate::security::Guard>();
        let g = gate.lock().unwrap();
        // Cancellation from a retired or subsequently re-unlocked session
        // must not restore text or send attachments into a different session.
        if g.check_epoch(&session, ticket).is_err() {
            return;
        }
        let Some(files) = selected else {
            drop(g);
            let _ = session.send(
                &handle,
                "td",
                json!({"@type":"attachmentCancelled","@extra":extra}),
            );
            return;
        };
        let result = (|| -> Result<Json, &'static str> {
            if !(1..=if photo { 10 } else { 1 }).contains(&files.len()) {
                return Err("Выберите от 1 до 10 фотографий или один файл");
            }
            let paths = files
                .into_iter()
                .map(|p| {
                    let path = p.into_path().map_err(|_| "Требуется локальный файл")?;
                    let path = crate::security::attachment(&g.base, &path)
                        .map_err(|_| "Нельзя отправить файл приложения или сессии")?;
                    if photo {
                        validate_photo(&path)?;
                    }
                    Ok(path)
                })
                .collect::<Result<Vec<_>, &'static str>>()?;
            payload_with_caption(chat, paths, &caption, photo)
        })();
        let error = match result {
            Ok(mut q) => {
                q["@gateEpoch"] = json!(ticket);
                q["@extra"] = extra.clone();
                if handle.state::<Client>().0.send(q).is_ok() {
                    return;
                }
                "Telegram-клиент недоступен"
            }
            Err(e) => e,
        };
        drop(g);
        let _ = session.send(
            &handle,
            "td",
            json!({"@type":"error","message":error,"@extra":extra}),
        );
    };
    let dialog = app.dialog().file();
    if photo {
        dialog
            .add_filter("Фото / альбом (до 10)", &["jpg", "jpeg", "png", "webp"])
            .pick_files(done);
    } else {
        dialog.pick_file(move |file| done(file.map(|p| vec![p])));
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn album_is_atomic_and_caption_is_attached_once() {
        let paths = |names: &[&str]| names.iter().map(PathBuf::from).collect();
        let photo = payload_with_caption(1, paths(&["a.jpg"]), "Описание 📸", true).unwrap();
        assert_eq!(photo["@type"], "sendMessage");
        assert_eq!(
            photo["input_message_content"]["photo"]["photo"]["@type"],
            "inputFileLocal"
        );
        assert_eq!(
            photo["input_message_content"]["caption"]["text"],
            "Описание 📸"
        );
        let album =
            payload_with_caption(-12, paths(&["a.jpg", "b.png"]), "Описание 📸", true).unwrap();
        assert_eq!(album["@type"], "sendMessageAlbum");
        assert_eq!(album["input_message_contents"].as_array().unwrap().len(), 2);
        assert_eq!(
            album["input_message_contents"][0]["caption"]["text"],
            "Описание 📸"
        );
        assert_eq!(album["input_message_contents"][1]["caption"]["text"], "");
        let doc = payload_with_caption(1, paths(&["x.pdf"]), "Документ", false).unwrap();
        assert_eq!(
            doc["input_message_content"]["document"]["document"]["@type"],
            "inputFileLocal"
        );
        assert!(payload_with_caption(1, vec![], "", true).is_err());
        assert!(payload_with_caption(1, vec![PathBuf::from("1.jpg"); 11], "", true).is_err());
        assert!(payload_with_caption(1, paths(&["1.png", "2.txt"]), "", false).is_err());
        assert!(payload_with_caption(1, paths(&["a.jpg"]), &"😀".repeat(513), true).is_err());
    }
    #[test]
    fn validates_actual_photo_header_and_size_before_dispatch() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("fake.jpg");
        std::fs::write(&p, b"not a picture").unwrap();
        assert!(validate_photo(&p).is_err());
        std::fs::write(&p, b"\x89PNG\r\n\x1a\nfixture").unwrap();
        assert!(validate_photo(&p).is_ok());
        std::fs::OpenOptions::new()
            .write(true)
            .open(&p)
            .unwrap()
            .set_len(10 * 1024 * 1024 + 1)
            .unwrap();
        assert!(validate_photo(&p).is_err());
    }
    #[test]
    fn one_native_picker_until_the_callback_finishes() {
        let g = PickerGuard::acquire().unwrap();
        assert!(PickerGuard::acquire().is_none());
        drop(g);
        assert!(PickerGuard::acquire().is_some());
    }
}
