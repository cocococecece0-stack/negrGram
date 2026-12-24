use super::{models::*, storage};
use serde_json::json;
use std::{
    ffi::{c_char, CStr, CString},
    path::PathBuf,
    sync::mpsc,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};
pub fn td_send_middleware(q: &Json, s: &Json, reply: bool) -> bool {
    if !flag(s, "ghost") {
        return true;
    }
    match kind(q) {
        "viewMessages" => !flag(s, "unread") || (reply && flag(s, "onReply")),
        "sendChatAction" => !flag(s, "typing"),
        "setOption" => !(flag(s, "freeze") && q["name"] == "online" && flag(&q["value"], "value")),
        "openStory" | "closeStory" => !flag(s, "stories"),
        "openMessageContent" => !flag(s, "silent"),
        _ => true,
    }
}
pub fn run(
    app: &AppHandle,
    root: PathBuf,
    rx: mpsc::Receiver<Json>,
    mut s: Json,
) -> Result<(), Box<dyn std::error::Error>> {
    let lib = unsafe { libloading::Library::new(app.path().resource_dir()?.join("tdjson.bin"))? };
    // Native thread-local destructors can run after td_json_client_destroy.
    let lib = Box::leak(Box::new(lib));
    let (client, send, recv, destroy) = unsafe {
        let create =
            lib.get::<unsafe extern "C" fn() -> *mut std::ffi::c_void>(b"td_json_client_create")?;
        (
            create(),
            lib.get::<unsafe extern "C" fn(*mut std::ffi::c_void, *const c_char)>(
                b"td_json_client_send",
            )?,
            lib.get::<unsafe extern "C" fn(*mut std::ffi::c_void, f64) -> *const c_char>(
                b"td_json_client_receive",
            )?,
            lib.get::<unsafe extern "C" fn(*mut std::ffi::c_void)>(b"td_json_client_destroy")?,
        )
    };
    let push = |q: Json, s: &Json, reply: bool| {
        if td_send_middleware(&q, s, reply) {
            let msg = CString::new(q.to_string()).unwrap();
            unsafe { send(client, msg.as_ptr()) }
        }
    };
    let (tx, events) = mpsc::channel();
    let handle = app.clone();
    let dir = root.clone();
    let opts = s.clone();
    let worker = std::thread::spawn(move || {
        if let Err(e) = storage::worker(&handle, dir, events, opts) {
            let _ = handle.emit("failure", e.to_string());
        }
    });
    let online = |s: &Json| json!({"@type":"setOption","name":"online","value":{"@type":"optionValueBoolean","value":!(flag(s,"ghost")&&flag(s,"freeze"))}});
    push(
        json!({"@type":"setLogVerbosityLevel","new_verbosity_level":0}),
        &s,
        false,
    );
    let mut voices = std::collections::HashMap::new();
    let mut seq = 0i64;
    let mut ready = false;
    let mut credentials = None;
    let api = keyring::Entry::new("app.negrgram.desktop", "telegram-app");
    let mut reuse = true;
    let mut pending = std::collections::HashMap::new();
    push(json!({"@type":"getAuthorizationState"}), &s, false);
    loop {
        for q in rx.try_iter().take(100) {
            match kind(&q) {
                "close" => push(q, &s, false),
                "viewMessages" if !td_send_middleware(&q, &s, false) => {
                    pending.insert(id(&q["chat_id"]), q);
                }
                "settings" => {
                    s = q["value"].clone();
                    if ready {
                        push(online(&s), &s, false)
                    }
                    tx.send(q)?;
                }
                "timeline" | "archive" | "history" | "clear" => tx.send(q)?,
                "voice" => {
                    use base64::{engine::general_purpose::STANDARD, Engine};
                    use std::io::Write;
                    let Ok(data) = STANDARD.decode(q["audio"].as_str().unwrap_or("")) else {
                        continue;
                    };
                    if data.len() > 16 * 1024 * 1024
                        || !data.starts_with(b"OggS")
                        || !data.windows(8).take(128).any(|b| b == b"OpusHead")
                    {
                        app.emit("failure", "Некорректный формат Opus")?;
                        continue;
                    }
                    let mut file = tempfile::Builder::new().suffix(".ogg").tempfile_in(&root)?;
                    file.write_all(&data)?;
                    file.flush()?;
                    seq += 1;
                    push(
                        json!({"@type":"sendMessage","@extra":{"voice":seq},"chat_id":q["chat_id"],"input_message_content":{"@type":"inputMessageVoiceNote","voice_note":{"@type":"inputVoiceNote","voice_note":{"@type":"inputFileLocal","path":file.path()},"waveform":"","duration":q["duration"]},"caption":{"@type":"formattedText","text":""}}}),
                        &s,
                        false,
                    );
                    voices.insert(-seq, file);
                }
                "attach" => {
                    use tauri_plugin_dialog::DialogExt;
                    let addr = app.state::<Client>().0.clone();
                    app.dialog().file().pick_file(move |path| {
                        let Some(p) = path.and_then(|p|p.into_path().ok()) else {return};
                        let file=json!({"@type":"inputFileLocal","path":p});
                        let content=if flag(&q,"photo"){
                            json!({"@type":"inputMessagePhoto","photo":file})
                        }else{
                            json!({"@type":"inputMessageDocument","document":file})
                        };
                        let _=addr.send(json!({"@type":"sendMessage","chat_id":q["chat_id"],"input_message_content":content}));
                    });
                }
                "params" => {
                    if !q["id"]
                        .as_i64()
                        .is_some_and(|x| x > 0 && x <= i32::MAX as i64)
                        || !q["hash"].as_str().is_some_and(|x| {
                            x.len() == 32 && x.bytes().all(|b| b.is_ascii_hexdigit())
                        })
                    {
                        app.emit("failure", "Проверьте api_id и api_hash")?;
                        continue;
                    }
                    credentials = Some(json!({"id":q["id"],"hash":q["hash"]}));
                    push(
                        json!({"@type":"setTdlibParameters","@extra":"parameters","database_directory":root.join("db"),"files_directory":root.join("media"),"use_message_database":true,"use_chat_info_database":true,"api_id":q["id"],"api_hash":q["hash"],"system_language_code":"ru","device_model":"Desktop","application_version":env!("CARGO_PKG_VERSION")}),
                        &s,
                        false,
                    );
                }
                "sendMessage"
                | "setAuthenticationPhoneNumber"
                | "checkAuthenticationCode"
                | "checkAuthenticationPassword"
                | "getChats"
                | "getMe"
                | "loadChats"
                | "getChatHistory"
                | "getMessage"
                | "getChat"
                | "searchChatMessages"
                | "searchMessages"
                | "searchChats"
                | "createPrivateChat"
                | "viewMessages"
                | "sendChatAction"
                | "openMessageContent"
                | "loadActiveStories"
                | "getStory"
                | "closeStory"
                | "setNetworkType"
                | "openStory"
                | "downloadFile"
                | "getChatFolder"
                | "getUser" => push(q, &s, false),
                _ => (),
            }
        }
        let raw = unsafe { recv(client, Duration::from_millis(20).as_secs_f64()) };
        if raw.is_null() {
            continue;
        }
        let mut v: Json = serde_json::from_slice(unsafe { CStr::from_ptr(raw) }.to_bytes())?;
        if let Some(n) = v["@extra"]["voice"].as_i64() {
            if let Some(file) = voices.remove(&-n) {
                if kind(&v) == "message" {
                    voices.insert(id(&v["id"]), file);
                }
            }
        }
        if matches!(
            kind(&v),
            "updateMessageSendSucceeded" | "updateMessageSendFailed"
        ) {
            voices.remove(&id(&v["old_message_id"]));
        }
        match kind(&v) {
            "error" if v["@extra"] == "parameters" && !ready => {
                tx.send(json!({"@type":"updateAuthorizationState","authorization_state":{"@type":"authorizationStateWaitTdlibParameters"}}))?;
                credentials = None;
            }
            "updateNotificationGroup" => {
                if notify(&v)
                    && app
                        .get_webview_window("main")
                        .is_some_and(|w| !w.is_focused().unwrap_or(false))
                {
                    use tauri_plugin_notification::NotificationExt;
                    let _ = app
                        .notification()
                        .builder()
                        .title("negrGram")
                        .body("Новое сообщение")
                        .show();
                }
                continue;
            }
            "updateAuthorizationState" => {
                let state = kind(&v["authorization_state"]);
                if state == "authorizationStateWaitTdlibParameters" && reuse {
                    reuse = false;
                    if let Some(mut params) = api
                        .as_ref()
                        .ok()
                        .and_then(|entry| entry.get_password().ok())
                        .and_then(|x| serde_json::from_str::<Json>(&x).ok())
                        .filter(|x| x.is_object())
                    {
                        params["@type"] = json!("params");
                        let _ = app.state::<Client>().0.send(params);
                        continue;
                    }
                }
                ready = state == "authorizationStateReady";
                if ready {
                    if let (Some(params), Ok(entry)) = (credentials.take(), &api) {
                        let _ = entry.set_password(&params.to_string());
                    }
                    // TDLib defaults to zero notification groups, which disables updates.
                    push(
                        json!({"@type":"setOption","name":"notification_group_count_max","value":{"@type":"optionValueInteger","value":25}}),
                        &s,
                        false,
                    );
                    push(online(&s), &s, false)
                }
            }
            "updateMessageSendSucceeded" if flag(&s, "ghost") && flag(&s, "onReply") => {
                if let Some(q) = pending.remove(&id(&v["message"]["chat_id"])) {
                    push(q, &s, true);
                }
            }
            "updateNewChat" => {
                let c = &mut v["chat"];
                c["positions"] = json!([]);
            }
            "updateChatPosition" | "updateOption" | "updateUserStatus" => continue,
            _ => (),
        }
        if kind(&v).starts_with("update")
            && !matches!(
                kind(&v),
                "updateAuthorizationState"
                    | "updateConnectionState"
                    | "updateChatActiveStories"
                    | "updateStoryDeleted"
                    | "updateNewChat"
                    | "updateChatLastMessage"
                    | "updateChatReadInbox"
                    | "updateChatReadOutbox"
                    | "updateChatFolders"
                    | "updateChatTitle"
                    | "updateChatPhoto"
                    | "updateNewMessage"
                    | "updateMessageSendSucceeded"
                    | "updateMessageSendFailed"
                    | "updateDeleteMessages"
                    | "updateMessageContent"
                    | "updateMessageEdited"
                    | "updateFile"
                    | "updateUser"
                    | "updateChatAction"
            )
        {
            continue;
        }
        let closed = kind(&v["authorization_state"]) == "authorizationStateClosed";
        tx.send(v)?;
        if closed {
            break;
        }
    }
    unsafe { destroy(client) };
    drop(tx);
    let _ = worker.join();
    let switching = app
        .state::<super::security::Guard>()
        .lock()
        .unwrap()
        .switching;
    if switching {
        app.restart()
    }
    app.exit(0);
    Ok(())
}
#[test]
fn privacy() {
    let s = json!({"ghost":true,"unread":true,"onReply":true,"silent":true,"stories":true,"typing":true,"freeze":true});
    for name in [
        "viewMessages",
        "openMessageContent",
        "openStory",
        "closeStory",
        "sendChatAction",
        "setOption",
    ] {
        let q = json!({"@type":name,"name":"online","value":{"value":true}});
        assert!(!td_send_middleware(&q, &s, false));
        assert_eq!(td_send_middleware(&q, &s, true), name == "viewMessages");
    }
}

