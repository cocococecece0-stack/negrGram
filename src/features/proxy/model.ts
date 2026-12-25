export type ProxyKind = "socks5" | "mtproto";
export type ProxyEntry = {
  id: number;
  kind: ProxyKind | "http";
  server: string;
  port: number;
  enabled: boolean;
};
export type ProxyDraft = {
  kind: ProxyKind;
  server: string;
  port: string;
  username: string;
  password: string;
  secret: string;
};
export type ProxyConfig =
  | {
      kind: "socks5";
      server: string;
      port: number;
      username: string;
      password: string;
    }
  | { kind: "mtproto"; server: string; port: number; secret: string };
export const emptyDraft = (): ProxyDraft => ({
  kind: "socks5",
  server: "",
  port: "",
  username: "",
  password: "",
  secret: "",
});
const controls = /[\u0000-\u001f\u007f]/u;
const safeText = (s: string, max: number) =>
  !controls.test(s) && new TextEncoder().encode(s).length <= max;
function host(raw: string) {
  const s = raw.trim();
  if (!s || s.length > 253 || /[^a-zA-Z0-9.:[\]-]/.test(s))
    throw new Error("invalid_host");
  if (s.includes(":")) {
    const address = s.startsWith("[") && s.endsWith("]") ? s.slice(1, -1) : s;
    try {
      const parsed = new URL("http://[" + address + "]/");
      return parsed.hostname.slice(1, -1);
    } catch {
      throw new Error("invalid_host");
    }
  }
  if (
    !s
      .split(".")
      .every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))
  )
    throw new Error("invalid_host");
  if (/^[\d.]+$/.test(s) && !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(s))
    throw new Error("invalid_host");
  if (
    /^[\d.]+$/.test(s) &&
    s
      .split(".")
      .some(
        (part) => Number(part) > 255 || (part.length > 1 && part[0] === "0"),
      )
  )
    throw new Error("invalid_host");
  return s.toLowerCase();
}
export function proxyConfig(draft: ProxyDraft): ProxyConfig {
  const server = host(draft.server),
    raw = draft.port.trim(),
    port = Number(raw);
  if (!/^\d{1,5}$/.test(raw) || port < 1 || port > 65535)
    throw new Error("invalid_port");
  if (draft.kind === "socks5") {
    if (
      !safeText(draft.username, 255) ||
      !safeText(draft.password, 255) ||
      (!draft.username && draft.password)
    )
      throw new Error("invalid_auth");
    return {
      kind: draft.kind,
      server,
      port,
      username: draft.username,
      password: draft.password,
    };
  }
  const secret = draft.secret.trim();
  // TDLib validates the decoded MTProto secret; hosts may distribute it as
  // hex, base64 or base64url. Never normalize case or silently trim its data.
  if (secret.length > 544 || !/^[a-zA-Z0-9_+\/-]{22,544}={0,2}$/.test(secret))
    throw new Error("invalid_secret");
  return { kind: draft.kind, server, port, secret };
}
// Parse pasted values as data only. Never navigate, fetch, apply automatically,
// enumerate the clipboard, or echo a rejected link (it may contain secrets).
export function parseProxyLink(input: string): ProxyDraft {
  const raw = input.trim();
  if (
    raw.length > 4096 ||
    /[\s\\]/.test(raw) ||
    controls.test(raw) ||
    /%(?![\da-f]{2})/i.test(raw)
  )
    throw new Error("invalid_link");
  // Check the literal prefix as well as the parsed URL. URL normalisation can
  // erase a path like '/foo/../proxy' or an explicit default port.
  if (!/^(?:tg:\/\/(proxy|socks)|https:\/\/t\.me\/(proxy|socks))\?/i.test(raw))
    throw new Error("invalid_link");
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("invalid_link");
  }
  if (u.username || u.password || u.port || u.hash || raw.includes("#"))
    throw new Error("invalid_link");
  const path =
    u.protocol === "tg:" && !u.pathname
      ? u.hostname
      : u.protocol === "https:" && u.hostname === "t.me"
        ? u.pathname.slice(1)
        : "";
  if (path !== "proxy" && path !== "socks") throw new Error("invalid_link");
  const allowed =
    path === "proxy"
      ? ["server", "port", "secret"]
      : ["server", "port", "user", "pass"];
  const values = new Map<string, string>();
  u.searchParams.forEach((value, key) => {
    if (!allowed.includes(key) || values.has(key) || controls.test(value))
      throw new Error("invalid_link");
    values.set(key, value);
  });
  const d: ProxyDraft = {
    kind: path === "proxy" ? "mtproto" : "socks5",
    server: values.get("server") || "",
    port: values.get("port") || "",
    username: values.get("user") || "",
    password: values.get("pass") || "",
    secret: values.get("secret") || "",
  };
  const config = proxyConfig(d);
  return { ...d, server: config.server, port: String(config.port) };
}
