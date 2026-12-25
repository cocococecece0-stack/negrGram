//! Separate substantive edits from TDLib updates about cached files, polls, and previews.
use super::{attachment, id, kind, params, Connection, Json, Result};
use rusqlite::OptionalExtension;
pub(super) fn changed(before: &Json, after: &Json) -> bool {
    if kind(before) != kind(after)
        || before["text"] != after["text"]
        || before["caption"] != after["caption"]
    {
        return true;
    }
    let stamp = |m: &Json| {
        attachment(m).map(|f| {
            f["remote"]["unique_id"]
                .as_str()
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| id(&f["id"]).to_string())
        })
    };
    stamp(before) != stamp(after)
}
/// TDLib can deliver an updated snapshot in history/newChat before the incremental
/// content update. Preserve the prior body once; ignore strictly older snapshots.
pub(crate) fn snapshot(db: &Connection, m: &Json, media: bool, edits: bool) -> Result<()> {
    let c = id(&m["chat_id"]);
    let i = id(&m["id"]);
    if super::ordinary(m) && id(&m["edit_date"])>0 {
        let old=db.query_row("SELECT unseal(data) FROM messages WHERE chat=? AND id=? AND is_deleted=0",[c,i],|r|r.get::<_,String>(0)).optional()?;
        if let Some(s)=old {
            let prev:Json=serde_json::from_str(&s)?;
            if id(&prev["edit_date"])>id(&m["edit_date"]) {return Ok(());}
            if edits && super::ordinary(&prev) && changed(&prev["content"],&m["content"]){
                db.execute("INSERT INTO message_history(chat,id,data) VALUES(?,?,seal(?))",params![c,i,prev["content"].to_string()])?;
            }
            if attachment(&prev["content"]).map(|f|id(&f["id"]))!=attachment(&m["content"]).map(|f|id(&f["id"])) {
                db.execute("DELETE FROM attachments WHERE chat=? AND id=?",[c,i])?;
                db.execute("DELETE FROM media WHERE chat=? AND id=?",[c,i])?;
            }
        }
    }else if super::ordinary(m) && db.query_row("SELECT EXISTS(SELECT 1 FROM messages WHERE chat=? AND id=? AND json_extract(unseal(data),'$.edit_date')>0)",[c,i],|r|r.get::<_,bool>(0))? {
        return Ok(());
    }
    super::cache(db, m, media)
}
