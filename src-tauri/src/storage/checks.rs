use super::*;
use aes_gcm::KeyInit;
fn db() -> Result<Connection> {
    let db = Connection::open_in_memory()?;
    init(&db)?;
    crate::vault::bind(&db, aes_gcm::Aes256Gcm::new_from_slice(&[2; 32]).unwrap())?;
    db.execute("INSERT INTO archive_access VALUES(9,1)", [])?;
    Ok(db)
}
fn message(i: i64) -> Json {
    json!({"@type":"message","chat_id":9,"id":i,"can_be_saved":true,"content":{"@type":"messageText","text":{"text":"<secret & words>"}}})
}
fn size(db: &Connection, tab: &str) -> i64 {
    db.query_row(&format!("SELECT count(*) FROM {tab}"), [], |r| r.get(0))
        .unwrap()
}
#[test]
fn gates_secret_cloud_permissions_timers_and_unknown_chats() -> Result<()> {
    let db = db()?;
    let mut c = policy::Chats::default();
    let mut v = json!({"@type":"updateNewChat","chat":{"id":9,"type":{"@type":"chatTypeSecret"},"has_protected_content":false,"message_auto_delete_time":0}});
    assert!(!c.can(9, false));
    c.observe(&db, &v)?;
    assert!(!c.can(9, false));
    v["chat"]["type"]["@type"] = json!("chatTypeSupergroup");
    c.observe(&db, &v)?;
    assert!(c.can(9, false));
    assert!(!c.can(9, true));
    for (k, field, on, off) in [
        (
            "updateChatHasProtectedContent",
            "has_protected_content",
            json!(true),
            json!(false),
        ),
        (
            "updateChatMessageAutoDeleteTime",
            "message_auto_delete_time",
            json!(30),
            json!(0),
        ),
    ] {
        let mut q = json!({"@type":k,"chat_id":9});
        q[field] = on;
        c.observe(&db, &q)?;
        assert!(!c.can(9, false));
        q[field] = off;
        c.observe(&db, &q)?;
        assert!(c.can(9, false));
    }
    for (key, value) in [
        ("can_be_saved", json!(false)),
        ("can_be_saved", Json::Null),
        ("ephemeral_content", json!({})),
        ("ephemeral_message_id", json!(1)),
        (
            "receiver_id",
            json!({"@type":"messageSenderUser","user_id":24}),
        ),
        ("auto_delete_in", json!(0.5)),
        (
            "self_destruct_type",
            json!({"@type":"messageSelfDestructTypeImmediately"}),
        ),
        ("is_content_secret", json!(true)),
    ] {
        let mut m = message(1);
        m[key] = value;
        cache(&db, &m, true)?;
        assert_eq!(size(&db, "messages"), 0, "{key}");
    }
    Ok(())
}
#[test]
fn exact_retained_ids_edit_toggle_and_revocation() -> Result<()> {
    let db = db()?;
    cache(&db, &message(1), false)?;
    let mut edit = message(1)["content"].clone();
    edit["text"]["text"] = json!("updated");
    change(
        &db,
        &json!({"@type":"updateMessageContent","chat_id":9,"message_id":1,"new_content":edit}),
        &json!({"archiveAntiEdit":false}),
    )?;
    assert_eq!(size(&db, "message_history"), 0);
    let del =
        json!({"@type":"updateDeleteMessages","chat_id":9,"message_ids":[1,2],"is_permanent":true});
    assert!(change(&db, &del, &json!({"archiveAntiDelete":false}))?.is_empty());
    assert_eq!(change(&db, &del, &json!({}))?, vec![1]);
    assert_eq!(timeline(&db, &json!({}))?.len(), 1);
    policy::deny_existing(&db, 9, 1)?;
    assert_eq!(size(&db, "messages"), 0);
    cache(&db, &message(1), true)?;
    assert_eq!(size(&db, "messages"), 0);
    Ok(())
}
#[test]
fn filtered_streaming_export_escapes_html_and_omits_paths() -> Result<()> {
    let db = db()?;
    let mut m = message(1);
    m["reply_to"] = json!({"content":"hidden reply"});
    m["content"]["local_metadata"] = json!({"path":"/private/path"});
    cache(&db, &m, false)?;
    change(
        &db,
        &json!({"@type":"updateDeleteMessages","chat_id":9,"message_ids":[1],"is_permanent":true}),
        &json!({}),
    )?;
    for fmt in ["txt", "json", "html"] {
        let mut out = vec![];
        assert_eq!(
            export::write(
                &db,
                &json!({"query":"secret","event":"deleted"}),
                fmt,
                &mut out,
                || Ok(())
            )?,
            1
        );
        let s = String::from_utf8(out)?;
        assert!(!s.contains("/private/path") && !s.contains("hidden reply"));
        if fmt == "html" {
            assert!(s.contains("&lt;secret &amp; words&gt;"));
        }
        if fmt == "json" {
            assert_eq!(serde_json::from_str::<Json>(&s)?[0]["message_id"], 1);
        }
    }
    db.execute("UPDATE archive_access SET allowed=0", [])?;
    assert!(timeline(&db, &json!({}))?.is_empty());
    Ok(())
}
#[test]
fn retention_quota_cascade_and_restart() -> Result<()> {
    let t = tempfile::tempdir()?;
    let file = t.path().join("test.db");
    for pass in 0..2 {
        let db = Connection::open(&file)?;
        init(&db)?;
        crate::vault::bind(&db, aes_gcm::Aes256Gcm::new_from_slice(&[2; 32]).unwrap())?;
        if pass == 0 {
            for i in 1..=3 {
                cache(&db, &message(i), false)?;
            }
            db.execute(
                "UPDATE messages SET captured=unixepoch()-9*86400 WHERE id=1",
                [],
            )?;
            db.execute("INSERT INTO media VALUES(9,1,seal('media'))", [])?;
            db.execute(
                "INSERT INTO message_history(chat,id,data) VALUES(9,1,seal('before'))",
                [],
            )?;
            db.execute("INSERT INTO attachments VALUES(5,9,1)", [])?;
            limits::apply(&db, &json!({}))?;
            assert_eq!(size(&db, "messages"), 3);
        } else {
            assert_eq!(size(&db, "messages"), 3);
            limits::apply(&db, &json!({"archiveDays":7}))?;
            assert_eq!(size(&db, "messages"), 2);
            for tab in ["attachments", "media", "message_history"] {
                assert_eq!(size(&db, tab), 0);
            }
            let quota = db.query_row("SELECT length(data) FROM messages WHERE id=3", [], |r| {
                r.get(0)
            })?;
            limits::bytes(&db, quota)?;
            assert_eq!(size(&db, "messages"), 1);
            assert_eq!(
                db.query_row("SELECT id FROM messages", [], |r| r.get::<_, i64>(0))?,
                3
            );
        }
    }
    Ok(())
}

#[test]
fn reloaded_edit_precedes_incremental_and_stale_history() -> Result<()> {
    let db = db()?;
    let original = message(1);
    revisions::snapshot(&db, &original, false, true)?;
    let mut newer = original.clone();
    newer["edit_date"] = json!(40);
    newer["content"]["text"]["text"] = json!("second");
    revisions::snapshot(&db, &newer, false, true)?;
    let repeat = json!({"@type":"updateMessageContent","chat_id":9,"message_id":1,"new_content":newer["content"]});
    change(&db, &repeat, &json!({}))?;
    revisions::snapshot(&db, &original, false, true)?;
    let saved: String = db.query_row("SELECT unseal(data) FROM messages", [], |r| r.get(0))?;
    assert_eq!(
        serde_json::from_str::<Json>(&saved)?["content"]["text"]["text"],
        "second"
    );
    assert_eq!(size(&db, "message_history"), 1);
    Ok(())
}
