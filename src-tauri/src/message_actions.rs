// Only these user-initiated operations may originate from the message surface.
// Rebuild each request from whitelisted fields instead of forwarding nested TDLib inputs.
use crate::models::{kind, Json};
use serde_json::json;
const BAD: &str = "Недопустимые параметры сообщения";
fn integer(v: &Json) -> Result<i64, String> {
    v.as_i64()
        .filter(|n| (-9007199254740991..=9007199254740991).contains(n))
        .ok_or_else(|| BAD.into())
}
fn chat(v: &Json) -> Result<i64, String> {
    let n = integer(v)?;
    if n != 0 {
        Ok(n)
    } else {
        Err(BAD.into())
    }
}
fn msg(v: &Json) -> Result<i64, String> {
    let n = integer(v)?;
    if n > 0 {
        Ok(n)
    } else {
        Err(BAD.into())
    }
}
fn formatted(v: &Json, limit: usize) -> Result<Json, String> {
    let s = v["text"]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.len() <= limit * 4)
        .ok_or(BAD)?;
    let utf16: Vec<u16> = s.encode_utf16().collect();
    if utf16.len() > limit {
        return Err(BAD.into());
    }
    let boundary =
        |i: usize| i == utf16.len() || utf16.get(i).is_some_and(|c| !(0xdc00..=0xdfff).contains(c));
    let mut result = Vec::new();
    if !v["entities"].is_null() {
        let entities = v["entities"]
            .as_array()
            .filter(|a| a.len() <= 256)
            .ok_or(BAD)?;
        for e in entities {
            let a = e["offset"]
                .as_u64()
                .filter(|n| *n <= limit as u64)
                .ok_or(BAD)? as usize;
            let n = e["length"]
                .as_u64()
                .filter(|n| *n > 0 && *n <= limit as u64)
                .ok_or(BAD)? as usize;
            if a + n > utf16.len() || !boundary(a) || !boundary(a + n) {
                return Err(BAD.into());
            }
            let typ = &e["type"];
            let t = match kind(typ) {
                k @ ("textEntityTypeBold"
                | "textEntityTypeItalic"
                | "textEntityTypeUnderline"
                | "textEntityTypeStrikethrough"
                | "textEntityTypeSpoiler"
                | "textEntityTypeCode"
                | "textEntityTypePre"
                | "textEntityTypeBlockQuote"
                | "textEntityTypeExpandableBlockQuote") => json!({"@type":k}),
                "textEntityTypePreCode" => {
                    json!({"@type":kind(typ),"language":typ["language"].as_str().filter(|s|s.len()<=64).ok_or(BAD)?})
                }
                "textEntityTypeTextUrl" => {
                    let url = typ["url"]
                        .as_str()
                        .filter(|s| {
                            s.len() <= 2048
                                && !s.chars().any(char::is_control)
                                && (s.starts_with("https://") || s.starts_with("http://"))
                        })
                        .ok_or(BAD)?;
                    json!({"@type":kind(typ),"url":url})
                }
                "textEntityTypeMentionName" => {
                    json!({"@type":kind(typ),"user_id":msg(&typ["user_id"])?})
                }
                "textEntityTypeCustomEmoji" => {
                    let id = typ["custom_emoji_id"]
                        .as_str()
                        .filter(|v| v.parse::<i64>().is_ok_and(|i| i != 0))
                        .ok_or(BAD)?;
                    json!({"@type":kind(typ),"custom_emoji_id":id})
                }
                // TDLib detects mentions, email addresses, URLs etc. from plain text.
                _ => continue,
            };
            result.push(json!({"offset":a,"length":n,"type":t}));
        }
    }
    Ok(json!({"@type":"formattedText","text":s,"entities":result}))
}
pub fn validated(q: Json) -> Result<Json, String> {
    let k = kind(&q);
    let (mut out, tag) = match k {
        "sendMessage" | "editMessageText" => {
            let c = &q["input_message_content"];
            if kind(c) != "inputMessageText" {
                return Err(BAD.into());
            }
            let mut o = json!({"@type":k,"chat_id":chat(&q["chat_id"])?,"input_message_content":{"@type":"inputMessageText","text":formatted(&c["text"],4096)?}});
            if k == "editMessageText" {
                o["message_id"] = json!(msg(&q["message_id"])?);
            } else if !q["reply_to"].is_null() {
                let r = &q["reply_to"];
                if kind(r) != "inputMessageReplyToMessage" {
                    return Err(BAD.into());
                }
                let mut reply = json!({"@type":kind(r),"message_id":msg(&r["message_id"])?});
                if !r["quote"].is_null() {
                    let quote = &r["quote"];
                    let p = quote["position"]
                        .as_u64()
                        .filter(|p| *p <= 1_000_000)
                        .ok_or(BAD)?;
                    if kind(quote) != "inputTextQuote" {
                        return Err(BAD.into());
                    }
                    reply["quote"] = json!({"@type":"inputTextQuote","text":formatted(&quote["text"],1024)?,"position":p});
                }
                o["reply_to"] = reply;
            }
            (o, if k == "sendMessage" { "sent" } else { "edit" })
        }
        "forwardMessages" => {
            let a = q["message_ids"]
                .as_array()
                .filter(|a| !a.is_empty() && a.len() <= 100)
                .ok_or(BAD)?;
            let ids: Vec<_> = a.iter().map(msg).collect::<Result<_, _>>()?;
            if !ids.windows(2).all(|p| p[0] < p[1]) {
                return Err(BAD.into());
            }
            // Never fall back to send_copy or rebuild protected contents.
            (
                json!({"@type":k,"chat_id":chat(&q["chat_id"])?,"from_chat_id":chat(&q["from_chat_id"])?,"message_ids":ids,"send_copy":false,"remove_caption":false}),
                "msgAction",
            )
        }
        "getMessageAvailableReactions"
        | "addMessageReaction"
        | "removeMessageReaction"
        | "setPollAnswer" => {
            let mut o = json!({"@type":k,"chat_id":chat(&q["chat_id"])?,"message_id":msg(&q["message_id"])?});
            if k == "getMessageAvailableReactions" {
                o["row_size"] = json!(8);
            } else if k == "setPollAnswer" {
                let a = q["option_ids"]
                    .as_array()
                    .filter(|a| a.len() <= 100)
                    .ok_or(BAD)?;
                let ids = a
                    .iter()
                    .map(|v| v.as_u64().filter(|i| *i < 100))
                    .collect::<Option<Vec<_>>>()
                    .ok_or(BAD)?;
                if !ids.windows(2).all(|p| p[0] < p[1]) {
                    return Err(BAD.into());
                }
                o["option_ids"] = json!(ids);
            } else {
                let t = &q["reaction_type"];
                let emoji = t["emoji"]
                    .as_str()
                    .filter(|s| !s.is_empty() && s.len() <= 64 && !s.chars().any(char::is_control))
                    .ok_or(BAD)?;
                if kind(t) != "reactionTypeEmoji" {
                    return Err(BAD.into());
                }
                o["reaction_type"] = json!({"@type":"reactionTypeEmoji","emoji":emoji});
                if k == "addMessageReaction" {
                    o["is_big"] = false.into();
                    o["update_recent_reactions"] = true.into();
                }
            }
            (o, "msgAction")
        }
        _ => return Ok(q),
    };
    if !q["@extra"].is_null() {
        let token = q["@extra"][tag]
            .as_str()
            .filter(|s| {
                !s.is_empty()
                    && s.len() <= 64
                    && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            })
            .ok_or(BAD)?;
        out["@extra"] = json!({(tag):token});
    }
    Ok(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strips_unapproved_forward_flags_and_metadata() {
        let q = json!({"@type":"forwardMessages","from_chat_id":1,"chat_id":-2,"message_ids":[10,20],"send_copy":true,"options":{"paid_message_star_count":99},"@extra":{"msgAction":"abc","vault":true}});
        let r = validated(q).unwrap();
        assert_eq!(r["send_copy"], false);
        assert!(r.get("options").is_none());
        assert_eq!(r["@extra"], json!({"msgAction":"abc"}));
        assert!(validated(
            json!({"@type":"forwardMessages","from_chat_id":1,"chat_id":2,"message_ids":[2,1]})
        )
        .is_err());
    }
    #[test]
    fn validates_text_boundaries_and_no_local_file_inputs() {
        let e = |offset| json!({"text":"🦊ok","entities":[{"type":{"@type":"textEntityTypeBold"},"offset":offset,"length":1}]});
        assert!(formatted(&e(1), 4096).is_err());
        assert!(formatted(&e(2), 4096).is_ok());
        assert!(validated(json!({"@type":"sendMessage","chat_id":1,"input_message_content":{"@type":"inputMessageDocument","document":{"@type":"inputFileLocal","path":"test"}}})).is_err());
    }
    #[test]
    fn excludes_paid_reactions_and_duplicate_votes() {
        assert!(validated(json!({"@type":"addMessageReaction","chat_id":1,"message_id":2,"reaction_type":{"@type":"reactionTypePaid","emoji":"x"}})).is_err());
        assert!(validated(
            json!({"@type":"setPollAnswer","chat_id":1,"message_id":2,"option_ids":[1,1]})
        )
        .is_err());
    }
}
