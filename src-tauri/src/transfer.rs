use super::{
    security::{Guard, R},
    session::Session,
};
use crate::portable::wallpaper;
pub use crate::portable::{render, settings};
use serde_json::Value;
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
pub fn epoch(app: &tauri::AppHandle, session: &Session) -> R<u64> {
    let gate = app.state::<Guard>();
    let g = gate.lock().unwrap();
    g.check_session(session)?;
    Ok(g.epoch)
}
fn target(base: &Path, path: &Path) -> R<PathBuf> {
    if !path.is_absolute() {
        return Err("Требуется полный путь".into());
    }
    let parent = path
        .parent()
        .ok_or("Нет каталога")?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let base = base.canonicalize().map_err(|e| e.to_string())?;
    let dest = parent.join(path.file_name().ok_or("Нет имени файла")?);
    if dest.starts_with(base)
        || (dest.exists()
            && !std::fs::symlink_metadata(&dest).is_ok_and(|m| m.file_type().is_file()))
    {
        return Err("Нельзя сохранять в хранилище приложения или специальный файл".into());
    }
    Ok(dest)
}
pub fn stage(
    app: &tauri::AppHandle,
    session: &Session,
    epoch: u64,
    path: &Path,
) -> R<(PathBuf, tempfile::NamedTempFile)> {
    let guard = app.state::<Guard>();
    let g = guard.lock().unwrap();
    g.check_epoch(session, epoch)?;
    let p = target(&g.base, path)?;
    let f = tempfile::NamedTempFile::new_in(p.parent().ok_or("Нет каталога")?)
        .map_err(|e| e.to_string())?;
    Ok((p, f))
}
pub fn publish(
    app: &tauri::AppHandle,
    session: &Session,
    epoch: u64,
    path: &Path,
    file: tempfile::NamedTempFile,
) -> R<()> {
    publish_checked(app, session, epoch, path, file, || Ok(()))
}
fn publish_checked(
    app: &tauri::AppHandle,
    session: &Session,
    epoch: u64,
    path: &Path,
    file: tempfile::NamedTempFile,
    allowed: impl FnOnce() -> R<()>,
) -> R<()> {
    file.as_file().sync_all().map_err(|e| e.to_string())?;
    let guard = app.state::<Guard>();
    let g = guard.lock().unwrap();
    g.check_epoch(session, epoch)?;
    let p = target(&g.base, path)?;
    allowed()?;
    file.persist(p).map_err(|e| e.to_string())?;
    Ok(())
}
fn theme(v: &Value) -> R<Value> {
    if v["format"] != "negrGram.theme"
        || v["version"] != 1
        || v.as_object().is_none_or(|o| o.len() != 3)
    {
        return Err("Неверный формат темы".into());
    }
    for (k, val) in v["appearance"]
        .as_object()
        .ok_or("Требуются параметры темы")?
    {
        if !(crate::theme_settings::valid(k, val) == Some(true)
            || (k == "wallpaper" && val.as_str().is_some_and(wallpaper)))
        {
            return Err("Неверный параметр темы".into());
        }
    }
    if v["appearance"].as_object().is_none_or(|a| a.is_empty()) {
        return Err("Пустая тема".into());
    }
    Ok(v.clone())
}
fn signature(op: &str, data: &[u8]) -> bool {
    match op {
        "jpg" => data.starts_with(&[0xff, 0xd8, 0xff]),
        "mp4" => data.get(4..8) == Some(b"ftyp"),
        _ => false,
    }
}
#[tauri::command]
pub async fn transfer(
    app: tauri::AppHandle,
    session: Session,
    op: String,
    data: Value,
) -> R<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let ticket = epoch(&app, &session)?;
        let check = || {
            app.state::<Guard>()
                .lock()
                .unwrap()
                .check_epoch(&session, ticket)
        };
        let dialog = app.dialog().file();
        if op == "import" {
            let Some(p) = dialog.add_filter("JSON", &["json"]).blocking_pick_file() else {
                return Ok(Value::Null);
            };
            check()?;
            let p = p.into_path().map_err(|e| e.to_string())?;
            if !p.is_file() {
                return Err("Требуется обычный файл".into());
            }
            let mut bytes = Vec::new();
            const MAX: u64 = 5 * 1024 * 1024;
            std::fs::File::open(p)
                .map_err(|e| e.to_string())?
                .take(MAX + 1)
                .read_to_end(&mut bytes)
                .map_err(|e| e.to_string())?;
            if bytes.len() as u64 > MAX {
                return Err("Слишком большой файл настроек".into());
            }
            let parsed =
                settings(&serde_json::from_slice(&bytes).map_err(|_| "Некорректный JSON")?)?;
            check()?;
            return Ok(parsed);
        }
        let name = match op.as_str() {
            "themeExport" => "negrGram-theme.json".into(),
            "settings" => "negrgram_settings.json".into(),
            "jpg" | "mp4" => format!("media.{op}"),
            "json" | "md" | "txt" | "html" => format!("chat.{op}"),
            _ => return Err("Неверный формат".into()),
        };
        let Some(p) = dialog.set_file_name(name).blocking_save_file() else {
            return Ok(Value::Null);
        };
        let (path, mut out) = stage(
            &app,
            &session,
            ticket,
            &p.into_path().map_err(|e| e.to_string())?,
        )?;
        let chat = data["chat"].as_i64().unwrap_or(0);
        let id = data["id"].as_i64().unwrap_or(0);
        let media = matches!(op.as_str(), "jpg" | "mp4");
        let transcript = matches!(op.as_str(), "json" | "md" | "txt" | "html");
        let allowed = || {
            if !(media || transcript) {
                return Ok(());
            }
            if !app
                .state::<crate::export_source::Registry>()
                .lock()
                .unwrap()
                .chat(chat)
            {
                return Err("Этот чат нельзя экспортировать".to_owned());
            }
            Ok(())
        };
        allowed()?;
        if media {
            if id <= 0 {
                return Err("Нет сообщения".into());
            }
            let root = app.state::<Guard>().lock().unwrap().root.clone();
            if data["archived"] == true {
                let bytes = crate::vault::export_media(&root, &session, chat, id)?;
                if !signature(&op, &bytes) {
                    return Err("Формат медиа не совпадает".into());
                }
                out.write_all(&bytes).map_err(|e| e.to_string())?;
            } else {
                let media_dir = root
                    .join("media")
                    .canonicalize()
                    .map_err(|e| e.to_string())?;
                let src = app
                    .state::<crate::export_source::Registry>()
                    .lock()
                    .unwrap()
                    .source(chat, id)
                    .ok_or("Медиа недоступно для сохранения")?
                    .canonicalize()
                    .map_err(|e| e.to_string())?;
                if !src.starts_with(&media_dir) || !src.is_file() {
                    return Err("Файл вне каталога медиа".into());
                }
                let mut f = std::fs::File::open(&src).map_err(|e| e.to_string())?;
                let mut buf = [0; 12];
                f.read_exact(&mut buf).map_err(|e| e.to_string())?;
                if !signature(&op, &buf) {
                    return Err("Формат медиа не совпадает".into());
                }
                out.write_all(&buf).map_err(|e| e.to_string())?;
                std::io::copy(&mut f, &mut out).map_err(|e| e.to_string())?;
                let again = app
                    .state::<crate::export_source::Registry>()
                    .lock()
                    .unwrap()
                    .source(chat, id)
                    .and_then(|p| p.canonicalize().ok());
                if again.as_ref() != Some(&src) {
                    return Err("Медиа больше недоступно".into());
                }
            }
        } else {
            let bytes = match op.as_str() {
                "settings" => {
                    serde_json::to_vec_pretty(&settings(&data)?).map_err(|e| e.to_string())?
                }
                "themeExport" => {
                    serde_json::to_vec_pretty(&theme(&data)?).map_err(|e| e.to_string())?
                }
                _ => render(&data["rows"], &op)?,
            };
            out.write_all(&bytes).map_err(|e| e.to_string())?;
        }
        publish_checked(&app, &session, ticket, &path, out, || {
            allowed()?;
            if media
                && data["archived"] != true
                && app
                    .state::<crate::export_source::Registry>()
                    .lock()
                    .unwrap()
                    .source(chat, id)
                    .is_none()
            {
                return Err("Разрешение на сохранение отозвано".into());
            }
            Ok(())
        })?;
        Ok(Value::Bool(true))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn output_cannot_corrupt_profiles_or_use_unchecked_formats() {
        let root = tempfile::tempdir().unwrap();
        let outer = tempfile::tempdir().unwrap();
        assert!(target(root.path(), &root.path().join("active")).is_err());
        assert!(target(root.path(), Path::new("archive.sqlite")).is_err());
        assert!(target(root.path(), &outer.path().join("chat.txt")).is_ok());
        assert!(signature("jpg", &[0xff, 0xd8, 0xff]));
        assert!(!signature("jpg", b"<svg/>"));
        let bad = serde_json::json!({"format":"negrGram.theme","version":1,"appearance":{"theme":"OLED","ghost":true}});
        assert!(theme(&bad).is_err());
    }
}
