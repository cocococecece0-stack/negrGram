// Keep this portable schema in step with src/glass/portable.ts.
use serde_json::Value;
pub fn valid(key: &str, value: &Value) -> Option<bool> {
    let string = value.as_str();
    let hex = || {
        string.is_some_and(|s| {
            s.len() == 7
                && s.starts_with('#')
                && s.as_bytes()[1..].iter().all(|c| c.is_ascii_hexdigit())
        })
    };
    Some(match key {
        "theme" => matches!(
            string,
            Some(
                "Night"
                    | "Tinted"
                    | "OLED"
                    | "Classic Blue"
                    | "Liquid Midnight"
                    | "Arctic Glass"
                    | "Obsidian"
                    | "Aurora"
                    | "OLED Black"
                    | "Classic Telegram"
                    | "macOS Native"
                    | "Cyber Glass"
                    | "Minimal White"
                    | "Frosted Titanium"
            )
        ),
        "performance" => matches!(
            string,
            Some(
                "Ультра"
                    | "Баланс"
                    | "Максимум FPS"
                    | "ULTRA"
                    | "BALANCED"
                    | "PERFORMANCE"
                    | "POTATO"
            )
        ),
        "wallPreset" => matches!(string, Some("plain" | "tide" | "dune")),
        "iconStyle" => matches!(string, Some("fine" | "regular" | "bold")),
        "typeface" => matches!(string, Some("system" | "humanist" | "mono")),
        "accent" | "background" => hex(),
        "panelTint" | "incomingColor" | "outgoingColor" => string == Some("") || hex(),
        key => {
            let (lo, hi) = match key {
                "glass" => (40, 100),
                "blur" => (0, 48),
                "radius" => (8, 24),
                "font" => (12, 24),
                "scale" => (85, 130),
                "optics" | "fringe" => (0, 100),
                "wallBlur" => (0, 18),
                "rowHeight" => (54, 76),
                "avatarSize" => (32, 48),
                "messageGap" => (4, 16),
                "motion" => (0, 130),
                _ => return None,
            };
            value.as_i64().is_some_and(|i| (lo..=hi).contains(&i))
        }
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn only_bounded_declarative_appearance() {
        assert_eq!(valid("theme", &json!("Minimal White")), Some(true));
        assert_eq!(valid("fringe", &json!(101)), Some(false));
        assert_eq!(valid("panelTint", &json!("url(https://x)")), Some(false));
        assert_eq!(valid("ghost", &json!(true)), None);
        assert_eq!(valid("wallpaper", &json!("file:///")), None); // separate raster validator
    }
}
