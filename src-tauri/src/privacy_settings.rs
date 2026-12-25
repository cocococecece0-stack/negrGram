//! Settings for account-local presentation. None of these gate TDLib updates.
use serde_json::Value;
pub fn minute(hm: &str) -> Option<u16> {
    let bytes = hm.as_bytes();
    if bytes.len() != 5
        || bytes[2] != b':'
        || [0, 1, 3, 4].iter().any(|i| !bytes[*i].is_ascii_digit())
    {
        return None;
    }
    let h = hm[..2].parse::<u16>().ok()?;
    let m = hm[3..].parse::<u16>().ok()?;
    (h < 24 && m < 60).then_some(h * 60 + m)
}
pub fn valid(k: &str, v: &Value) -> Option<bool> {
    Some(match k {
        "notificationMode" => matches!(v.as_str(), Some("system" | "off" | "soft")),
        "ghostLevel" => matches!(v.as_str(), Some("STEALTH" | "GHOST" | "CUSTOM")),
        "ghostQuiet" | "ghostMask" | "ghostSchedule" | "archiveMedia" | "archiveAntiEdit"
        | "archiveAntiDelete" => v.is_boolean(),
        "ghostExcept" => v.as_str().is_some_and(|s| {
            s.len() <= 8192
                && s.chars()
                    .all(|c| c.is_ascii_digit() || matches!(c, ',' | ' ' | '-'))
        }),
        "ghostStart" | "ghostEnd" => v.as_str().and_then(minute).is_some(),
        "archiveDays" => v
            .as_u64()
            .is_some_and(|n| matches!(n, 0 | 7 | 30 | 90 | 365)),
        "archiveMB" => v.as_u64().is_some_and(|n| matches!(n, 0 | 64 | 256 | 1024)),
        _ => return None,
    })
}
fn scheduled(s: &Value, now: u16) -> bool {
    if s["ghostSchedule"] != true {
        return false;
    }
    let (Some(a), Some(b)) = (
        s["ghostStart"].as_str().and_then(minute),
        s["ghostEnd"].as_str().and_then(minute),
    ) else {
        return false;
    };
    if a <= b {
        now >= a && now < b
    } else {
        now >= a || now < b
    }
}
/// Fixed OS resource names only. Windows falls back to its standard toast sound;
/// we intentionally never allow importing a local path or remote URI here.
pub fn sound(s: &Value, platform: &str) -> Option<&'static str> {
    if s["notificationMode"] != "soft" {
        return None;
    }
    match platform {
        "macos" => Some("Glass"),
        "linux" => Some("message-new-instant"),
        _ => None,
    }
}
pub fn notification_body(s: &Value) -> &'static str {
    match s["language"].as_str() {
        Some("en") => "New message",
        Some("uk") => "Нове повідомлення",
        _ => "Новое сообщение",
    }
}
fn quiet_at(s: &Value, chat: i64, now: u16) -> bool {
    if s["notificationMode"] == "off" {
        return true;
    }
    if !(s["ghost"] == true || scheduled(s, now)) || except(s["ghostExcept"].as_str(), chat) {
        return false;
    }
    match s["ghostLevel"].as_str() {
        Some("STEALTH") => false,
        Some("CUSTOM") => s["ghostQuiet"] == true,
        _ => true,
    }
}
pub fn except(ids: Option<&str>, chat: i64) -> bool {
    ids.unwrap_or("")
        .split([',', ' '])
        .any(|s| s.parse::<i64>() == Ok(chat))
}
pub fn quiet(s: &Value, chat: i64) -> bool {
    use std::time::{SystemTime, UNIX_EPOCH};
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| (d.as_secs() / 60 % 1440) as u16)
        .unwrap_or(0);
    quiet_at(s, chat, now)
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn notification_schedule_and_exceptions() {
        let s = json!({"ghost":false,"ghostSchedule":true,"ghostStart":"23:00","ghostEnd":"07:30","ghostExcept":"-11,42"});
        for t in [1380, 1439, 0, 449] {
            assert!(quiet_at(&s, 20, t));
        }
        for t in [450, 1379] {
            assert!(!quiet_at(&s, 20, t));
        }
        assert!(!quiet_at(&s, -11, 0));
        assert!(!quiet_at(
            &json!({"ghost":true,"ghostLevel":"STEALTH"}),
            1,
            0
        ));
        assert!(quiet_at(
            &json!({"ghost":true,"ghostLevel":"CUSTOM","ghostQuiet":true}),
            1,
            0
        ));
        assert_eq!(minute("25:88"), None);
    }
}

#[test]
fn notification_preferences_are_local_and_allowlisted() {
    let off = serde_json::json!({"notificationMode":"off","ghostExcept":"42"});
    assert!(quiet_at(&off, 42, 660));
    let soft = serde_json::json!({"notificationMode":"soft","language":"uk"});
    for (os, expected) in [
        ("linux", Some("message-new-instant")),
        ("macos", Some("Glass")),
        ("windows", None),
    ] {
        assert_eq!(sound(&soft, os), expected);
    }
    assert_eq!(notification_body(&soft), "Нове повідомлення");
    assert_eq!(
        sound(&serde_json::json!({"notificationMode":"system"}), "macos"),
        None
    );
    assert_eq!(
        valid("notificationMode", &serde_json::json!("https://host/sound")),
        Some(false)
    );
}
