//! GitHub release verification, download and explicit installation handoff.
//! No update executes without native user confirmation. The SHA-256 manifest
//! verifies transfer integrity, not the digital signature of the publisher.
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
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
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

// All downloads start at this one repository over verified HTTPS. The OS's
// TLS trust/proxy settings may be used, but no cookies, login identifiers,
// authorization headers or paths supplied by the renderer reach the request.
const RELEASE_API: &str =
    "https://api.github.com/repos/cocococecece0-stack/negrGram/releases?per_page=20";
const ASSET_BASE: &str = "https://github.com/cocococecece0-stack/negrGram/releases/download/";
static UPDATING: AtomicBool = AtomicBool::new(false);
struct UpdateGuard;
impl UpdateGuard {
    fn acquire() -> R<Self> {
        UPDATING
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map(|_| Self)
            .map_err(|_| "Проверка обновления уже идёт".into())
    }
}
impl Drop for UpdateGuard {
    fn drop(&mut self) {
        UPDATING.store(false, Ordering::Release);
    }
}
fn gate_epoch(app: &AppHandle, session: &Session) -> R<u64> {
    let guard = app.state::<Guard>();
    let g = guard.lock().map_err(|_| "Защита приложения недоступна")?;
    g.check_session(session)?;
    Ok(g.epoch)
}
fn recheck(app: &AppHandle, session: &Session, epoch: u64) -> R<()> {
    app.state::<Guard>()
        .lock()
        .map_err(|_| "Защита приложения недоступна")?
        .check_epoch(session, epoch)
}
fn curl_binary() -> R<std::path::PathBuf> {
    #[cfg(target_os = "windows")]
    let path = std::env::var_os("SystemRoot")
        .map(std::path::PathBuf::from)
        .ok_or("Не найден системный каталог Windows")?
        .join("System32")
        .join("curl.exe");
    #[cfg(not(target_os = "windows"))]
    let path = std::path::PathBuf::from("/usr/bin/curl");
    if !path.is_absolute() || !path.is_file() {
        return Err("Системный curl недоступен. Используйте официальные релизы.".into());
    }
    Ok(path)
}
// Enforce the hard size limit ourselves: older curl versions can only enforce
// --max-filesize on HTTP responses which declare Content-Length, not a stream.
fn bounded_copy(reader: impl Read, mut writer: impl std::io::Write, max: u64) -> R<u64> {
    let n = std::io::copy(&mut reader.take(max + 1), &mut writer)
        .map_err(|_| "Не удалось сохранить загрузку")?;
    if n == 0 || n > max {
        return Err("Недопустимый размер загрузки".into());
    }
    writer
        .flush()
        .map_err(|_| "Не удалось сохранить загрузку")?;
    Ok(n)
}
fn curl_to(url: &str, path: &Path, max: u64, seconds: u64) -> R<u64> {
    // Create an exclusively owned, never previously existing file.
    let file = std::fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(path)
        .map_err(|_| "Не удалось создать файл загрузки")?;
    // -q must be the first argument, otherwise ~/.curlrc controls security flags,
    // credentials, output and redirect behaviour.
    let mut cmd = Command::new(curl_binary()?);
    cmd.args([
        "-q",
        "--fail",
        "--silent",
        "--location",
        "--max-redirs",
        "4",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--connect-timeout",
        "15",
        "--max-time",
        &seconds.to_string(),
        "--max-filesize",
        &max.to_string(),
        "--user-agent",
        "negrGram-update/1",
        "--output",
        "-",
        "--url",
        url,
    ])
    .stdin(Stdio::null())
    .stderr(Stdio::null())
    .stdout(Stdio::piped());
    // Without this flag curl.exe flashes a console window over the chat.
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .spawn()
        .map_err(|_| "Не удалось запустить системную загрузку")?;
    let copy = child
        .stdout
        .take()
        .ok_or_else(|| "Не удалось получить данные загрузки".into())
        .and_then(|out| bounded_copy(out, file, max));
    if copy.is_err() {
        let _ = child.kill();
    }
    let status = child.wait().map_err(|_| "Системная загрузка прервана")?;
    let n = copy?;
    if !status.success() {
        return Err("Не удалось скачать обновление с GitHub".into());
    }
    Ok(n)
}

