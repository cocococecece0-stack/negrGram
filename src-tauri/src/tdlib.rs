mod auth_flow;
use super::{models::*, storage};
use auth_flow::{AuthFlow, Step};
use serde_json::json;
use std::{
    ffi::{c_char, CStr, CString},
    path::PathBuf,
    sync::mpsc,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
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
// Both optional private-build values and saved values go through exactly the
// same validation and coordinator as manual input. Never log the values.
fn valid_parameters(q: &Json) -> bool {
    q["id"]
        .as_i64()
        .is_some_and(|n| (1..=i32::MAX as i64).contains(&n))
        && q["hash"]
            .as_str()
            .is_some_and(|h| h.len() == 32 && h.bytes().all(|b| b.is_ascii_hexdigit()))
}
fn build_parameters() -> Option<Json> {
    let id = option_env!("NEGRGRAM_TDLIB_API_ID")?.parse::<i32>().ok()?;
    let hash = option_env!("NEGRGRAM_TDLIB_API_HASH")?;
    let q = json!({"id":id,"hash":hash});
    valid_parameters(&q).then_some(q)
}
fn auth_request(
    step: Step,
    serial: u64,
    mut input: Json,
    root: &std::path::Path,
) -> Result<Json, Json> {
    let mut extra = json!({"authRequest":serial, "authStep":step.label()});
    if let Some(tag) = input["@extra"]["auth"].as_str() {
        extra["auth"] = json!(tag);
    }
    if step == Step::Parameters {
        if !valid_parameters(&input) {
            return Err(
                json!({"@type":"error","code":400,"message":"Проверьте api_id и api_hash","@extra":extra}),
            );
        }
        input = json!({
            "@type":"setTdlibParameters",
            "database_directory":root.join("db"),
            "files_directory":root.join("media"),
            "use_message_database":true,
            "use_chat_info_database":true,
            "api_id":input["id"], "api_hash":input["hash"],
            "system_language_code":"ru","device_model":"Desktop",
            "application_version":env!("CARGO_PKG_VERSION")
        });
    }
    input["@extra"] = extra;
    Ok(input)
}
pub fn run(
    app: &AppHandle,
    root: PathBuf,
    rx: mpsc::Receiver<Json>,
    mut s: Json,
    session: crate::session::Session,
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
    let storage_session = session.clone();
    let worker = std::thread::spawn(move || {
        if let Err(e) = storage::worker(&handle, dir, events, opts, storage_session.clone()) {
            let _ = storage_session.failure(&handle, e);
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
    let mut closing = false;
    let mut reuse = true;
    let mut auth = AuthFlow::default();
    let mut pending = std::collections::HashMap::new();
    let avatars = app.state::<crate::avatars::Registry>();
    let mut avatar_poll = Instant::now();
    push(json!({"@type":"getAuthorizationState"}), &s, false);
    loop {
        for q in rx.try_iter().take(100) {
            if kind(&q) != "close" && !session.is_current(app) {
                continue;
            }
            if let Some(step) = Step::from_command(kind(&q)) {
                auth.offer(step, q);
                continue;
            }
            match kind(&q) {
                "close" => {
                    closing = true;
                    auth.observe(None);
                    push(q, &s, false);
                }
                "downloadFile" if avatars.lock().unwrap().manual(&q) => {}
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
                        session.failure(app, "Некорректный формат Opus")?;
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
                    let handle = app.clone();
                    let picker_session = session.clone();
                    app.dialog().file().pick_file(move |path| {
                        let gate = handle.state::<super::security::Guard>();
                        let g = gate.lock().unwrap();
                        if !g.accepts(&picker_session) || g.check().is_err() { return; }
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
                "sendMessage" | "editMessageText" | "getChats" | "getMe" | "loadChats"
                | "getChatHistory" | "getMessage" | "getChat" | "searchChatMessages"
                | "searchMessages" | "searchChats" | "createPrivateChat" | "viewMessages"
                | "sendChatAction" | "openMessageContent" | "loadActiveStories" | "getStory"
                | "closeStory" | "setNetworkType" | "openStory" | "downloadFile"
                | "getChatFolder" | "getUser" => push(q, &s, false),
                _ => (),
            }
        }
        if let Some((step, serial, input)) = auth.next() {
            // Linearize the actual native send against a concurrent profile switch.
            let gate = app.state::<super::security::Guard>();
            let g = gate.lock().unwrap();
            if !closing && g.accepts(&session) {
                match auth_request(step, serial, input, &root) {
                    Ok(q) => {
                        if step == Step::Parameters {
                            credentials = Some(json!({"id":q["api_id"], "hash":q["api_hash"]}));
                        }
                        push(q, &s, false);
                    }
                    Err(error) => {
                        auth.finish(serial, true);
                        tx.send(error)?;
                    }
                }
            }
        }
        if ready && !closing && avatar_poll.elapsed() >= Duration::from_millis(250) {
            avatar_poll = Instant::now();
            let gate = app.state::<super::security::Guard>();
            let g = gate.lock().unwrap();
            if g.accepts(&session) {
                for q in avatars.lock().unwrap().pending(avatar_poll) {
                    push(q, &s, false);
                }
            }
        }
        let raw = unsafe { recv(client, Duration::from_millis(20).as_secs_f64()) };
        if raw.is_null() {
            continue;
        }
        let mut v: Json = serde_json::from_slice(unsafe { CStr::from_ptr(raw) }.to_bytes())?;
        if !session.is_current(app) {
            // Keep polling only for the native close acknowledgement. No
            // callbacks, credential writes or notifications for a retired slot.
            if kind(&v) == "updateAuthorizationState"
                && kind(&v["authorization_state"]) == "authorizationStateClosed"
            {
                break;
            }
            continue;
        }
        {
            let mut files = avatars.lock().unwrap();
            // Correlated background download failures should not dismiss a
            // chat or interrupt login. The scheduler retries with a backoff.
            if kind(&v) == "error" {
                if let Some(file_id) = v["@extra"]["avatarDownload"].as_i64() {
                    files.failed(file_id, Instant::now());
                    continue;
                }
            }
            files.observe(&v, Instant::now());
        }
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
            "ok" | "error" if v["@extra"]["authRequest"].as_u64().is_some() => {
                let failed = kind(&v) == "error";
                let serial = v["@extra"]["authRequest"].as_u64().unwrap();
                if !auth.finish(serial, failed) || !failed {
                    continue;
                }
                if v["@extra"]["authStep"] == Step::Parameters.label() {
                    credentials = None;
                    // The initial form was hidden during automatic setup.
                    // This is still the actual current step, not a rollback.
                    tx.send(json!({"@type":"updateAuthorizationState","authorization_state":{"@type":"authorizationStateWaitTdlibParameters"}}))?;
                }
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
                let step = Step::from_state(state);
                auth.observe(step);
                if step == Some(Step::Parameters) {
                    if reuse {
                        reuse = false;
                        let saved = api
                            .as_ref()
                            .ok()
                            .and_then(|entry| entry.get_password().ok())
                            .and_then(|x| serde_json::from_str::<Json>(&x).ok())
                            .filter(valid_parameters);
                        if let Some(params) = saved.or_else(build_parameters) {
                            auth.offer(Step::Parameters, params);
                        }
                    }
                    if auth.occupied() {
                        continue;
                    }
                }
                ready = state == "authorizationStateReady";
                if ready {
                    // The application credential entry is shared by profiles. A
                    // retiring client must not overwrite it after a switch.
                    let gate = app.state::<super::security::Guard>();
                    let g = gate.lock().unwrap();
                    if !g.accepts(&session) {
                        continue;
                    }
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
            "updateChatPosition" | "updateOption" => continue,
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
                    | "updateUserStatus"
                    | "updateBasicGroup"
                    | "updateSupergroup"
                    | "updateChatNotificationSettings"
                    | "updateScopeNotificationSettings"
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
fn auth_request_tags_validation_and_never_echoes_credentials_in_errors() {
    let root = std::path::Path::new("test-profile");
    let invalid = json!({"id":0, "hash":"not-an-app-hash", "@extra":{"auth":"attempt"}});
    let error = auth_request(Step::Parameters, 9, invalid, root).unwrap_err();
    assert_eq!(
        error["@extra"],
        json!({"authRequest":9,"authStep":"WaitTdlibParameters","auth":"attempt"})
    );
    assert!(!error.to_string().contains("not-an-app-hash"));
    let valid = json!({"id":1, "hash":"0".repeat(32)});
    let query = auth_request(Step::Parameters, 10, valid, root).unwrap();
    assert_eq!(kind(&query), "setTdlibParameters");
    assert_eq!(
        query["@extra"],
        json!({"authRequest":10,"authStep":"WaitTdlibParameters"})
    );
    assert_eq!(query["database_directory"], json!(root.join("db")));
    let query = auth_request(Step::Phone, 11, json!({"@type":"setAuthenticationPhoneNumber","phone_number":"test","@extra":{"auth":"another"}}), root).unwrap();
    assert_eq!(
        query["@extra"],
        json!({"authRequest":11,"authStep":"WaitPhoneNumber","auth":"another"})
    );
    assert_eq!(query["phone_number"], "test");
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