#[test]
fn bootstrap_tdjson() {
    unsafe {
        let lib = libloading::Library::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tdjson.bin"),
        )
        .unwrap();
        let lib = Box::leak(Box::new(lib));
        type Ptr = *mut std::ffi::c_void;
        let create = lib
            .get::<unsafe extern "C" fn() -> Ptr>(b"td_json_client_create")
            .unwrap();
        let send = lib
            .get::<unsafe extern "C" fn(Ptr, *const c_char)>(b"td_json_client_send")
            .unwrap();
        let recv = lib
            .get::<unsafe extern "C" fn(Ptr, f64) -> *const c_char>(b"td_json_client_receive")
            .unwrap();
        let destroy = lib
            .get::<unsafe extern "C" fn(Ptr)>(b"td_json_client_destroy")
            .unwrap();
        let client = create();
        send(client, c"{\"@type\":\"getAuthorizationState\"}".as_ptr());
        let mut ok = false;
        for _ in 0..100 {
            let raw = recv(client, 0.1);
            if !raw.is_null() {
                let value: Json = serde_json::from_slice(CStr::from_ptr(raw).to_bytes()).unwrap();
                if kind(&value["authorization_state"]) == "authorizationStateWaitTdlibParameters" {
                    ok = true;
                    break;
                }
            }
        }
        destroy(client);
        assert!(ok)
    }
}

// TDLib already applies per-chat and scope notification rules.
fn notify(v: &Json) -> bool {
    v["notification_sound_id"]
        .to_string()
        .trim_matches('"')
        .parse::<i64>()
        .unwrap_or(0)
        != 0
        && v["added_notifications"].as_array().is_some_and(|a| {
            a.iter().any(|n| {
                kind(&n["type"]) == "notificationTypeNewMessage"
                    && !flag(&n["type"]["message"], "is_outgoing")
                    && !flag(&n["type"]["message"], "disable_notification")
            })
        })
}
#[test]
fn muted() {
    let mut v = json!({"notification_sound_id":0,"added_notifications":[{"type":{"@type":"notificationTypeNewMessage"}}]});
    assert!(!notify(&v));
    v["notification_sound_id"] = json!("-1");
    assert!(notify(&v));
}
