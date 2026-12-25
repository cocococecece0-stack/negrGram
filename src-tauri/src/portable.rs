use crate::security::R;
use serde_json::Value;
pub(crate) fn wallpaper(s: &str) -> bool {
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
        let valid = if let Some(v) = crate::theme_settings::valid(key, value)
            .or_else(|| crate::privacy_settings::valid(key, value))
            .or_else(|| crate::workspace_settings::valid(key, value))
        {
            v
        } else {
            match key.as_str() {
                "ghost" | "unread" | "typing" | "freeze" | "stories" | "silent" | "onReply"
                | "archive" | "personal" => value.is_boolean(),
                "except" => value.as_str().is_some_and(|s| s.len() <= 8192),
                "pins" => value
                    .as_array()
                    .is_some_and(|a| a.len() <= 4096 && a.iter().all(Value::is_i64)),
                "wallpaper" => value.as_str().is_some_and(wallpaper),
                "sidebarWidth" => value.as_i64().is_some_and(|n| (224..=480).contains(&n)),
                _ => continue,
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
    if rows.len() > 100_000 {
        return Err("Экспорт превышает 100 000 сообщений".into());
    }
    let mut size = 0usize;
    for row in rows {
        let fields = row.as_object().ok_or("Ожидалось сообщение")?;
        if !fields.iter().all(|(key, v)| match key.as_str() {
            "sender" | "date" | "type" | "text" => v.as_str().is_some_and(|s| {
                size = size.saturating_add(s.len());
                s.len() <= 64 * 1024
            }),
            "id" | "chat_id" => v.is_i64(),
            _ => false,
        }) || size > 64 * 1024 * 1024
        {
            return Err("Недопустимые или слишком большие данные переписки".into());
        }
    }
    if fmt == "json" {
        return serde_json::to_vec_pretty(rows).map_err(|e| e.to_string());
    }
    let mut text = String::new();
    if fmt == "html" {
        text.push_str("<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'\"><title>negrGram</title>")
    } else if !matches!(fmt, "md" | "txt") {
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
        } else if fmt == "txt" {
            text.push_str(&line);
            text.push_str("\n\n");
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
