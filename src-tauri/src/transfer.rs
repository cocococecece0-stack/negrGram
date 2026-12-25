use super::security::{atomic, Guard, R};
use serde_json::Value;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
fn wallpaper(s: &str) -> bool {
    if s.is_empty() {
        return true;
    }
    use base64::Engine;
    let Some((kind, encoded)) = s.split_once(",") else {
        return false;
    };
    if encoded.len() > 4 * 1024 * 1024 || encoded.is_empty() {
        return false;
    }
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(encoded) else {
        return false;
    };
    match kind {
        "data:image/png;base64" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "data:image/jpeg;base64" => bytes.starts_with(&[0xff, 0xd8, 0xff]),
        "data:image/webp;base64" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        _ => false,
    }
}
pub fn settings(v: &Value) -> R<Value> {
    let mut out = serde_json::Map::new();
    for (key, value) in v.as_object().ok_or("Ожидался JSON")? {
        let valid = match key.as_str() {
            "ghost" | "unread" | "typing" | "freeze" | "stories" | "silent" | "onReply"
            | "archive" | "personal" => value.is_boolean(),
            "accent" | "background" => value.as_str().is_some_and(|s| {
                s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|c| c.is_ascii_hexdigit())
            }),
            "except" => value.as_str().is_some_and(|s| s.len() <= 8192),
            "pins" => value
                .as_array()
                .is_some_and(|a| a.iter().all(Value::is_i64)),
            "performance" => matches!(value.as_str(), Some("Ультра" | "Баланс" | "Максимум FPS")),
            "theme" => matches!(
                value.as_str(),
                Some("Night" | "Tinted" | "OLED" | "Classic Blue")
            ),
            "wallpaper" => value.as_str().is_some_and(wallpaper),
            // v1.2 optical settings no longer apply.
            "refraction" => continue,
            name => {
                let range = match name {
                    "glass" => 40..=100,
                    "blur" => 0..=60,
                    "scale" => 85..=130,
                    "font" => 12..=24,
                    "radius" => 4..=32,
                    "sidebarWidth" => 224..=480,
                    _ => continue,
                };
                value.as_i64().is_some_and(|n| range.contains(&n))
            }
        };
        if !valid {
            return Err(format!("Некорректное поле {key}"));
        }
        out.insert(key.clone(), value.clone());
    }
    if out.is_empty() {
        return Err("Не найдены настройки negrGram".into());
    }
    Ok(Value::Object(out))
}
pub fn render(rows: &Value, fmt: &str) -> R<Vec<u8>> {
    let rows = rows.as_array().ok_or("Ожидался список сообщений")?;
    if fmt == "json" {
        return serde_json::to_vec_pretty(rows).map_err(|e| e.to_string());
    }
    let mut text = String::new();
    if fmt == "html" {
        text.push_str("<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'\"><title>negrGram</title>")
    } else if fmt != "md" {
        return Err("Неверный формат".into());
    }
    for row in rows {
        let line = format!(
            "{} · {}\n{}",
            row["date"].as_str().unwrap_or(""),
            row["sender"].as_str().unwrap_or(""),
            row["text"].as_str().unwrap_or("")
        );
        if fmt == "html" {
            text.push_str(&format!(
                "<pre>{}</pre>\n",
                line.replace('&', "&amp;")
                    .replace('<', "&lt;")
                    .replace('>', "&gt;")
            ))
        } else {
            for s in line.lines() {
                text.push_str("    ");
                text.push_str(s);
                text.push('\n')
            }
            text.push('\n')
        }
    }
    Ok(text.into_bytes())
}
#[tauri::command]
pub async fn transfer(app: tauri::AppHandle, op: String, data: Value) -> R<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let check = || app.state::<Guard>().lock().unwrap().check();
        check()?;
        let dialog = app.dialog().file();
        if op == "import" {
            let Some(p) = dialog.add_filter("JSON", &["json"]).blocking_pick_file() else {
                return Ok(Value::Null);
            };
            let path = p.into_path().map_err(|e| e.to_string())?;
            if path.metadata().map_err(|e| e.to_string())?.len() > 5 * 1024 * 1024 {
                return Err("Слишком большой файл настроек".into());
            }
            let raw = std::fs::read(path).map_err(|e| e.to_string())?;
            check()?;
            return settings(&serde_json::from_slice(&raw).map_err(|e| e.to_string())?);
        }
        if matches!(op.as_str(), "jpg" | "mp4") && data.is_object() {
            let media = app
                .state::<Guard>()
                .lock()
                .unwrap()
                .root
                .join("media")
                .canonicalize()
                .map_err(|e| e.to_string())?;
            let source = std::path::Path::new(data["path"].as_str().ok_or("Нет файла")?)
                .canonicalize()
                .map_err(|e| e.to_string())?;
            if !source.starts_with(media) || !source.is_file() {
                return Err("Файл вне каталога медиа".into());
            }
            if let Some(p) = dialog
                .set_file_name(format!("media.{op}"))
                .blocking_save_file()
            {
                check()?;
                let path = p.into_path().map_err(|e| e.to_string())?;
                let mut out = tempfile::NamedTempFile::new_in(path.parent().ok_or("Нет каталога")?)
                    .map_err(|e| e.to_string())?;
                std::io::copy(
                    &mut std::fs::File::open(source).map_err(|e| e.to_string())?,
                    &mut out,
                )
                .map_err(|e| e.to_string())?;
                out.persist(path).map_err(|e| e.to_string())?;
                return Ok(Value::Bool(true));
            }
            return Ok(Value::Null);
        }
        let (name, bytes) = match op.as_str() {
            "settings" => (
                "negrgram_settings.json".into(),
                serde_json::to_vec_pretty(&settings(&data)?).unwrap(),
            ),
            "jpg" | "mp4" => {
                use base64::Engine;
                (
                    format!("media.{op}"),
                    base64::engine::general_purpose::STANDARD
                        .decode(data.as_str().ok_or("Нет данных")?)
                        .map_err(|e| e.to_string())?,
                )
            }
            _ => (format!("chat.{op}"), render(&data, &op)?),
        };
        if let Some(p) = dialog.set_file_name(name).blocking_save_file() {
            check()?;
            atomic(&p.into_path().map_err(|e| e.to_string())?, &bytes)?;
            return Ok(Value::Bool(true));
        }
        Ok(Value::Null)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn portable_visual_settings_preserve_privacy_and_reject_remote_wallpapers() {
        let data = json!({
            "theme":"OLED", "glass":60, "scale":85, "font":12,
            "sidebarWidth":320, "wallpaper":"data:image/png;base64,iVBORw0KGgo=",
            "ghost":true, "refraction":78, "unknown":"discard"
        });
        let filtered = settings(&data).unwrap();
        assert_eq!(filtered["theme"], "OLED");
        assert_eq!(filtered["scale"], 85);
        assert_eq!(filtered["ghost"], true);
        assert_eq!(filtered["wallpaper"], data["wallpaper"]);
        assert!(filtered.get("refraction").is_none());
        assert!(settings(&json!({"wallpaper":"https://example.com/a.png"})).is_err());
        assert!(settings(&json!({"wallpaper":"data:image/svg+xml;base64,AA=="})).is_err());
        assert!(settings(&json!({"theme":"Unknown"})).is_err());
    }
}
