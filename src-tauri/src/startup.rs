// No JS autostart plugin permission is granted. Only this fixed, session-checked
// operation can manage the current executable. Nothing is enabled at startup.
use crate::{
    security::{Guard, R},
    session::Session,
};
use tauri::Manager;
use tauri_plugin_autostart::ManagerExt;
#[tauri::command]
pub async fn startup(app: tauri::AppHandle, session: Session, enabled: Option<bool>) -> R<bool> {
    tauri::async_runtime::spawn_blocking(move || {
        let gate = app.state::<Guard>();
        let g = gate.lock().unwrap();
        g.check_session(&session)?;
        let manager = app.autolaunch();
        let state = || manager.is_enabled().map_err(|e| e.to_string());
        let before = state()?;
        let Some(desired) = enabled else {
            return Ok(before);
        };
        if desired != before {
            (if desired {
                manager.enable()
            } else {
                manager.disable()
            })
            .map_err(|e| e.to_string())?;
        }
        let after = state()?;
        if after != desired {
            return Err("Система не подтвердила изменение автозапуска".into());
        }
        Ok(after)
    })
    .await
    .map_err(|e| e.to_string())?
}
