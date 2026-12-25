//! Closed WebView interface to the current account's TDLib proxy list.
//! TDLib owns persistence. Never forward raw addedProxy/addedProxies replies,
//! credentials, arbitrary @extra objects or native error messages to the renderer.
use crate::models::{kind, Json};
use base64::{engine::general_purpose, Engine};
use serde_json::json;
use std::net::IpAddr;

const BAD: &str = "Недопустимые параметры прокси";

fn token(v: &Json) -> Option<&str> {
    v.as_str().filter(|s| {
        (1..=64).contains(&s.len())
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    })
}

fn server(v: &Json) -> Option<&str> {
    let raw = v.as_str()?;
    if raw.len() > 255 {
        return None;
    }
    let s = raw.trim();
    if let Some(ip) = s.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
        return ip.parse::<std::net::Ipv6Addr>().is_ok().then_some(ip);
    }
    if s.parse::<IpAddr>().is_ok() {
        return Some(s);
    }
    // A numeric dotted spelling which failed IpAddr parsing is not a hostname.
    if s.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        return None;
    }
    let host = s;
    (!host.is_empty()
        && host.len() <= 253
        && host.split('.').all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        }))
    .then_some(s)
}

fn credential(v: &Json) -> Option<&str> {
    if v.is_null() {
        return Some("");
    }
    v.as_str()
        .filter(|s| s.len() <= 255 && !s.chars().any(char::is_control))
}

