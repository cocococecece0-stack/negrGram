// Native boundary for queries originating in the WebView. The worker also
// receives trusted internal TDLib requests (file picker, close, boot).
use crate::models::{kind, Json};
use serde_json::json;
const BAD: &str = "Недопустимый запрос";
fn short(v: &Json, max: usize) -> bool {
    v.as_str().is_some_and(|s| s.len() <= max)
}
fn int(v: &Json, a: i64, b: i64) -> bool {
    v.as_i64().is_some_and(|n| (a..=b).contains(&n))
}
fn list(v: &Json, max: usize) -> bool {
    v.as_array().is_some_and(|l| {
        !l.is_empty() && l.len() <= max && l.iter().all(|n| int(n, 1, 9_007_199_254_740_991))
    })
}
fn bounded(v: &Json, depth: u8, n: &mut usize) -> bool {
    if depth == 0 || *n == 0 {
        return false;
    }
    *n -= 1;
    match v {
        Json::Object(o) => {
            o.len() <= 64
                && o.iter()
                    .all(|(k, v)| k.len() <= 80 && bounded(v, depth - 1, n))
        }
        Json::Array(a) => a.len() <= 1024 && a.iter().all(|v| bounded(v, depth - 1, n)),
        Json::String(s) => s.len() <= 16 * 1024,
        _ => true,
    }
}
fn extra(v: &Json) -> bool {
    // Worker-generated correlation keys must never be accepted from JS.
    match v {
        Json::Null | Json::Number(_) => true,
        Json::String(s) => s.len() <= 1024,
        Json::Object(o) => {
            o.len() <= 5
                && o.iter().all(|(k, v)| match k.as_str() {
                    "chat_id" => v.is_i64(),
                    "context" => v.is_boolean(),
                    "historyRun" => int(v, 0, 9_007_199_254_740_991),
                    "sent" | "edit" | "auth" | "find" | "exportId" | "msgAction" | "lookup"
                    | "actionToken" | "contacts" | "openCommand" | "action" => short(v, 128),
                    _ => false,
                })
        }
        _ => false,
    }
}
pub fn validated(mut q: Json) -> Result<Json, String> {
    if !extra(&q["@extra"]) {
        return Err(BAD.into());
    }
    let k = kind(&q).to_owned();
    if k == "proxy" {
        return crate::proxy::validated(&q);
    }
    if k == "settings" {
        return Ok(json!({"@type":"settings","value":crate::transfer::settings(&q["value"])?}));
    }
    let valid = match k.as_str() {
        "params" => {
            int(&q["id"], 1, i32::MAX as i64)
                && q["hash"]
                    .as_str()
                    .is_some_and(|s| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        }
        "setAuthenticationPhoneNumber" => {
            let ok = q["phone_number"].as_str().is_some_and(|s| {
                (3..=64).contains(&s.len())
                    && s.bytes()
                        .all(|b| b.is_ascii_digit() || b"+() -".contains(&b))
            });
            q = json!({"@type":k,"phone_number":q["phone_number"],"@extra":q["@extra"]});
            ok
        }
        "checkAuthenticationCode" => short(&q["code"], 128) && q["code"] != "",
        "checkAuthenticationPassword" => short(&q["password"], 4096) && q["password"] != "",
        "voice" => {
            let ok = q["chat_id"].as_i64().is_some_and(|i| i != 0)
                && int(&q["duration"], 0, 600)
                && short(&q["audio"], 22_369_624);
            if !ok {
                return Err(BAD.into());
            }
            return Ok(
                json!({"@type":"voice","audio":q["audio"],"chat_id":q["chat_id"],"duration":q["duration"]}),
            );
        }
        "pasteAttachment" => {
            let ok = q["chat_id"]
                .as_i64()
                .is_some_and(|n| n != 0 && n.unsigned_abs() <= 9_007_199_254_740_991)
                && q["name"]
                    .as_str()
                    .is_some_and(crate::media_input::safe_name)
                && q["photo"].is_boolean()
                && crate::media_input::valid_caption(&q["caption"])
                && short(&q["data"], crate::media_input::MAX_BYTES.div_ceil(3) * 4)
                && !q["data"].as_str().unwrap_or("").is_empty();
            if !ok
                || !q["@extra"]["lookup"]
                    .as_str()
                    .is_some_and(|s| !s.is_empty() && s.len() <= 64)
            {
                return Err(BAD.into());
            }
            return Ok(
                json!({"@type":k,"chat_id":q["chat_id"],"name":q["name"],"photo":q["photo"],"data":q["data"],"caption":q["caption"],"@extra":q["@extra"]}),
            );
        }
        "sendShelfItem" => {
            matches!(q["kind"].as_str(), Some("sticker" | "animation"))
                && int(&q["file_id"], 1, i32::MAX as i64)
                && q["chat_id"].as_i64().is_some_and(|n| n != 0)
        }
        "getUserFullInfo" => int(&q["user_id"], 1, 9_007_199_254_740_991),
        "getBasicGroup" | "getBasicGroupFullInfo" => {
            int(&q["basic_group_id"], 1, 9_007_199_254_740_991)
        }
        "getSupergroup" | "getSupergroupFullInfo" => {
            int(&q["supergroup_id"], 1, 9_007_199_254_740_991)
        }
        "getInstalledStickerSets" => {
            return Ok(
                json!({"@type":k,"sticker_type":{"@type":"stickerTypeRegular"},"@extra":q["@extra"]}),
            )
        }
        "getStickerSet" => q["set_id"]
            .as_str()
            .is_some_and(|s| s.parse::<i64>().is_ok_and(|v| v > 0)),
        "getRecentStickers" | "getSavedAnimations" => {
            return Ok(json!({"@type":k,"is_attached":false,"@extra":q["@extra"]}))
        }
        "attach" => {
            if !q["chat_id"]
                .as_i64()
                .is_some_and(|i| i != 0 && i.unsigned_abs() <= 9_007_199_254_740_991)
                || !(q["photo"].is_null() || q["photo"].is_boolean())
                || !crate::media_input::valid_caption(&q["caption"])
            {
                return Err(BAD.into());
            }
            return Ok(
                json!({"@type":"attach","chat_id":q["chat_id"],"photo":q["photo"]==true,
                "caption":q["caption"],"@extra":q["@extra"]}),
            );
        }
        "getChatHistory" | "getChats" | "loadChats" | "searchChatMessages" | "searchContacts"
        | "searchMessages" | "searchChats" => {
            int(&q["limit"], 1, 100) && (q["query"].is_null() || short(&q["query"], 1024))
        }
        "searchPublicChat" => q["username"].as_str().is_some_and(|s| {
            !s.is_empty()
                && s.len() <= 64
                && s.bytes().all(|b| b == b'_' || b.is_ascii_alphanumeric())
        }),
        "viewMessages" => {
            list(&q["message_ids"], 100) && q["chat_id"].as_i64().is_some_and(|n| n != 0)
        }
        "setNetworkType" => matches!(kind(&q["type"]), "networkTypeNone" | "networkTypeOther"),
        "getStorageStatisticsFast" => q
            .as_object()
            .is_some_and(|o| o.keys().all(|k| matches!(k.as_str(), "@type" | "@extra"))),
        "cancelDownloadFile" => {
            int(&q["file_id"], 1, i32::MAX as i64) && q["only_if_pending"] == false
        }
        "downloadFile" => {
            int(&q["file_id"], 1, i32::MAX as i64)
                && int(&q["priority"], 1, 32)
                && q["synchronous"] != true
        }
        "sendChatAction" => matches!(
            kind(&q["action"]),
            "chatActionTyping" | "chatActionCancel" | "chatActionRecordingVoiceNote"
        ),
        "workspaceVault"
        | "timeline"
        | "archive"
        | "history"
        | "clear"
        | "getChat"
        | "getMe"
        | "getUser"
        | "getChatFolder"
        | "getMessage"
        | "openMessageContent"
        | "loadActiveStories"
        | "openStory"
        | "getStory"
        | "closeStory"
        | "createPrivateChat"
        | "sendMessage"
        | "editMessageText"
        | "forwardMessages"
        | "getMessageAvailableReactions"
        | "addMessageReaction"
        | "removeMessageReaction"
        | "setPollAnswer"
        | "refreshAfterLock" => true,
        _ => false,
    };
    if !valid || !bounded(&q, 12, &mut 4096) {
        return Err(BAD.into());
    }
    Ok(q)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn history_correlation_is_bounded_and_native_picker_keeps_caption() {
        let q = json!({"@type":"getChatHistory","chat_id":17,"limit":50,"@extra":{"chat_id":17,"historyRun":9,"action":"historyInitial"}});
        assert_eq!(validated(q.clone()).unwrap()["@extra"]["historyRun"], 9);
        let mut too_large = q.clone();
        too_large["@extra"]["historyRun"] = json!(9_007_199_254_740_992i64);
        assert!(validated(too_large).is_err());
        let mut negative = q;
        negative["@extra"]["historyRun"] = json!(-1);
        assert!(validated(negative).is_err());
        let q = json!({"@type":"attach","chat_id":17,"photo":true,"caption":"Фото 📸","path":"/hidden/session","@extra":{"lookup":"request-1"}});
        let clean = validated(q).unwrap();
        assert_eq!(clean["caption"], "Фото 📸");
        assert_eq!(clean["@extra"]["lookup"], "request-1");
        assert!(clean.get("path").is_none());
        let mut too_long = clean.clone();
        too_long["caption"] = json!("😀".repeat(513));
        assert!(validated(too_long).is_err());
    }
    #[test]
    fn private_auth_and_files_do_not_cross_ipc() {
        for name in [
            "setTdlibParameters",
            "setOption",
            "deleteFile",
            "logOut",
            "close",
            "destroy",
            "execute",
            "getProxies",
            "addProxy",
            "enableProxy",
            "disableProxy",
            "removeProxy",
            "pingProxy",
        ] {
            assert!(validated(json!({"@type":name})).is_err());
        }
        for reserved in [
            "authRequest",
            "avatarDownload",
            "voice",
            "authStep",
            "ngProxy",
        ] {
            assert!(validated(json!({"@type":"getMe","@extra":{(reserved):1}})).is_err());
        }
        assert!(validated(json!({"@type":"downloadFile","file_id":0,"priority":20})).is_err());
        assert!(
            validated(json!({"@type":"setNetworkType","type":{"@type":"networkTypeProxy"}}))
                .is_err()
        );
        assert!(validated(json!({"@type":"getChatHistory","limit":101})).is_err());
        let q=validated(json!({"@type":"setAuthenticationPhoneNumber","phone_number":"+380 999 999","settings":{"authentication_tokens":["sensitive"]}})).unwrap();
        assert!(q.get("settings").is_none());
    }
}
