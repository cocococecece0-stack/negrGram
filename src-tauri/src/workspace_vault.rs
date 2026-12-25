// Only an opaque random id is stored in clear. Types, labels, notes, dates and
// chat relations are sealed by the account's existing OS-keyring-backed vault.
use rusqlite::{params, Connection};
use serde_json::{json, Value};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub fn apply(db: &Connection, q: &Value) -> Result<Value> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS workspace_entries(key TEXT PRIMARY KEY, data BLOB NOT NULL)",
    )?;
    let op = q["op"].as_str().unwrap_or("");
    let key = q["key"].as_str().unwrap_or("");
    if op != "list" && !(key.len() == 36 && key.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
    {
        return Err("Invalid workspace entry".into());
    }
    match op {
        "put" => {
            let e = &q["entry"];
            let kind = e["kind"].as_str().ok_or("Invalid entry type")?;
            if !matches!(kind, "note" | "tag" | "template" | "reminder") {
                return Err("Invalid entry type".into());
            }
            let text = e["text"].as_str().ok_or("Missing text")?.trim();
            let chat = e["chat"].as_i64().ok_or("Invalid chat")?;
            if text.is_empty()
                || text.chars().count() > (if kind == "tag" { 36 } else { 2048 })
                || chat.unsigned_abs() > 9_007_199_254_740_991
                || ((kind == "note" || kind == "tag") && chat == 0)
            {
                return Err("Invalid workspace content".into());
            }
            let due = e["due"].as_i64().unwrap_or(0);
            if kind == "reminder" && !(1..=253_402_300_799_000).contains(&due) {
                return Err("Invalid reminder time".into());
            }
            let n: i64 = db.query_row(
                "SELECT count(*) FROM workspace_entries WHERE key<>?1",
                [key],
                |r| r.get(0),
            )?;
            if n >= 200 {
                return Err("Workspace limit: 200 entries".into());
            }
            let entry = json!({"kind":kind,"chat":chat,"text":text,"due":if kind == "reminder"{due}else{0}});
            db.execute("INSERT INTO workspace_entries VALUES(?1,seal(?2)) ON CONFLICT(key) DO UPDATE SET data=excluded.data", params![key,entry.to_string()])?;
        }
        "remove" => {
            db.execute("DELETE FROM workspace_entries WHERE key=?1", [key])?;
        }
        "list" => {}
        _ => return Err("Invalid workspace operation".into()),
    }
    let mut st =
        db.prepare("SELECT key,unseal(data) FROM workspace_entries ORDER BY rowid DESC LIMIT 200")?;
    let mut entries = Vec::new();
    for item in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (id, data) = item?;
        let mut entry: Value = serde_json::from_str(&data)?;
        entry["key"] = json!(id);
        entries.push(entry);
    }
    Ok(json!({"@type":"workspaceSnapshot","entries":entries}))
}
#[cfg(test)]
mod tests {
    use super::*;
    use aes_gcm::KeyInit;
    #[test]
    fn bounded_encrypted_roundtrip_and_remove() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("archive.sqlite");
        let key = "00000000-0000-0000-0000-000000000002";
        let fixture = json!({"op":"put","key":key,"entry":{"kind":"note","chat":-2,"text":"not in cleartext"}});
        {
            let db = Connection::open(&path)?;
            crate::vault::bind(&db, aes_gcm::Aes256Gcm::new_from_slice(&[46; 32]).unwrap())?;
            assert_eq!(apply(&db, &fixture)?["entries"][0]["chat"], -2);
        }
        assert!(!std::fs::read(&path)?
            .windows(16)
            .any(|b| b == b"not in cleartext"));
        let db = Connection::open(&path)?;
        crate::vault::bind(&db, aes_gcm::Aes256Gcm::new_from_slice(&[46; 32]).unwrap())?;
        assert_eq!(
            apply(&db, &json!({"op":"list"}))?["entries"][0]["text"],
            "not in cleartext"
        );
        let mut bad = fixture.clone();
        bad["entry"]["kind"] = json!("other");
        assert!(apply(&db, &bad).is_err());
        assert_eq!(
            apply(&db, &json!({"op":"remove","key":key}))?["entries"],
            json!([])
        );
        Ok(())
    }
}
