#[path = "../src/security.rs"]
mod security;
#[path = "../src/session.rs"]
mod session;
#[path = "../src/transfer.rs"]
mod transfer;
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
