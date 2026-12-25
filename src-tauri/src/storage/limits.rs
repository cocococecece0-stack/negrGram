//! Logical quota for encrypted message, version and media bytes (not SQLite page size).
use super::{id, Connection, Json, Result};
pub(super) fn schema(db: &Connection) -> Result<()> {
    // Older installs have only the original columns. Use observation time, not
    // the sender's date, so enabling a limit never silently ages legacy data on migration.
    let known = db
        .prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name='captured'")?
        .exists([])?;
    if !known {
        db.execute_batch("BEGIN IMMEDIATE; ALTER TABLE messages ADD COLUMN captured INTEGER NOT NULL DEFAULT 0; UPDATE messages SET captured=unixepoch(); COMMIT;")?;
    }
    db.execute_batch("CREATE TABLE IF NOT EXISTS archive_access(chat INTEGER PRIMARY KEY,allowed INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS archive_boot(id INTEGER PRIMARY KEY CHECK(id=1),generation TEXT NOT NULL,rev INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS archive_denied(chat INTEGER,id INTEGER,PRIMARY KEY(chat,id));
CREATE TRIGGER IF NOT EXISTS revoke_chat AFTER UPDATE OF allowed ON archive_access WHEN OLD.allowed!=NEW.allowed BEGIN UPDATE archive_boot SET rev=rev+1; END;
CREATE TRIGGER IF NOT EXISTS revoke_message AFTER INSERT ON archive_denied BEGIN UPDATE archive_boot SET rev=rev+1; END;
CREATE INDEX IF NOT EXISTS archive_age ON messages(captured,chat,id);
CREATE INDEX IF NOT EXISTS archive_deleted ON messages(is_deleted,deleted_at);
CREATE INDEX IF NOT EXISTS archive_history_age ON message_history(at);
CREATE INDEX IF NOT EXISTS archive_attachment_message ON attachments(chat,id);
CREATE TRIGGER IF NOT EXISTS remove_archived_parts AFTER DELETE ON messages BEGIN
DELETE FROM attachments WHERE chat=OLD.chat AND id=OLD.id;
DELETE FROM media WHERE chat=OLD.chat AND id=OLD.id;
DELETE FROM message_history WHERE chat=OLD.chat AND id=OLD.id;
END;")?;
    Ok(())
}
pub(crate) fn apply(db: &Connection, s: &Json) -> Result<()> {
    let days = id(&s["archiveDays"]);
    if matches!(days, 7 | 30 | 90 | 365) {
        db.execute(
            "DELETE FROM messages WHERE captured < unixepoch()-?*86400",
            [days],
        )?;
    }
    let mb = id(&s["archiveMB"]);
    if matches!(mb, 64 | 256 | 1024) {
        bytes(db, mb * 1024 * 1024)?;
    }
    Ok(())
}
pub(super) fn bytes(db: &Connection, quota: i64) -> Result<()> {
    // Most periodic checks don't need to sort; length(BLOB) is metadata-only in SQLite.
    let total:i64=db.query_row("SELECT (SELECT COALESCE(SUM(length(data)),0) FROM messages)+(SELECT COALESCE(SUM(length(data)),0) FROM message_history)+(SELECT COALESCE(SUM(length(data)),0) FROM media)",[],|r|r.get(0))?;
    if total > quota {
        db.execute("WITH sizes AS (SELECT m.rowid rid,m.captured,m.chat,m.id,length(m.data)+
        COALESCE((SELECT SUM(length(h.data)) FROM message_history h WHERE h.chat=m.chat AND h.id=m.id),0)+
        COALESCE((SELECT length(f.data) FROM media f WHERE f.chat=m.chat AND f.id=m.id),0) n FROM messages m),
        ranked AS (SELECT rid,SUM(n) OVER (ORDER BY captured DESC,chat DESC,id DESC ROWS UNBOUNDED PRECEDING) running FROM sizes)
        DELETE FROM messages WHERE rowid IN (SELECT rid FROM ranked WHERE running>?)",[quota])?;
    }
    Ok(())
}