// Telegram links can carry a URL-safe base64 secret. TDLib accepts the
// hexadecimal representation. Leave protocol-specific semantics to TDLib.
fn secret(v: &Json) -> Option<String> {
    let raw = v.as_str()?;
    if raw.len() > 544 {
        return None;
    }
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    let valid = |bytes: &Vec<u8>| {
        bytes.len() == 16
            || (bytes.len() == 17 && bytes[0] == 0xdd)
            || ((18..=270).contains(&bytes.len()) && bytes[0] == 0xee)
    };
    let hex = (s.len() % 2 == 0 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| {
            (0..s.len())
                .step_by(2)
                .map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok())
                .collect::<Option<Vec<u8>>>()
        })
        .flatten()
        .filter(valid);
    // An all-hex-character base64 token (for example, 22 "A"s) need not
    // be a valid hex secret. Accept either interpretation if well-formed.
    let bytes = hex.or_else(|| {
        [
            general_purpose::URL_SAFE_NO_PAD,
            general_purpose::URL_SAFE,
            general_purpose::STANDARD_NO_PAD,
            general_purpose::STANDARD,
        ]
        .iter()
        .find_map(|codec| codec.decode(s).ok().filter(valid))
    })?;
    Some(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn proxy_id(v: &Json) -> Option<i64> {
    v.as_i64().filter(|n| (1..=i32::MAX as i64).contains(n))
}

pub fn validated(q: &Json) -> Result<Json, String> {
    let t = token(&q["token"]).ok_or(BAD)?;
    let op = q["op"].as_str().ok_or(BAD)?;
    let fields: &[&str] = match op {
        "add" if q["kind"] == "mtproto" => &["server", "port", "kind", "secret"],
        "add" if q["kind"] == "socks5" => &["server", "port", "kind", "username", "password"],
        "enable" | "remove" | "ping" => &["id"],
        "list" | "disable" | "cancel" => &[],
        _ => return Err(BAD.into()),
    };
    if !q.as_object().is_some_and(|o| {
        o.keys()
            .all(|k| matches!(k.as_str(), "@type" | "token" | "op") || fields.contains(&k.as_str()))
    }) {
        return Err(BAD.into());
    }
    let native = match op {
        "add" => {
            let host = server(&q["server"]).ok_or(BAD)?;
            let port = q["port"]
                .as_i64()
                .filter(|n| (1..=65535).contains(n))
                .ok_or(BAD)?;
            let ty = if q["kind"] == "mtproto" {
                json!({"@type":"proxyTypeMtproto","secret":secret(&q["secret"]).ok_or(BAD)?})
            } else {
                let username = credential(&q["username"]).ok_or(BAD)?;
                let password = credential(&q["password"]).ok_or(BAD)?;
                if username.is_empty() && !password.is_empty() {
                    return Err(BAD.into());
                }
                json!({"@type":"proxyTypeSocks5","username":username,"password":password})
            };
            json!({"@type":"addProxy","proxy":{"@type":"proxy","server":host,"port":port,"type":ty},"enable":true})
        }
        "cancel" => Json::Null, // Worker-only: never forwarded to TDLib.
        "list" => json!({"@type":"getProxies"}),
        "disable" => json!({"@type":"disableProxy"}),
        "enable" | "remove" => {
            json!({"@type":if op=="enable" {"enableProxy"} else {"removeProxy"},"proxy_id":proxy_id(&q["id"]).ok_or(BAD)?})
        }
        // This TDLib's pingProxy takes a proxy OBJECT, not an ID. Resolve it
        // entirely natively; a missing ID must never result in a direct ping.
        "ping" => {
            proxy_id(&q["id"]).ok_or(BAD)?;
            json!({"@type":"getProxies"})
        }
        _ => return Err(BAD.into()),
    };
    Ok(json!({"@type":"proxy","token":t,"op":op,"native":native,"id":q["id"]}))
}

pub fn start(mut q: Json, epoch: u64) -> Json {
    let mut n = q["native"].take();
    n["@extra"] = json!({"ngProxy":{"token":q["token"],"op":q["op"],"epoch":epoch,"id":q["id"],"resolve":q["op"]=="ping"}});
    n
}

pub fn failure(tag: &Json, code: &str) -> Json {
    json!({"@type":"proxyResult","token":tag["token"],"op":tag["op"],"ok":false,"error":code})
}

fn summary(entry: &Json) -> Option<Json> {
    let p = &entry["proxy"];
    let ty = match kind(&p["type"]) {
        "proxyTypeSocks5" => "socks5",
        "proxyTypeMtproto" => "mtproto",
        "proxyTypeHttp" => "http",
        _ => return None,
    };
    Some(json!({
        "id":proxy_id(&entry["id"])?,"server":server(&p["server"])?,
        "port":p["port"].as_u64().filter(|n|(1..=65535).contains(n))?,
        "kind":ty,"enabled":entry["is_enabled"].as_bool()?
    }))
}

pub enum Reply {
    Emit(Json),
    Send(Json),
}

pub fn reply(v: &Json, tag: &Json) -> Reply {
    let op = tag["op"].as_str().unwrap_or_default();
    let error = |code: &str| Reply::Emit(failure(tag, code));
    if kind(v) == "error" {
        return error(match (op, v["code"].as_i64()) {
            ("ping", _) => "ping_failed",
            ("enable" | "remove", Some(400 | 404)) => "not_found",
            (_, Some(400)) => "invalid_proxy",
            _ => "unavailable",
        });
    }
    let mut result = json!({"@type":"proxyResult","token":tag["token"],"op":op,"ok":true});
    match (op, kind(v)) {
        ("list", "addedProxies") => {
            let Some(entries) = v["proxies"].as_array() else {
                return error("unexpected_response");
            };
            result["proxies"] = json!(entries.iter().filter_map(summary).collect::<Vec<_>>());
        }
        ("ping", "addedProxies") if tag["resolve"] == true => {
            let Some(entry) = v["proxies"].as_array().and_then(|a| {
                a.iter()
                    .find(|p| p["id"] == tag["id"] && summary(p).is_some())
            }) else {
                return error("not_found");
            };
            let mut next = tag.clone();
            next["resolve"] = json!(false);
            return Reply::Send(
                json!({"@type":"pingProxy","proxy":entry["proxy"],"@extra":{"ngProxy":next}}),
            );
        }
        ("ping", "seconds") if tag["resolve"] == false => {
            let Some(s) = v["seconds"].as_f64().filter(|s| s.is_finite() && *s >= 0.) else {
                return error("unexpected_response");
            };
            result["latencyMs"] = json!((s * 1000.).round() as u64);
        }
        ("add", "addedProxy") if v["is_enabled"] == true => {}
        ("enable" | "disable" | "remove", "ok") => {}
        _ => return error("unexpected_response"),
    }
    Reply::Emit(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn add() -> Json {
        json!({"@type":"proxy","op":"add","kind":"socks5","server":"[::1]","port":1080,"username":"guest","password":"never-echo","token":"a_b-3"})
    }
    #[test]
    fn rebuild_allowlist_and_keep_credentials_out_of_correlation() {
        let q = start(validated(&add()).unwrap(), 5);
        assert_eq!(kind(&q), "addProxy");
        assert_eq!(q["proxy"]["server"], "::1");
        assert_eq!(q["proxy"]["type"]["password"], "never-echo");
        assert_eq!(q["enable"], true);
        assert_eq!(q["@extra"]["ngProxy"]["epoch"], 5);
        assert!(!q["@extra"].to_string().contains("never-echo"));
        for (k, val) in [
            ("server", json!("http://proxy.net:80/path")),
            ("server", json!("evil@proxy.net")),
            ("server", json!("bad..name")),
            ("server", json!("001.002.003.004")),
            ("port", json!(0)),
            ("port", json!(65536)),
            ("password", json!("bad\n")),
            ("username", json!("a".repeat(256))),
            ("token", json!("bad\n")),
            ("@extra", json!({"ngProxy":{}})),
            ("native", json!({"@type":"destroy"})),
        ] {
            let mut q = add();
            q[k] = val;
            assert_eq!(validated(&q).unwrap_err(), BAD, "reject {k}");
        }
        for op in ["ping", "remove", "enable"] {
            assert!(validated(&json!({"@type":"proxy","op":op,"id":0,"token":"a"})).is_err());
        }
    }
    #[test]
    fn validate_secret_formats_and_return_only_hex() {
        let plain = "ab".repeat(16);
        for val in [
            plain.clone(),
            format!("dd{plain}"),
            format!("ee{plain}746573742e6f7267"),
            general_purpose::URL_SAFE_NO_PAD.encode([0xab; 16]),
            general_purpose::STANDARD.encode([0xff; 16]),
            "A".repeat(22),
        ] {
            let s = secret(&json!(val)).unwrap();
            assert!(s.len() >= 32 && s.bytes().all(|c| c.is_ascii_hexdigit()));
        }
        for bad in [
            "",
            "abcd",
            "https://server/",
            &"f".repeat(34),
            &"g".repeat(600),
        ] {
            assert!(secret(&json!(bad)).is_none());
        }
    }
    #[test]
    fn list_and_errors_are_redacted_and_ping_uses_exact_native_proxy() {
        let q = start(validated(&add()).unwrap(), 1);
        let entry = json!({"@type":"addedProxy","id":2,"proxy":q["proxy"],"is_enabled":true,"comment":"secret comment"});
        let list = json!({"@type":"addedProxies","proxies":[entry]});
        let tag = json!({"op":"list","token":"t"});
        let Reply::Emit(public) = reply(&list, &tag) else {
            panic!()
        };
        assert_eq!(
            public["proxies"][0],
            json!({"id":2,"kind":"socks5","server":"::1","port":1080,"enabled":true})
        );
        assert!(!public.to_string().contains("never-echo"));
        let Reply::Emit(err) = reply(
            &json!({"@type":"error","message":"never-echo","code":400}),
            &tag,
        ) else {
            panic!()
        };
        assert!(!err.to_string().contains("never-echo"));
        let mut p = json!({"op":"ping","token":"t","resolve":true,"id":3});
        let Reply::Emit(err) = reply(&list, &p) else {
            panic!()
        };
        assert_eq!(err["error"], "not_found");
        p["id"] = json!(2);
        let Reply::Send(native) = reply(&list, &p) else {
            panic!()
        };
        assert_eq!(native["proxy"], q["proxy"]);
        let Reply::Emit(rtt) = reply(
            &json!({"@type":"seconds","seconds":0.1234}),
            &native["@extra"]["ngProxy"],
        ) else {
            panic!()
        };
        assert_eq!(rtt["latencyMs"], 123);
    }
}
