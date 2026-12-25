#[path = "../src/account_slots.rs"]
mod account_slots;
#[path = "../src/privacy_settings.rs"]
mod privacy_settings;
#[path = "../src/security.rs"]
mod security;
#[path = "../src/session.rs"]
mod session;
#[path = "../src/theme_settings.rs"]
mod theme_settings;
#[path = "../src/portable.rs"]
mod transfer;
#[path = "../src/workspace_settings.rs"]
mod workspace_settings;
use serde_json::json;
#[test]
fn isolated_sessions_and_databases() {
    let temp = tempfile::tempdir().unwrap();
    let base = temp.path();
    for n in 1..=3 {
        let path = security::profile(base, n).unwrap();
        std::fs::create_dir_all(path.join("db")).unwrap();
        std::fs::write(path.join("db/session"), [n]).unwrap();
        let db = rusqlite::Connection::open(path.join("archive.sqlite")).unwrap();
        db.execute("CREATE TABLE account(slot INTEGER)", [])
            .unwrap();
        db.execute("INSERT INTO account VALUES(?)", [n]).unwrap();
    }
    for n in 1..=3 {
        let mut gate = security::Gate::new(base.into()).unwrap();
        gate.switch(n).unwrap();
        let gate = security::Gate::new(base.into()).unwrap();
        assert_eq!(std::fs::read(gate.root.join("db/session")).unwrap(), [n]);
        assert_eq!(
            rusqlite::Connection::open(gate.root.join("archive.sqlite"))
                .unwrap()
                .query_row("SELECT slot FROM account", [], |r| r.get::<_, u8>(0))
                .unwrap(),
            n
        );
    }
    assert!(security::profile(base, 4).is_err());
    assert!(security::profile(base, 0).is_err());
}
#[test]
fn backup_roundtrip() {
    let data = json!({"ghost":true,"scale":115,"accent":"#112233","archive":false});
    let mut incoming = data.clone();
    incoming["pin"] = json!("secret");
    incoming["api_hash"] = json!("secret");
    assert_eq!(transfer::settings(&incoming).unwrap(), data);
    assert!(transfer::settings(&json!({"scale":999})).is_err());
}
#[test]
fn transcript_formats() {
    let rows = json!([{"text":"<script> & Тест","sender":"А","date":"2026"}]);
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&transfer::render(&rows, "json").unwrap())
            .unwrap(),
        rows
    );
    let text = |fmt| String::from_utf8(transfer::render(&rows, fmt).unwrap()).unwrap();
    assert!(text("md").contains("    <script> & Тест"));
    assert!(text("html").contains("&lt;script&gt; &amp; Тест"));
    assert!(transfer::render(&rows, "exe").is_err());
}

#[cfg(target_os = "linux")]
#[test]
fn startup_xdg_roundtrip() {
    // Exercise the same XDG backend as the plugin without writing any real
    // login preferences or attempting to start a graphical login session.
    use std::{env, path::PathBuf, process::Command};
    const CHILD: &str = "NEGRGRAM_XDG_TEST_HOME";
    if let Some(dir) = env::var_os(CHILD) {
        let home = PathBuf::from(dir);
        assert_eq!(home, PathBuf::from(env::var_os("HOME").unwrap()));
        assert!(
            home.starts_with(env::temp_dir()) && home.join(".isolated-negrgram-test").is_file()
        );
        let binary = env::current_exe().unwrap();
        let manager = auto_launch::AutoLaunch::new(
            "negrGram-test",
            binary.to_str().unwrap(),
            auto_launch::LinuxLaunchMode::XdgAutostart,
            &[] as &[&str],
        );
        assert!(!manager.is_enabled().unwrap());
        manager.enable().unwrap();
        assert!(manager.is_enabled().unwrap());
        let entry = home.join(".config/autostart/negrGram-test.desktop");
        let record = std::fs::read_to_string(&entry).unwrap();
        assert!(record.contains("Exec=") && record.contains(binary.to_str().unwrap()));
        manager.disable().unwrap();
        assert!(!manager.is_enabled().unwrap());
        assert!(!entry.exists());
        return;
    }
    let home = tempfile::tempdir().unwrap();
    std::fs::write(home.path().join(".isolated-negrgram-test"), b"test").unwrap();
    let result = Command::new(env::current_exe().unwrap())
        .args(["--exact", "startup_xdg_roundtrip"])
        .env(CHILD, home.path())
        .env("HOME", home.path())
        .env("XDG_CONFIG_HOME", home.path().join(".config"))
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stdout)
    );
}
