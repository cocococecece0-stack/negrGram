//! Manual release verification. We never execute downloaded programs and never
//! send account or device identifiers to any update service.
use crate::{
    security::{Guard, R},
    session::Session,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{BufReader, Read},
    path::Path,
    process::Command,
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const RELEASES: &str = "https://github.com/cocococecece0-stack/negrGram/releases/latest";
const INSTALLER_LIMIT: u64 = 2 * 1024 * 1024 * 1024;
const MANIFEST_LIMIT: u64 = 128 * 1024;

fn check(app: &AppHandle, session: &Session) -> R<()> {
    let guard = app.state::<Guard>();
    let g = guard.lock().map_err(|_| "Защита приложения недоступна")?;
    g.check()?;
    if !g.accepts(session) {
        return Err("Сеанс аккаунта сменился".into());
    }
    Ok(())
}

#[tauri::command]
pub fn open_releases(app: AppHandle, session: Session) -> R<()> {
    check(&app, &session)?;
    // The browser opens only the hard-coded project URL; no command arguments
    // or link targets from Telegram, the webview or the selected file.
    #[cfg(target_os = "windows")]
    let command = "explorer.exe";
    #[cfg(target_os = "macos")]
    let command = "open";
    #[cfg(target_os = "linux")]
    let command = "xdg-open";
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    return Err("Открытие ссылок недоступно на этой платформе".into());
    #[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
    Command::new(command)
        .arg(RELEASES)
        .spawn()
        .map(|_| ())
        .map_err(|_| "Не удалось открыть страницу релизов".into())
}

fn valid_filename(name: &str) -> bool {
    !name.is_empty()
        && name.len() < 250
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        && ["exe", "msi", "dmg", "appimage", "deb", "rpm"]
            .iter()
            .any(|ext| name.to_ascii_lowercase().ends_with(&format!(".{ext}")))
}

fn expected_digest(manifest: &str, filename: &str) -> R<String> {
    if !valid_filename(filename) {
        return Err("Неподдерживаемое имя установщика".into());
    }
    let mut expected = None;
    // sha256sum uses either "hash  ./name" or "hash *name".
    // Match the file basename exactly, without interpreting paths or escapes.
    for line in manifest.lines() {
        if line.len() < 66 || !line.is_char_boundary(64) {
            continue;
        }
        let (hash, rest) = line.split_at(64);
        if !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }
        let Some(rest) = rest.strip_prefix(' ') else {
            continue;
        };
        let Some(name) = rest.strip_prefix(' ').or_else(|| rest.strip_prefix('*')) else {
            continue;
        };
        let name = name.strip_prefix("./").unwrap_or(name);
        if name != filename {
            continue;
        }
        if expected.is_some() {
            return Err("В файле контрольных сумм есть дубликаты".into());
        }
        expected = Some(hash.to_ascii_lowercase());
    }
    expected.ok_or_else(|| "Установщик не найден в SHA256SUMS".into())
}

fn digest(reader: impl Read, max: u64) -> R<String> {
    let mut reader = BufReader::new(reader);
    let mut state = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total = 0u64;
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|_| "Не удалось прочитать установщик")?;
        if n == 0 {
            break;
        }
        total = total.checked_add(n as u64).ok_or("Слишком большой файл")?;
        if total > max {
            return Err("Слишком большой файл".into());
        }
        state.update(&buf[..n]);
    }
    if total == 0 {
        return Err("Установщик пуст".into());
    }
    Ok(format!("{:x}", state.finalize()))
}

fn safe_file(path: &Path, limit: u64) -> R<File> {
    let selected =
        std::fs::symlink_metadata(path).map_err(|_| "Не удалось проверить выбранный файл")?;
    if !selected.file_type().is_file() || selected.len() == 0 || selected.len() > limit {
        return Err("Недопустимый тип или размер файла".into());
    }
    let file = File::open(path).map_err(|_| "Не удалось открыть выбранный файл")?;
    let metadata = file.metadata().map_err(|_| "Не удалось проверить файл")?;
    if !metadata.is_file() || metadata.len() == 0 || metadata.len() > limit {
        return Err("Недопустимый тип или размер файла".into());
    }
    Ok(file)
}

#[derive(Serialize)]
pub struct Verification {
    filename: String,
    sha256: String,
    matches: bool,
}

#[tauri::command]
pub async fn verify_installer(app: AppHandle, session: Session) -> R<Option<Verification>> {
    tauri::async_runtime::spawn_blocking(move || {
        check(&app, &session)?;
        let Some(path) = app
            .dialog()
            .file()
            .add_filter(
                "negrGram installer",
                &["exe", "msi", "dmg", "AppImage", "deb", "rpm"],
            )
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        check(&app, &session)?;
        let Some(manifest) = app.dialog().file().blocking_pick_file() else {
            return Ok(None);
        };
        check(&app, &session)?;
        let path = path.into_path().map_err(|_| "Требуется локальный файл")?;
        let manifest = manifest
            .into_path()
            .map_err(|_| "Требуется локальный файл")?;
        let filename = path
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or("Недопустимое имя файла")?;
        let mut contents = String::new();
        safe_file(&manifest, MANIFEST_LIMIT)?
            .take(MANIFEST_LIMIT + 1)
            .read_to_string(&mut contents)
            .map_err(|_| "SHA256SUMS должен быть текстовым файлом UTF-8")?;
        if contents.len() as u64 > MANIFEST_LIMIT {
            return Err("Слишком большой SHA256SUMS".into());
        }
        let expected = expected_digest(&contents, filename)?;
        let actual = digest(safe_file(&path, INSTALLER_LIMIT)?, INSTALLER_LIMIT)?;
        check(&app, &session)?;
        Ok(Some(Verification {
            filename: filename.to_owned(),
            matches: actual == expected,
            sha256: actual,
        }))
    })
    .await
    .map_err(|_| "Ошибка проверки файла")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_official_sha256sum_format_exactly() {
        let hash = "a".repeat(64);
        assert_eq!(
            expected_digest(
                &format!("{hash}  ./negrGram.AppImage\n"),
                "negrGram.AppImage"
            )
            .unwrap(),
            hash
        );
        assert!(expected_digest(
            &format!("{hash} *../negrGram.AppImage"),
            "negrGram.AppImage"
        )
        .is_err());
        assert!(expected_digest(
            &format!("{hash}  ./negrGram.AppImage\n{hash}  negrGram.AppImage"),
            "negrGram.AppImage"
        )
        .is_err());
        assert!(expected_digest(&format!("{hash}  negrGram.exe.bak"), "negrGram.exe").is_err());
    }

    #[test]
    fn hashes_locally_with_a_size_limit() {
        assert_eq!(
            digest(&b"abc"[..], 3).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert!(digest(&b"abc"[..], 2).is_err());
        assert!(digest(&b""[..], 3).is_err());
    }
}
