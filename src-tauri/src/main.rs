#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod account_slots;
mod avatars;
mod export_source;
mod ipc;
mod logout;
mod media_input;
mod message_actions;
mod models;
mod playback;
mod portable;
mod privacy_settings;
mod proxy;
mod security;
mod session;
mod startup;
mod storage;
mod tdlib;
mod theme_settings;
mod transfer;
mod updates;
mod vault;
mod workspace_settings;
mod workspace_vault;
use models::*;
use session::Session;
use std::sync::{mpsc, Mutex};
use tauri::Manager;
#[tauri::command]
fn request(
    app: tauri::AppHandle,
    client: tauri::State<Client>,
    session: Session,
    q: Json,
) -> Result<(), String> {
    let guard = app.state::<security::Guard>();
    let mut g = guard.lock().unwrap();
    g.check()?;
    if !g.accepts(&session) {
        return Err("Сеанс аккаунта сменился".into());
    }
    if kind(&q) == "switch" {
        if !g.switch(u8::try_from(id(&q["slot"])).map_err(|e| e.to_string())?)? {
            return Ok(());
        }
        // Retire the old process' sole asset-protocol scope before restart.
        let _ = app
            .asset_protocol_scope()
            .forbid_directory(g.root.join("media"), true);
        // The old root remains immutable until the worker drains and exits.
        // No receiver may exist yet (or initialization may already have failed).
        let not_started = app
            .state::<Mutex<Option<mpsc::Receiver<Json>>>>()
            .lock()
            .unwrap()
            .is_some();
        if not_started || client.0.send(serde_json::json!({"@type":"close"})).is_err() {
            drop(g);
            app.restart()
        }
        return Ok(());
    }
    let mut q = ipc::validated(message_actions::validated(q)?)?;
    q["@gateEpoch"] = serde_json::json!(g.epoch);
    client.0.send(q).map_err(|e| e.to_string())
}
#[tauri::command]
fn start(
    app: tauri::AppHandle,
    rx: tauri::State<Mutex<Option<mpsc::Receiver<Json>>>>,
    session: Session,
) -> Result<Json, String> {
    let root = {
        let guard = app.state::<security::Guard>();
        let g = guard.lock().unwrap();
        g.check()?;
        if !g.accepts(&session) {
            return Err("Сеанс аккаунта сменился".into());
        }
        g.root.clone()
    };
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let settings: Json = std::fs::read(root.join("negrgram_settings.json"))
        .ok()
        .and_then(|s| serde_json::from_slice(&s).ok())
        .unwrap_or(serde_json::json!({}));
    if let Some(r) = rx.lock().unwrap().take() {
        let s = settings.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(e) = tdlib::run(&app, root, r, s, session.clone()) {
                if !session.is_current(&app) {
                    app.restart()
                }
                let _ = session.failure(&app, e);
            }
        });
    }
    Ok(settings)
}
#[tauri::command]
fn glass(window: tauri::WebviewWindow, enabled: bool, radius: f64) {
    #[cfg(target_os = "windows")]
    {
        use window_vibrancy::*;
        let _ = clear_mica(&window);
        let _ = clear_acrylic(&window);
        if enabled && radius > 0. {
            let _ = apply_mica(&window, Some(true))
                .or_else(|_| apply_acrylic(&window, Some((20, 25, 40, 110))));
        }
    }
    #[cfg(target_os = "macos")]
    {
        use window_vibrancy::*;
        let _ = clear_vibrancy(&window);
        if enabled && radius > 0. {
            let _ = apply_vibrancy(
                &window,
                NSVisualEffectMaterial::HudWindow,
                None,
                Some(radius),
            );
        }
    }
    let _ = (window, enabled, radius);
}
fn show(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
fn quit(app: &tauri::AppHandle) {
    // Do not replace a pending Telegram logout with a local close.
    if app.state::<security::Guard>().lock().unwrap().logging_out {
        return;
    }
    if app
        .state::<Mutex<Option<mpsc::Receiver<Json>>>>()
        .lock()
        .unwrap()
        .is_some()
    {
        app.exit(0);
        return;
    }
    let _ = app
        .state::<Client>()
        .0
        .send(serde_json::json!({"@type":"close"}));
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(6));
        handle.exit(0);
    });
}
fn main() {
    let (tx, rx) = mpsc::channel();
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .setup(|app| {
            use tauri::{menu::MenuBuilder, tray::TrayIconBuilder};
            let base = app.path().app_local_data_dir()?;
            let gate = security::Gate::new(base.clone())?;
            // Only the active slot is accessible to convertFileSrc, never the
            // databases or media of the other local accounts.
            let media = avatars::media_root(&base, gate.session.slot)?;
            app.asset_protocol_scope().allow_directory(media, true)?;
            app.manage(avatars::Registry::default());
            app.manage(playback::Registry::default());
            app.manage(export_source::Registry::default());
            app.manage(Mutex::new(gate));
            security::watch(app.handle().clone());
            let menu = MenuBuilder::new(app)
                .text("show", "Открыть negrGram")
                .text("lock", "Заблокировать")
                .separator()
                .text("quit", "Выйти")
                .build()?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show(app),
                    "lock" => security::lock(app),
                    "quit" => quit(app),
                    _ => (),
                })
                .build(app)?;

            #[cfg(target_os = "linux")]
            {
                use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
                use webkit2gtk::{
                    glib::prelude::*, PermissionRequestExt, SettingsExt,
                    UserMediaPermissionRequest, UserMediaPermissionRequestExt, WebViewExt,
                };
                let handle = app.handle().clone();
                app.get_webview_window("main")
                    .unwrap()
                    .with_webview(move |w| {
                        let view = w.inner();
                        if let Some(settings) = view.settings() {
                            settings.set_enable_media_stream(true);
                        }
                        view.connect_permission_request(move |_, request| {
                            if let Some(media) =
                                request.downcast_ref::<UserMediaPermissionRequest>()
                            {
                                if media.is_for_audio_device() && !media.is_for_video_device() {
                                    let req = request.clone();
                                    let (reply, answer) = tokio::sync::oneshot::channel();
                                    webkit2gtk::glib::MainContext::default().spawn_local(
                                        async move {
                                            if answer.await.unwrap_or(false) {
                                                req.allow()
                                            } else {
                                                req.deny()
                                            }
                                        },
                                    );
                                    handle
                                        .dialog()
                                        .message(
                                            "Разрешить запись голосового сообщения с микрофона?",
                                        )
                                        .buttons(MessageDialogButtons::OkCancel)
                                        .show(move |allow| {
                                            let _ = reply.send(allow);
                                        });
                                    return true;
                                }
                            }
                            false
                        });
                    })?;
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                security::lock(window.app_handle());
                let _ = window.hide();
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .manage(Client(tx))
        .manage(Mutex::new(Some(rx)))
        .invoke_handler(tauri::generate_handler![
            vault::archived_media,
            avatars::avatar_data,
            playback::playback_bytes,
            logout::logout,
            startup::startup,
            updates::open_releases,
            updates::verify_installer,
            updates::check_update,
            updates::download_update,
            vault::export_archive,
            request,
            start,
            glass,
            security::security,
            transfer::transfer
        ])
        .run(tauri::generate_context!())
        .expect("Tauri");
}
