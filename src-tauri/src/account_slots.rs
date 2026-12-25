// Switching accounts does not migrate or delete their data. Explicit logout
// leaves the old encrypted archive in place; a never-used directory is chosen
// for the next identity instead of reattaching the previous person's archive.
use crate::{
    security::{atomic, profile, R},
    session::Session,
};
use std::path::{Path, PathBuf};
fn pointer(base: &Path, slot: u8) -> PathBuf {
    base.join(format!("profile-{slot}.generation"))
}
fn pending(base: &Path, slot: u8) -> PathBuf {
    base.join(format!("profile-{slot}.logout"))
}
fn interrupted(base: &Path, slot: u8) -> PathBuf {
    base.join(format!("profile-{slot}.interrupted"))
}
fn read(path: &Path) -> R<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}
fn fresh(base: &Path, slot: u8, token: &str) -> R<PathBuf> {
    if token.len() != 32 || !token.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("Некорректный каталог профиля".into());
    }
    let base = base.canonicalize().map_err(|e| e.to_string())?;
    let next = base.join(format!("profile-{slot}-{token}"));
    if !next.is_dir() || next.canonicalize().map_err(|e| e.to_string())? != next {
        return Err("Каталог профиля недоступен".into());
    }
    Ok(next)
}
pub fn current(base: &Path, slot: u8) -> R<PathBuf> {
    let legacy = profile(&base.canonicalize().map_err(|e| e.to_string())?, slot)?;
    if matches!(std::fs::symlink_metadata(&legacy),Ok(m) if !m.is_dir())
        || (legacy.exists() && legacy.canonicalize().map_err(|e| e.to_string())? != legacy)
    {
        return Err("Небезопасный каталог профиля".into());
    }
    match read(&pointer(base, slot))? {
        Some(t) => fresh(base, slot, &t),
        None => Ok(legacy),
    }
}
// Mark the first fresh run before creating an archive. A legacy archive
// whose Telegram identity can no longer be proven must not follow a new login.
pub fn was_bound(root: &Path) -> R<bool> {
    let p = root.join("identity.state");
    match read(&p)?.as_deref() {
        Some("bound" | "legacy") => Ok(true),
        Some("new") => Ok(false),
        Some(_) => Err("Некорректная привязка профиля".into()),
        None => {
            let legacy = root
                .join("archive.sqlite")
                .try_exists()
                .map_err(|e| e.to_string())?
                || root
                    .join("negrgram_settings.json")
                    .try_exists()
                    .map_err(|e| e.to_string())?;
            atomic(&p, if legacy { b"legacy" } else { b"new" })?;
            Ok(legacy)
        }
    }
}
pub fn bind(root: &Path) -> R<()> {
    atomic(&root.join("identity.state"), b"bound")
}
pub fn prepare(base: &Path, slot: u8) -> R<()> {
    profile(base, slot)?;
    if read(&pending(base, slot))?.is_some() {
        return Err("Выход уже начат".into());
    }
    let token = Session::new(slot)?.generation;
    // create_dir fails on collision (including a dangling symlink).
    std::fs::create_dir(base.join(format!("profile-{slot}-{token}"))).map_err(|e| e.to_string())?;
    fresh(base, slot, &token)?;
    atomic(&pending(base, slot), token.as_bytes())
}
pub fn cancel(base: &Path, slot: u8) -> R<()> {
    if let Some(t) = read(&pending(base, slot))? {
        let dir = fresh(base, slot, &t)?;
        std::fs::remove_file(pending(base, slot)).map_err(|e| e.to_string())?;
        // Only the empty, newly created directory; never recurse.
        let _ = std::fs::remove_dir(dir);
    }
    Ok(())
}
pub fn finish(base: &Path, slot: u8, confirmed: bool) -> R<()> {
    let Some(t) = read(&pending(base, slot))? else {
        return Ok(());
    };
    fresh(base, slot, &t)?;
    if !confirmed {
        atomic(&interrupted(base, slot), b"1")?;
    }
    atomic(&pointer(base, slot), t.as_bytes())?;
    std::fs::remove_file(pending(base, slot)).map_err(|e| e.to_string())
}
pub fn recover(base: &Path, slot: u8) -> R<bool> {
    if read(&pending(base, slot))?.is_some() {
        finish(base, slot, false)?;
    }
    interrupted(base, slot)
        .try_exists()
        .map_err(|e| e.to_string())
}
pub fn acknowledge(base: &Path, slot: u8) -> R<()> {
    match std::fs::remove_file(interrupted(base, slot)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn logout_isolates_without_replacing_other_slots_or_deleting_the_old_archive() {
        let d = tempfile::tempdir().unwrap();
        let b = d.path();
        for s in 1..=3 {
            std::fs::create_dir_all(profile(b, s).unwrap()).unwrap();
        }
        let old = current(b, 2).unwrap();
        std::fs::write(old.join("archive.sqlite"), b"old").unwrap();
        prepare(b, 2).unwrap();
        assert_eq!(current(b, 2).unwrap(), old);
        assert!(prepare(b, 2).is_err());
        cancel(b, 2).unwrap();
        assert_eq!(current(b, 2).unwrap(), old);
        prepare(b, 2).unwrap();
        finish(b, 2, true).unwrap();
        assert!(!recover(b, 2).unwrap());
        assert_ne!(current(b, 2).unwrap(), old);
        assert!(!current(b, 2).unwrap().join("archive.sqlite").exists());
        assert_eq!(std::fs::read(old.join("archive.sqlite")).unwrap(), b"old");
        // The account resolver deliberately canonicalizes its root. Temporary
        // directories can be aliases on macOS (/var -> /private/var) and use
        // short names or verbatim prefixes on Windows.
        assert_eq!(
            current(b, 3).unwrap(),
            profile(b, 3).unwrap().canonicalize().unwrap()
        );
    }
    #[cfg(unix)]
    #[test]
    fn canonical_base_alias_is_accepted_but_linked_account_directory_is_rejected() {
        use std::os::unix::fs::symlink;
        let d = tempfile::tempdir().unwrap();
        let real = d.path().join("real");
        let alias = d.path().join("alias");
        let other = d.path().join("other");
        std::fs::create_dir_all(real.join("account-2")).unwrap();
        std::fs::create_dir(&other).unwrap();
        symlink(&real, &alias).unwrap();
        assert_eq!(
            current(&alias, 2).unwrap(),
            real.join("account-2").canonicalize().unwrap()
        );
        symlink(&other, real.join("account-3")).unwrap();
        assert!(current(&alias, 3).is_err());
    }

    #[test]
    fn interrupted_logout_never_reuses_the_previous_archive_or_claims_remote_revocation() {
        let d = tempfile::tempdir().unwrap();
        let b = d.path();
        let old = current(b, 1).unwrap();
        prepare(b, 1).unwrap();
        assert!(recover(b, 1).unwrap());
        assert_ne!(current(b, 1).unwrap(), old);
        assert!(recover(b, 1).unwrap());
        acknowledge(b, 1).unwrap();
        assert!(!recover(b, 1).unwrap());
        std::fs::write(pointer(b, 3), "../../elsewhere").unwrap();
        assert!(current(b, 3).is_err());
    }
}

#[test]
fn fresh_cancelled_login_is_not_mistaken_for_an_existing_identity() {
    let d = tempfile::tempdir().unwrap();
    let p = d.path();
    assert!(!was_bound(p).unwrap());
    std::fs::write(p.join("archive.sqlite"), b"").unwrap();
    assert!(!was_bound(p).unwrap());
    bind(p).unwrap();
    assert!(was_bound(p).unwrap());
    let legacy = tempfile::tempdir().unwrap();
    std::fs::write(legacy.path().join("archive.sqlite"), b"").unwrap();
    assert!(was_bound(legacy.path()).unwrap());
}
