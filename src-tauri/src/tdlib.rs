mod auth_flow;
mod login_route;
mod photo_picker;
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
        let silence = lib.get::<unsafe extern "C" fn(i32)>(b"td_set_log_verbosity_level")?;
        silence(0);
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
    // Local privacy presentation never modifies Telegram read, typing or online statuses.
    let push = |q: Json, _s: &Json, _reply: bool| {
        let msg = CString::new(q.to_string()).unwrap();
        unsafe { send(client, msg.as_ptr()) }
    };
    let network = |online: bool| {
        let ty = if online {
            "networkTypeOther"
        } else {
            "networkTypeNone"
        };
        push(
            json!({"@type":"setNetworkType","type":{"@type":ty}}),
            &Json::Null,
            false,
        );
    };
    // Enqueue offline before any parameters or auth work. Browser online events
    // are only availability hints, not permission to connect during registration.
    network(false);
    let mut route = login_route::LoginRoute::default();
    let mut staged: Option<(Json, u64)> = None;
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
    let mut presence = None;
    let mut presence_poll = Instant::now();
    push(
        json!({"@type":"setLogVerbosityLevel","new_verbosity_level":0}),
        &s,
        false,
    );
    let mut voices: std::collections::HashMap<i64, Box<dyn std::any::Any>> =
        std::collections::HashMap::new();
    let mut shelf = crate::media_input::Shelf::default();
    let mut seq = 0i64;
    let mut ready = false;
    let mut proxy_initialized = false;
    let mut credentials = None;
    let api = keyring::Entry::new("app.negrgram.desktop", "telegram-app");
    let mut closing = false;
    let mut logout_confirmed = false;
    let mut reuse = true;
    let mut auth = AuthFlow::default();
    let avatars = app.state::<crate::avatars::Registry>();
    let mut avatar_poll = Instant::now();
    push(json!({"@type":"getAuthorizationState"}), &s, false);
    loop {
        if let Some((_, ticket)) = staged.as_ref() {
            let guard = app.state::<crate::security::Guard>();
            let g = guard.lock().unwrap();
            if g.check_epoch(&session, *ticket).is_err() {
                staged = None;
                route.finish(false);
                if g.accepts(&session) {
                    tx.send(json!({"@type":"proxyStage","state":"failed"}))?;
                }
            }
        }
        for mut q in rx.try_iter().take(100) {
            let gate = app.state::<crate::security::Guard>();
            let mut g = gate.lock().unwrap();
            if kind(&q) == "retireProfile" {
                if g.logging_out && g.accepts(&session) {
                    if ready && !closing {
                        push(
                            json!({"@type":"logOut","@extra":{"logoutRequest":true}}),
                            &s,
                            false,
                        );
                    } else {
                        crate::account_slots::cancel(&g.base, session.slot)?;
                        g.logging_out = false;
                        tx.send(json!({"@type":"logoutRejected"}))?;
                    }
                }
                continue;
            }
            // Every queued UI command, including an OS picker result, is
            // tied to the lock epoch and checked under the actual send lock.
            let ticket = q["@gateEpoch"].as_u64().unwrap_or(g.epoch);
            if kind(&q) != "close" && g.check_epoch(&session, ticket).is_err() {
                if g.accepts(&session) {
                    if kind(&q) == "proxy" {
                        tx.send(crate::proxy::failure(&q, "no_longer_current"))?;
                        continue;
                    }
                    let mut extra = q["@extra"].clone();
                    if let Some(step) = Step::from_command(kind(&q)) {
                        extra["authStep"] = json!(step.label());
                    }
                    tx.send(json!({"@type":"error","code":409,"message":"Действие отменено после блокировки","@extra":extra}))?;
                }
                continue;
            }
            if let Some(step) = Step::from_command(kind(&q)) {
                q["@gateEpoch"] = json!(ticket);
                auth.offer(step, q);
                continue;
            }
            if let Some(obj) = q.as_object_mut() {
                obj.remove("@gateEpoch");
            }
            match kind(&q) {
                "proxy" => {
                    let op = q["op"].as_str().unwrap_or("");
                    if closing {
                        tx.send(crate::proxy::failure(&q, "no_longer_current"))?;
                        continue;
                    }
                    if op == "cancel" {
                        if staged.take().is_some() {
                            route.cancel();
                            tx.send(json!({"@type":"proxyStage","state":"idle"}))?;
                            tx.send(
                                json!({"@type":"proxyResult","op":op,"token":q["token"],"ok":true}),
                            )?;
                        } else {
                            tx.send(crate::proxy::failure(&q, "already_applying"))?;
                        }
                        continue;
                    }
                    let mutation = matches!(op, "add" | "enable" | "disable" | "remove");
                    if !proxy_initialized && !matches!(op, "add" | "list") {
                        tx.send(crate::proxy::failure(&q, "initialization_required"))?;
                        continue;
                    }
                    let gate_route = mutation && (!ready || !route.allowed());
                    if gate_route {
                        if !route.begin() {
                            tx.send(crate::proxy::failure(&q, "route_pending"))?;
                            continue;
                        }
                        if let Some(online) = route.transition() {
                            network(online);
                        }
                    }
                    if !proxy_initialized && op == "add" {
                        // Return a distinct staged (not enabled) receipt. Retain
                        // secrets only in this worker, and recheck the epoch
                        // immediately before dispatch after local DB init.
                        tx.send(json!({"@type":"proxyStage","state":"queued"}))?;
                        tx.send(json!({"@type":"proxyResult","op":op,"token":q["token"],"ok":true,"queued":true}))?;
                        staged = Some((q, ticket));
                    } else {
                        if gate_route {
                            tx.send(json!({"@type":"proxyStage","state":"applying"}))?;
                        }
                        let mut cmd = crate::proxy::start(q, ticket);
                        cmd["@extra"]["ngProxy"]["routeGate"] = json!(gate_route);
                        push(cmd, &s, false);
                    }
                }
                "setNetworkType" => {
                    route.availability(kind(&q["type"]) != "networkTypeNone");
                    if let Some(online) = route.transition() {
                        network(online);
                    }
                }
                "refreshAfterLock" => {
                    push(
                        json!({"@type":"getAuthorizationState","@extra":{"afterUnlock":true}}),
                        &s,
                        false,
                    );
                }
                "close" => {
                    closing = true;
                    auth.observe(None);
                    push(q, &s, false);
                }
                "downloadFile" if avatars.lock().unwrap().manual(&q) => {}
                "settings" => {
                    s = q["value"].clone();
                    tx.send(q)?;
                }
                "workspaceVault" | "timeline" | "archive" | "history" | "clear" => tx.send(q)?,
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
                        drop(g);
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
                    voices.insert(-seq, Box::new(file));
                }
                "pasteAttachment" => {
                    use base64::{engine::general_purpose::STANDARD, Engine};
                    let stage = || -> Result<(tempfile::TempDir, Json), &'static str> {
                        let data = STANDARD
                            .decode(q["data"].as_str().unwrap_or(""))
                            .map_err(|_| "Некорректные данные")?;
                        if data.is_empty() || data.len() > crate::media_input::MAX_BYTES {
                            return Err("Файл пустой или больше 16 МБ");
                        }
                        let photo = flag(&q, "photo");
                        let original = q["name"]
                            .as_str()
                            .filter(|s| crate::media_input::safe_name(s))
                            .ok_or("Недопустимое имя файла")?;
                        let name = if photo {
                            if data.len() > 10 * 1024 * 1024 {
                                return Err("Фотография больше 10 МБ. Отправьте её как файл");
                            }
                            format!(
                                "photo.{}",
                                crate::media_input::image_format(&data)
                                    .ok_or("Выберите JPEG, PNG или WebP")?
                            )
                        } else {
                            original.to_owned()
                        };
                        let dir = tempfile::Builder::new()
                            .prefix("ng-attach-")
                            .tempdir_in(&root)
                            .map_err(|_| "Не удалось подготовить вложение")?;
                        let path = dir.path().join(name);
                        std::fs::write(&path, data).map_err(|_| "Не удалось сохранить вложение")?;
                        Ok((dir, crate::media_input::local(&path, photo)))
                    };
                    match stage() {
                        Ok((dir, content)) => {
                            seq += 1;
                            let mut extra = q["@extra"].clone();
                            extra["voice"] = json!(seq);
                            push(
                                json!({"@type":"sendMessage","chat_id":q["chat_id"],"input_message_content":content,"@extra":extra}),
                                &s,
                                false,
                            );
                            voices.insert(-seq, Box::new(dir));
                        }
                        Err(msg) => {
                            tx.send(json!({"@type":"error","message":msg,"@extra":q["@extra"]}))?
                        }
                    }
                }
                "getStickerSet" => {
                    if shelf.has_pack(q["set_id"].as_str().unwrap_or("")) {
                        push(q, &s, false);
                    } else {
                        tx.send(json!({"@type":"error","message":"Набор стикеров недоступен","@extra":q["@extra"]}))?;
                    }
                }
                "sendShelfItem" => {
                    if let Some(content) =
                        shelf.content(q["kind"].as_str().unwrap_or(""), id(&q["file_id"]))
                    {
                        push(
                            json!({"@type":"sendMessage","chat_id":q["chat_id"],"input_message_content":content,"@extra":q["@extra"]}),
                            &s,
                            false,
                        );
                    } else {
                        tx.send(json!({"@type":"error","message":"Элемент больше не доступен. Обновите список.","@extra":q["@extra"]}))?;
                    }
                }
                "attach" if flag(&q, "photo") => {
                    photo_picker::choose(app, &session, id(&q["chat_id"]), ticket)
                }
                "attach" => {
                    use tauri_plugin_dialog::DialogExt;
                    let addr = app.state::<Client>().0.clone();
                    let handle = app.clone();
                    let picker_session = session.clone();
                    app.dialog().file().pick_file(move |path| {
                        let gate = handle.state::<super::security::Guard>();
                        let g = gate.lock().unwrap();
                        if g.check_epoch(&picker_session,ticket).is_err() { return; }
                        let Some(p) = path.and_then(|p|p.into_path().ok()) else {return};
                        let Ok(p)=crate::security::attachment(&g.base,&p) else {drop(g); let _=picker_session.failure(&handle,"Нельзя отправить файл приложения или сессии");return;};
                        let content=crate::media_input::local(&p,false);
                        let _=addr.send(json!({"@type":"sendMessage","@gateEpoch":ticket,"chat_id":q["chat_id"],"input_message_content":content}));
                    });
                }
                "sendMessage"
                | "sendMessageAlbum"
                | "editMessageText"
                | "getChats"
                | "getMe"
                | "loadChats"
                | "getChatHistory"
                | "getMessage"
                | "getChat"
                | "searchChatMessages"
                | "searchContacts"
                | "searchPublicChat"
                | "searchMessages"
                | "searchChats"
                | "createPrivateChat"
                | "viewMessages"
                | "sendChatAction"
                | "openMessageContent"
                | "loadActiveStories"
                | "getStory"
                | "closeStory"
                | "openStory"
                | "downloadFile"
                | "forwardMessages"
                | "getMessageAvailableReactions"
                | "addMessageReaction"
                | "removeMessageReaction"
                | "setPollAnswer"
                | "getStorageStatisticsFast"
                | "cancelDownloadFile"
                | "getChatFolder"
                | "getBasicGroup"
                | "getSupergroup"
                | "getBasicGroupFullInfo"
                | "getSupergroupFullInfo"
                | "getInstalledStickerSets"
                | "getUserFullInfo"
                | "getRecentStickers"
                | "getSavedAnimations"
                | "getUser" => push(q, &s, false),
                _ => (),
            }
        }
        if let Some((step, serial, mut input)) = auth.next() {
            // Linearize the actual native send against a concurrent profile switch.
            let gate = app.state::<super::security::Guard>();
            let g = gate.lock().unwrap();
            let ticket = input["@gateEpoch"].as_u64().unwrap_or(g.epoch);
            if let Some(obj) = input.as_object_mut() {
                obj.remove("@gateEpoch");
            }
            if !closing && g.check_epoch(&session, ticket).is_ok() {
                match auth_request(step, serial, input, &root) {
                    Ok(q) => {
                        if step == Step::Parameters {
                            credentials = Some(json!({"id":q["api_id"], "hash":q["api_hash"]}));
                        }
                        if step != Step::Parameters {
                            if !route.authorize() {
                                auth.finish(serial, true);
                                tx.send(json!({"@type":"error","code":409,"message":"Прокси не готов. Завершите настройку или явно выберите прямое подключение.","@extra":q["@extra"]}))?;
                                continue;
                            }
                            if let Some(online) = route.transition() {
                                network(online);
                            }
                        }
                        push(q, &s, false);
                    }
                    Err(error) => {
                        auth.finish(serial, true);
                        tx.send(error)?;
                    }
                }
            } else if auth.finish(serial, true) && g.accepts(&session) {
                tx.send(json!({"@type":"updateAuthorizationState","authorization_state":{"@type":format!("authorizationState{}",step.label())}}))?;
                tx.send(json!({"@type":"error","code":409,"message":"Вход приостановлен после блокировки","@extra":{"authStep":step.label(),"auth":input["@extra"]["auth"]}}))?;
            }
        }
        if ready
            && !closing
            && (presence.is_none() || presence_poll.elapsed() >= Duration::from_secs(2))
        {
            presence_poll = Instant::now();
            let foreground = app.get_webview_window("main").is_some_and(|w| {
                w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false)
            });
            let guard = app.state::<super::security::Guard>();
            let g = guard.lock().unwrap();
            let online = foreground && g.check().is_ok();
            if g.accepts(&session) && presence != Some(online) {
                push(
                    json!({"@type":"setOption","name":"online","value":{"@type":"optionValueBoolean","value":online}}),
                    &s,
                    false,
                );
                presence = Some(online);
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
        if v["@extra"]["afterUnlock"] == true && kind(&v).starts_with("authorizationState") {
            v = json!({"@type":"updateAuthorizationState","authorization_state":v});
        }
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
            let guard = app.state::<crate::security::Guard>();
            let g = guard.lock().unwrap();
            if !g.accepts(&session) {
                continue;
            }
            if let Some(tag) = v["@extra"].get("ngProxy") {
                if closing
                    || tag["epoch"]
                        .as_u64()
                        .is_none_or(|e| g.check_epoch(&session, e).is_err())
                {
                    if tag["routeGate"] == true {
                        route.finish(false);
                        tx.send(json!({"@type":"proxyStage","state":"failed"}))?;
                    }
                    tx.send(crate::proxy::failure(tag, "no_longer_current"))?;
                } else {
                    match crate::proxy::reply(&v, tag) {
                        crate::proxy::Reply::Emit(redacted) => {
                            if tag["routeGate"] == true {
                                let ok = redacted["ok"] == true;
                                route.finish(ok);
                                if let Some(online) = route.transition() {
                                    network(online);
                                }
                                let state = if !ok {
                                    "failed"
                                } else if tag["op"] == "add" || tag["op"] == "enable" {
                                    "enabled"
                                } else {
                                    "idle"
                                };
                                tx.send(json!({"@type":"proxyStage","state":state}))?;
                            }
                            tx.send(redacted)?;
                        }
                        crate::proxy::Reply::Send(next) => push(next, &s, false),
                    }
                }
                continue;
            }
            if matches!(kind(&v), "addedProxy" | "addedProxies" | "proxy") {
                // An uncorrelated native proxy object is never a UI event.
                continue;
            }
            let sources = app.state::<crate::export_source::Registry>();
            let mut src = sources.lock().unwrap();
            src.observe(&v);
            // A transcript page retains the cursor even if all of its
            // contents are protected. Never hand those contents to exporters.
            if v["@extra"]["exportId"].is_string() {
                if let Some(ms) = v["messages"].as_array_mut() {
                    for m in ms {
                        if !src.chat(id(&m["chat_id"])) || !crate::storage::ordinary(m) {
                            *m = json!({"@type":"message","id":m["id"],"chat_id":m["chat_id"],"can_be_saved":false});
                        }
                    }
                }
            }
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
            app.state::<crate::playback::Registry>()
                .lock()
                .unwrap()
                .observe(&v);
        }
        if v["@extra"]["lookup"].is_string() {
            shelf.observe(&v);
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
        if v["@extra"]["logoutRequest"] == true {
            let gate = app.state::<crate::security::Guard>();
            let mut g = gate.lock().unwrap();
            if g.logging_out {
                if kind(&v) == "ok" {
                    logout_confirmed = true;
                } else if kind(&v) == "error" {
                    crate::account_slots::cancel(&g.base, session.slot)?;
                    g.logging_out = false;
                    tx.send(json!({"@type":"logoutRejected"}))?;
                }
            }
            continue;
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
                let gate = app.state::<crate::security::Guard>();
                let g = gate.lock().unwrap();
                if g.check_session(&session).is_ok()
                    && notify(&v)
                    && crate::workspace_settings::allow_notification(&s, id(&v["chat_id"]))
                    && !crate::privacy_settings::quiet(&s, id(&v["chat_id"]))
                    && app
                        .get_webview_window("main")
                        .is_some_and(|w| !w.is_focused().unwrap_or(false))
                {
                    use tauri_plugin_notification::NotificationExt;
                    let notification = app
                        .notification()
                        .builder()
                        .title("negrGram")
                        .body(crate::privacy_settings::notification_body(&s));
                    let notification = if let Some(name) =
                        crate::privacy_settings::sound(&s, std::env::consts::OS)
                    {
                        notification.sound(name)
                    } else {
                        notification
                    };
                    let _ = notification.show();
                }
                continue;
            }
            "updateAuthorizationState" => {
                let state = kind(&v["authorization_state"]);
                proxy_initialized = state.starts_with("authorizationState")
                    && !matches!(
                        state,
                        "authorizationStateWaitTdlibParameters"
                            | "authorizationStateLoggingOut"
                            | "authorizationStateClosing"
                            | "authorizationStateClosed"
                    );
                if proxy_initialized {
                    if let Some((q, ticket)) = staged.take() {
                        let guard = app.state::<crate::security::Guard>();
                        let g = guard.lock().unwrap();
                        if !closing && g.check_epoch(&session, ticket).is_ok() {
                            let mut cmd = crate::proxy::start(q, ticket);
                            cmd["@extra"]["ngProxy"]["routeGate"] = json!(true);
                            tx.send(json!({"@type":"proxyStage","state":"applying"}))?;
                            push(cmd, &s, false);
                        } else {
                            route.finish(false);
                            tx.send(json!({"@type":"proxyStage","state":"failed"}))?;
                        }
                    }
                }
                if state == "authorizationStateLoggingOut" {
                    logout_confirmed = true;
                }
                {
                    let gate = app.state::<crate::security::Guard>();
                    let mut g = gate.lock().unwrap();
                    if state == "authorizationStateReady" && !g.logging_out && g.accepts(&session) {
                        crate::account_slots::bind(&root)?;
                        g.was_bound = true;
                    } else if g.was_bound
                        && !closing
                        && !g.logging_out
                        && g.accepts(&session)
                        && matches!(
                            state,
                            "authorizationStateLoggingOut"
                                | "authorizationStateWaitPhoneNumber"
                                | "authorizationStateWaitRegistration"
                                | "authorizationStateWaitOtherDeviceConfirmation"
                                | "authorizationStateWaitCode"
                                | "authorizationStateWaitPassword"
                        )
                    {
                        let _ = tauri::Emitter::emit(app, "locked", ());
                        // Telegram revoked a restored login. Preserve the archive, but
                        // never let fresh login credentials claim the old identity.
                        crate::account_slots::prepare(&g.base, session.slot)?;
                        g.logging_out = true;
                        logout_confirmed = true;
                        if state != "authorizationStateLoggingOut" {
                            closing = true;
                            push(json!({"@type":"close"}), &s, false);
                        }
                        continue;
                    }
                }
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
                    if route.authorize() {
                        if let Some(online) = route.transition() {
                            network(online);
                        }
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
                    presence = None;
                }
            }
            "updateNewChat" => {
                let c = &mut v["chat"];
                c["positions"] = json!([]);
            }
            "updateOption" => continue,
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
                    | "updateChatDraftMessage"
                    | "updateChatPosition"
                    | "updateChatLastMessage"
                    | "updateChatReadInbox"
                    | "updateChatReadOutbox"
                    | "updateChatFolders"
                    | "updateChatTitle"
                    | "updateChatHasProtectedContent"
                    | "updateChatMessageAutoDeleteTime"
                    | "updateChatPhoto"
                    | "updateNewMessage"
                    | "updateMessageSendSucceeded"
                    | "updateMessageSendFailed"
                    | "updateDeleteMessages"
                    | "updateMessageEphemeralContent"
                    | "updateMessageInteractionInfo"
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
    let switching = {
        let guard = app.state::<super::security::Guard>();
        let mut g = guard.lock().unwrap();
        if g.logging_out {
            crate::account_slots::finish(&g.base, session.slot, logout_confirmed)?;
            g.switching = true;
        }
        g.switching
    };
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
