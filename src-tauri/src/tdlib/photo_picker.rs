// This path is reachable only from the OS file picker. The WebView cannot supply file paths.
use crate::models::{Client, Json};
use crate::session::Session;
use serde_json::json;
use std::path::PathBuf;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

fn payload(chat: i64, paths: Vec<PathBuf>) -> Result<Json, &'static str> {
    if !(1..=10).contains(&paths.len()) {
        return Err("В альбом можно добавить от 1 до 10 фотографий");
    }
    let mut contents = Vec::with_capacity(paths.len());
    for path in paths {
        let ext = path
            .extension()
            .and_then(|v| v.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp") {
            return Err("Выберите фотографии JPEG, PNG или WebP");
        }
        contents.push(
            json!({"@type":"inputMessagePhoto","photo":{"@type":"inputFileLocal","path":path}}),
        );
    }
    Ok(if contents.len() == 1 {
        json!({"@type":"sendMessage","chat_id":chat,"input_message_content":contents[0]})
    } else {
        json!({"@type":"sendMessageAlbum","chat_id":chat,"input_message_contents":contents})
    })
}
pub fn choose(app: &tauri::AppHandle, session: &Session, chat: i64, ticket: u64) {
    let handle = app.clone();
    let session = session.clone();
    app.dialog()
        .file()
        .add_filter("Фото / альбом (до 10)", &["jpg", "jpeg", "png", "webp"])
        .pick_files(move |paths| {
            let Some(files) = paths else { return };
            let paths: Result<Vec<_>, _> = files.into_iter().map(|p| p.into_path()).collect();
            let gate = handle.state::<crate::security::Guard>();
            let g = gate.lock().unwrap();
            if g.check_epoch(&session, ticket).is_err() {
                return;
            }
            let q = paths.map_err(|_| "Файл недоступен").and_then(|paths| {
                let safe: Result<Vec<_>, _> = paths
                    .iter()
                    .map(|p| crate::security::attachment(&g.base, p))
                    .collect();
                payload(
                    chat,
                    safe.map_err(|_| "Нельзя отправить файл приложения или сессии")?,
                )
            });
            match q {
                Ok(mut q) => {
                    q["@gateEpoch"] = json!(ticket);
                    let _ = handle.state::<Client>().0.send(q);
                }
                Err(e) => {
                    drop(g);
                    let _ = session.failure(&handle, e);
                }
            }
        });
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn album_is_atomic_and_capped() {
        let paths = |names: &[&str]| names.iter().map(|p| PathBuf::from(*p)).collect();
        assert_eq!(
            payload(1, paths(&["a.jpg"])).unwrap()["@type"],
            "sendMessage"
        );
        let album = payload(-12, paths(&["a.jpg", "b.PNG"])).unwrap();
        assert_eq!(album["@type"], "sendMessageAlbum");
        assert_eq!(album["input_message_contents"].as_array().unwrap().len(), 2);
        assert!(payload(1, paths(&["a.jpg", "a.txt"])).is_err());
        assert!(payload(1, vec![]).is_err());
        assert!(payload(1, vec![PathBuf::from("1.jpg"); 11]).is_err());
    }
}