type Version = (u32, u32, u32);
fn component(s: &str) -> Option<u32> {
    if s.is_empty() || (s.starts_with('0') && s.len() > 1) || !s.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    s.parse().ok()
}
fn version(s: &str) -> Option<Version> {
    let mut p = s.split('.');
    let result = (
        component(p.next()?)?,
        component(p.next()?)?,
        component(p.next()?)?,
    );
    p.next().is_none().then_some(result)
}
fn parse_tag(tag: &str) -> Option<(Version, bool, u32)> {
    if tag.len() > 64 {
        return None;
    }
    let tag = tag.strip_prefix('v')?;
    if let Some((s, n)) = tag.split_once("-preview.") {
        let n = component(n).filter(|n| *n > 0)?;
        Some((version(s)?, false, n))
    } else {
        Some((version(tag)?, true, 0))
    }
}
// Exact release names produced by .github/workflows/release.yml, not a
// substring check. A Windows installer for a different version or product
// must never be selected just because its basename includes "x64".
fn asset_name(v: Version, platform: &str, arch: &str) -> Option<String> {
    let s = format!("{}.{}.{}", v.0, v.1, v.2);
    Some(match (platform, arch) {
        ("windows", "x86_64") => format!("windows-latest-negrGram_{s}_x64-setup.exe"),
        ("macos", "x86_64") => format!("macos-15-intel-negrGram_{s}_x86_64.dmg"),
        ("macos", "aarch64") => format!("macos-arm64-negrGram_{s}_arm64.dmg"),
        ("linux", "x86_64") => format!("ubuntu-24.04-negrGram_{s}_amd64.AppImage"),
        _ => return None,
    })
}
#[derive(Clone, Debug, Serialize)]
pub struct AvailableUpdate {
    tag: String,
    filename: String,
    size: u64,
    // Optional, independent digest provided by the GitHub release asset API.
    // Keep it native; never allow JS to select a checksum.
    #[serde(skip_serializing)]
    digest: Option<String>,
}
fn unique_asset<'a>(
    assets: &'a [serde_json::Value],
    filename: &str,
) -> Option<&'a serde_json::Value> {
    let mut matches = assets.iter().filter(|a| {
        a["name"].as_str() == Some(filename) && a["state"].as_str() == Some("uploaded")
    });
    let a = matches.next()?;
    matches.next().is_none().then_some(a)
}
fn choose_release(
    releases: &serde_json::Value,
    current: Version,
    platform: &str,
    arch: &str,
) -> Option<AvailableUpdate> {
    releases
        .as_array()?
        .iter()
        .filter_map(|r| {
            if r["draft"].as_bool() != Some(false) {
                return None;
            }
            let tag = r["tag_name"].as_str()?;
            let (v, stable, preview) = parse_tag(tag)?;
            if v <= current || r["prerelease"].as_bool() != Some(!stable) {
                return None;
            }
            let assets = r["assets"].as_array()?;
            let manifest = unique_asset(assets, "SHA256SUMS")?;
            manifest["size"]
                .as_u64()
                .filter(|n| *n > 0 && *n <= MANIFEST_LIMIT)?;
            let filename = asset_name(v, platform, arch)?;
            let asset = unique_asset(assets, &filename)?;
            let size = asset["size"]
                .as_u64()
                .filter(|n| *n > 0 && *n <= INSTALLER_LIMIT)?;
            let digest = match &asset["digest"] {
                serde_json::Value::Null => None,
                a => Some(
                    a.as_str()?
                        .strip_prefix("sha256:")
                        .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))?
                        .to_ascii_lowercase(),
                ),
            };
            Some((
                (v, stable, preview),
                AvailableUpdate {
                    tag: tag.into(),
                    filename,
                    size,
                    digest,
                },
            ))
        })
        .max_by_key(|(key, _)| *key)
        .map(|(_, a)| a)
}
fn find_update(temp: &Path) -> R<Option<AvailableUpdate>> {
    let listing = temp.join("releases.json");
    curl_to(RELEASE_API, &listing, 4 * 1024 * 1024, 40)?;
    let data = std::fs::read(&listing).map_err(|_| "Не удалось прочитать список релизов")?;
    let v: serde_json::Value =
        serde_json::from_slice(&data).map_err(|_| "Ошибочный ответ GitHub")?;
    let current = version(env!("CARGO_PKG_VERSION")).ok_or("Неверная версия приложения")?;
    if asset_name(current, std::env::consts::OS, std::env::consts::ARCH).is_none() {
        return Err("Для этой платформы проверьте официальные релизы".into());
    }
    Ok(choose_release(
        &v,
        current,
        std::env::consts::OS,
        std::env::consts::ARCH,
    ))
}
#[tauri::command]
pub async fn check_update(app: AppHandle, session: Session) -> R<Option<AvailableUpdate>> {
    tauri::async_runtime::spawn_blocking(move || {
        let epoch = gate_epoch(&app, &session)?;
        let _job = UpdateGuard::acquire()?;
        let dir = tempfile::tempdir().map_err(|_| "Не удалось создать временный каталог")?;
        let result = find_update(dir.path())?;
        recheck(&app, &session, epoch)?;
        Ok(result)
    })
    .await
    .map_err(|_| "Не удалось проверить обновления")?
}
#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    session: Session,
    tag: String,
) -> R<Option<Verification>> {
    tauri::async_runtime::spawn_blocking(move||{
        let epoch=gate_epoch(&app,&session)?;
        let _job=UpdateGuard::acquire()?;
        parse_tag(&tag).ok_or("Неверная версия релиза")?;
        let dir=tempfile::Builder::new().prefix("negrGram-update-").tempdir().map_err(|_|"Не удалось создать временный каталог")?;
        // Ignore all cached renderer-provided information except selecting the
        // previously displayed tag. Fresh repository metadata determines all paths.
        let update=find_update(dir.path())?.filter(|v|v.tag==tag).ok_or("Релиз изменился. Проверьте обновления ещё раз.")?;
        recheck(&app,&session,epoch)?;
        let base=format!("{ASSET_BASE}{}/",update.tag);
        let manifest_path=dir.path().join("SHA256SUMS");
        curl_to(&(base.clone()+"SHA256SUMS"),&manifest_path,MANIFEST_LIMIT,40)?;
        let manifest=std::fs::read_to_string(manifest_path).map_err(|_|"Некорректный SHA256SUMS")?;
        let expected=expected_digest(&manifest,&update.filename)?;
        if update.digest.as_ref().is_some_and(|api|api!=&expected){
            return Err("SHA256SUMS и контрольная сумма GitHub не совпадают".into());
        }
        recheck(&app,&session,epoch)?;
        let path=dir.path().join(&update.filename);
        if curl_to(&(base+&update.filename),&path,update.size,900)?!=update.size{
            return Err("Размер установщика не совпадает".into());
        }
        let actual=digest(safe_file(&path,INSTALLER_LIMIT)?,INSTALLER_LIMIT)?;
        if actual!=expected{return Err("Контрольная сумма не совпала. Установщик не открыт.".into());}
        recheck(&app,&session,epoch)?;
        let action=if cfg!(target_os="windows"){
            "Открыть установщик? Он обновит программу на месте. Данные аккаунтов не удаляйте."
        }else if cfg!(target_os="macos"){
            "Открыть DMG? Закройте программу и замените negrGram.app вручную."
        }else{
            "Открыть папку с AppImage? Закройте программу и замените файл приложения вручную."
        };
        let approve=app.dialog().message(format!(
            "Обновление {} скачано с GitHub. SHA-256 совпадает, но цифровая подпись издателя не проверена. {}",
            update.tag,action
        )).title("Подтверждение установки negrGram")
            .buttons(tauri_plugin_dialog::MessageDialogButtons::YesNo).blocking_show();
        if !approve{return Ok(None);}
        recheck(&app,&session,epoch)?;
        // Verify again after the interactive delay before handoff. Linux never
        // auto-executes the downloaded AppImage; the user copies it manually.
        if digest(safe_file(&path,update.size)?,update.size)?!=actual{
            return Err("Файл обновления изменился после проверки".into());
        }
        #[cfg(target_os="linux")]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path,std::fs::Permissions::from_mode(0o700)).map_err(|_|"Не удалось подготовить AppImage")?;
        }
        let gate=app.state::<Guard>(); let g=gate.lock().map_err(|_|"Защита приложения недоступна")?;
        g.check_epoch(&session,epoch)?;
        #[cfg(target_os="windows")]
        let opened=Command::new(&path).spawn();
        #[cfg(target_os="macos")]
        let opened=Command::new("/usr/bin/open").arg(&path).spawn();
        #[cfg(target_os="linux")]
        let opened=Command::new("/usr/bin/xdg-open").arg(dir.path()).spawn();
        #[cfg(not(any(target_os="windows",target_os="macos",target_os="linux")))]
        return Err("Автоматическое открытие не поддерживается".into());
        #[cfg(any(target_os="windows",target_os="macos",target_os="linux"))]
        opened.map_err(|_|"Не удалось открыть проверенное обновление")?;
        // Keep the private, verified staging directory only on a successful
        // handoff. Any errors or declined prompt clean it up automatically.
        let _kept=dir.keep();
        Ok(Some(Verification{filename:update.filename,sha256:actual,matches:true}))
    }).await.map_err(|_|"Не удалось загрузить обновление")?
}
#[cfg(test)]
mod automatic_update_tests {
    use super::*;
    use serde_json::{json, Value};
    fn release(tag: &str, stable: bool) -> Value {
        let v = parse_tag(tag).unwrap().0;
        let assets=([("windows","x86_64"),("linux","x86_64"),("macos","x86_64"),("macos","aarch64")])
            .iter().map(|(os,arch)|json!({"name":asset_name(v,os,arch).unwrap(),"state":"uploaded","size":321,"digest":"sha256:".to_owned()+&"f".repeat(64)}))
            .chain(std::iter::once(json!({"name":"SHA256SUMS","state":"uploaded","size":601}))).collect::<Vec<_>>();
        json!({"tag_name":tag,"draft":false,"prerelease":!stable,"assets":assets})
    }
    #[test]
    fn parses_and_orders_only_actual_release_tags() {
        assert!(parse_tag("v1.4.10-preview.2") > parse_tag("v1.4.10-preview.1"));
        assert!(parse_tag("v1.4.10") > parse_tag("v1.4.10-preview.99"));
        assert!(parse_tag("v1.4.10-preview.1") > parse_tag("v1.4.9"));
        for tag in [
            "../1.4.4",
            "v1.4.4/escape",
            "v1.4.bad",
            "v1.4.01",
            "v1.4.4-preview.0",
            "v1.4.4-other",
            "v1.4.4-preview.1.extra",
        ] {
            assert!(parse_tag(tag).is_none(), "{tag}");
        }
    }
    #[test]
    fn chooses_expected_os_version_and_prefers_stable_for_same_new_version() {
        let releases = json!([
            release("v1.4.3", true),
            release("v1.4.4-preview.2", false),
            release("v1.4.4-preview.1", false),
            release("v1.4.4", true)
        ]);
        for (os, arch, filename) in [
            (
                "windows",
                "x86_64",
                "windows-latest-negrGram_1.4.4_x64-setup.exe",
            ),
            (
                "linux",
                "x86_64",
                "ubuntu-24.04-negrGram_1.4.4_amd64.AppImage",
            ),
            (
                "macos",
                "x86_64",
                "macos-15-intel-negrGram_1.4.4_x86_64.dmg",
            ),
            ("macos", "aarch64", "macos-arm64-negrGram_1.4.4_arm64.dmg"),
        ] {
            let row = choose_release(&releases, (1, 4, 3), os, arch).unwrap();
            assert_eq!(row.tag, "v1.4.4");
            assert_eq!(row.filename, filename);
        }
        assert!(choose_release(&releases, (1, 4, 4), "windows", "x86_64").is_none());
        assert!(choose_release(&releases, (1, 4, 3), "windows", "aarch64").is_none());
    }
    #[test]
    fn rejects_draft_bad_hash_duplicate_wrong_product_and_missing_manifest() {
        let choose = |r: Value| choose_release(&json!([r]), (1, 4, 3), "windows", "x86_64");
        let valid = release("v1.4.4", true);
        let mut bad = valid.clone();
        bad["draft"] = json!(true);
        assert!(choose(bad).is_none());
        let mut bad = valid.clone();
        bad["assets"][0]["digest"] = json!("md5:ffff");
        assert!(choose(bad).is_none());
        let mut bad = valid.clone();
        bad["assets"][0]["name"] = json!("other_x64-setup.exe");
        assert!(choose(bad).is_none());
        let mut bad = valid.clone();
        bad["assets"].as_array_mut().unwrap().pop();
        assert!(choose(bad).is_none());
        let mut bad = valid.clone();
        bad["assets"]
            .as_array_mut()
            .unwrap()
            .push(valid["assets"][0].clone());
        assert!(choose(bad).is_none());
    }
    #[test]
    fn caps_stream_without_content_length_and_prevents_concurrent_updates() {
        let mut out = Vec::new();
        assert_eq!(bounded_copy(&b"abcd"[..], &mut out, 4).unwrap(), 4);
        let mut out = Vec::new();
        assert!(bounded_copy(std::io::repeat(1), &mut out, 4).is_err());
        assert_eq!(out.len(), 5);
        assert!(bounded_copy(&b""[..], Vec::new(), 4).is_err());
        let job = UpdateGuard::acquire().unwrap();
        assert!(UpdateGuard::acquire().is_err());
        drop(job);
        assert!(UpdateGuard::acquire().is_ok());
    }
}
