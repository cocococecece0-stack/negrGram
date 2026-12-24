use serde_json::Value;
use std::sync::mpsc::Sender;
pub type Json = Value;
pub struct Client(pub Sender<Json>);
pub fn id(v: &Json) -> i64 {
    v.as_i64().unwrap_or_default()
}
pub fn kind(v: &Json) -> &str {
    v["@type"].as_str().unwrap_or_default()
}
pub fn flag(v: &Json, key: &str) -> bool {
    v[key] == true
}
