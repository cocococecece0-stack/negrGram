//! Incremental export of a single, read-only SQLite snapshot. No media bytes or
//! raw TDLib objects (which may contain local paths) are written to plaintext.
use super::{kind, walk_events, Connection, Json, Result};
use std::io::Write;
pub(crate) fn write(
    db: &Connection,
    q: &Json,
    fmt: &str,
    w: &mut dyn Write,
    check: impl Fn() -> Result<()>,
) -> Result<usize> {
    match fmt {
        "json"=>w.write_all(b"[\n")?,
        "html"=>w.write_all(b"<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'\"><title>negrGram archive</title><main>")?,
        "txt"=>(), _=>return Err("Неверный формат".into())
    }
    let mut n = 0;
    walk_events(db, q, |row| {
        if n % 32 == 0 {
            check()?;
        }
        let c = &row["content"];
        let text = c["text"]["text"]
            .as_str()
            .or(c["caption"]["text"].as_str())
            .or(c["document"]["file_name"].as_str())
            .unwrap_or("");
        let clean = serde_json::json!({"chat_id":row["chat_id"],"message_id":row["id"],"observed_at_unix":row["at"],"event":row["event"],"content_type":kind(c),"text":text});
        if fmt == "json" {
            if n > 0 {
                w.write_all(b",\n")?;
            }
            serde_json::to_writer(&mut *w, &clean)?;
        } else {
            let line = format!(
                "{} · {} · chat {} / {}\n{}\n\n",
                row["at"],
                row["event"].as_str().unwrap_or(""),
                row["chat_id"],
                row["id"],
                text
            );
            if fmt == "html" {
                write!(
                    w,
                    "<pre>{}</pre>\n",
                    line.replace('&', "&amp;")
                        .replace('<', "&lt;")
                        .replace('>', "&gt;")
                )?;
            } else {
                w.write_all(line.as_bytes())?;
            }
        }
        n += 1;
        Ok(true)
    })?;
    if fmt == "json" {
        w.write_all(b"\n]\n")?;
    } else if fmt == "html" {
        w.write_all(b"</main>\n")?;
    }
    Ok(n)
}
