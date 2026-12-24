#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod models;
mod storage;
mod tdlib;
mod vault;
use models::*;
use std::sync::{mpsc, Mutex};
use tauri::{Emitter, Manager};
#[tauri::command]
fn request(client: tauri::State<Client>, q: Json) -> Result<(), String> {
    if kind(&q) == "sendMessage"
        && (kind(&q["input_message_content"]) != "inputMessageText"
            || q["input_message_content"]["text"]["text"]
                .as_str()
                .is_none())
    {
        return Err("Недопустимый запрос".into());
    }
    client.0.send(q).map_err(|e| e.to_string())
}
#[tauri::command]
fn start(
    app: tauri::AppHandle,
    rx: tauri::State<Mutex<Option<mpsc::Receiver<Json>>>>,
) -> Result<Json, String> {
    let root = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let settings: Json = std::fs::read(root.join("negrgram_settings.json"))
        .ok()
        .and_then(|s| serde_json::from_slice(&s).ok())
        .unwrap_or(serde_json::json!({}));
    if let Some(r) = rx.lock().unwrap().take() {
        let s = settings.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(e) = tdlib::run(&app, root, r, s) {
                let _ = app.emit("failure", e.to_string());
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
#[tauri::command]
fn configured() -> bool {
    option_env!("TG_API_ID").is_some() && option_env!("TG_API_HASH").is_some()
}
fn main() {
    let (tx, rx) = mpsc::channel();
    tauri::Builder::default()
        .setup(|app| {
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
                let started = window
                    .state::<Mutex<Option<mpsc::Receiver<Json>>>>()
                    .lock()
                    .unwrap()
                    .is_none();
                if started
                    && window
                        .state::<Client>()
                        .0
                        .send(serde_json::json!({"@type":"close"}))
                        .is_ok()
                {
                    api.prevent_close();
                    let app = window.app_handle().clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_secs(4));
                        app.exit(0);
                    });
                }
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .manage(Client(tx))
        .manage(Mutex::new(Some(rx)))
        .invoke_handler(tauri::generate_handler![
            vault::archived_media,
            request,
            start,
            glass,
            configured
        ])
        .run(tauri::generate_context!())
        .expect("Tauri");
}
