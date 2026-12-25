use serde_json::Value;
pub fn valid(key: &str, v: &Value) -> Option<bool> {
    Some(match key {
        "language" => matches!(v.as_str(), Some("ru" | "uk" | "en")),
        "focusMode" | "railHidden" => v.is_boolean(),
        "railWidth" => v.as_u64().is_some_and(|n| (54..=92).contains(&n)),
        "railSide" => matches!(v.as_str(), Some("left" | "right")),
        "panicKey" => matches!(v.as_str(), Some("KeyL" | "KeyP")),
        "focusAllowed" | "workspaceTabs" => v.as_array().is_some_and(|a| {
            a.len() <= 100
                && a.iter().all(|id| {
                    id.as_i64()
                        .is_some_and(|x| x != 0 && x.unsigned_abs() <= 9_007_199_254_740_991)
                })
        }),
        _ => return None,
    })
}
pub fn allow_notification(s: &Value, chat: i64) -> bool {
    s["focusMode"] != true
        || s["focusAllowed"]
            .as_array()
            .is_some_and(|ids| ids.iter().any(|id| id.as_i64() == Some(chat)))
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn focus_is_local_and_silent_by_default() {
        let s = json!({"focusMode": true, "focusAllowed": [-12]});
        assert!(!allow_notification(&s, 0));
        assert!(allow_notification(&s, -12));
        assert!(!allow_notification(&s, 12));
        assert!(allow_notification(&json!({}), 0));
        assert_eq!(valid("focusAllowed", &json!(["12"])), Some(false));
    }
}
