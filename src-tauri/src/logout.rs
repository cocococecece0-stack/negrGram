use crate::{
    account_slots,
    models::Client,
    security::{Guard, R},
    session::Session,
};
use tauri::Manager;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
#[tauri::command]
pub async fn logout(app: tauri::AppHandle, session: Session) -> R<bool> {
    tauri::async_runtime::spawn_blocking(move||{
        let epoch=crate::transfer::epoch(&app,&session)?;
        let ok=app.dialog().message(format!("Завершить сессию Telegram в профиле {} на этом устройстве? TDLib удалит данные своей сессии и секретных чатов. Локальный архив не будет удалён, но останется в старом каталоге и не будет доступен из нового профиля. Другие аккаунты не изменятся.",session.slot))
            .title("Выйти из Telegram?").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Выйти из Telegram".into(),"Отмена".into())).blocking_show();
        if !ok{return Ok(false)}
        let gate=app.state::<Guard>();let mut g=gate.lock().unwrap();g.check_epoch(&session,epoch)?;
        account_slots::prepare(&g.base,session.slot)?;
        g.logging_out=true;
        if app.state::<Client>().0.send(serde_json::json!({"@type":"retireProfile"})).is_err(){
            account_slots::cancel(&g.base,session.slot)?;g.logging_out=false;return Err("TDLib не запущена".into());
        }
        Ok(true)
    }).await.map_err(|e|e.to_string())?
}
