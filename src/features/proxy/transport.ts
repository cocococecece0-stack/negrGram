import type { ProxyConfig, ProxyEntry } from "./model";
export type Request =
  | ({ op: "add" } & ProxyConfig)
  | { op: "list" | "disable" | "cancel" }
  | { op: "enable" | "ping" | "remove"; id: number };
export type Response = {
  proxies?: ProxyEntry[];
  latencyMs?: number;
  queued?: boolean;
};
type Send = (
  type: string,
  data: Record<string, unknown>,
  onError: (error: unknown) => void,
) => unknown;
type Pending = {
  op: Request["op"];
  finish: (payload?: Response, error?: string) => void;
};
const pending = new Map<string, Pending>();
const knownCodes = new Set([
  "initialization_required",
  "already_applying",
  "route_pending",
  "no_longer_current",
  "not_found",
  "ping_failed",
  "invalid_proxy",
  "unexpected_response",
  "unavailable",
]);
export function proxyRequest(send: Send, request: Request): Promise<Response> {
  return new Promise((resolve, reject) => {
    const token = crypto.randomUUID();
    if (pending.size >= 16) {
      reject(Error("unavailable"));
      return;
    }
    const finish: Pending["finish"] = (payload, error) => {
      if (!pending.delete(token)) return;
      clearTimeout(timer);
      if (error) reject(Error(error));
      else resolve(payload || {});
    };
    const timer = setTimeout(() => finish(undefined, "timeout"), 35000);
    pending.set(token, { op: request.op, finish });
    try {
      send("proxy", { ...request, token }, () =>
        finish(undefined, "invalid_proxy"),
      );
    } catch {
      finish(undefined, "unavailable");
    }
  });
}
// Only resolved inside the store's session-gated native event listener.
// Project native data into a non-secret shape: never retain raw TDLib objects.
export function consumeProxyResult(v: Record<string, unknown>) {
  if (v["@type"] !== "proxyResult") return false;
  const p = typeof v.token === "string" ? pending.get(v.token) : undefined;
  if (!p || v.op !== p.op) return true;
  if (v.ok !== true)
    p.finish(
      undefined,
      typeof v.error === "string" && knownCodes.has(v.error)
        ? v.error
        : "unavailable",
    );
  else if (p.op === "list") {
    if (!Array.isArray(v.proxies)) p.finish(undefined, "unexpected_response");
    else {
      const result: ProxyEntry[] = [];
      for (const e of v.proxies) {
        if (
          !e ||
          !Number.isInteger(e.id) ||
          e.id <= 0 ||
          !["mtproto", "socks5", "http"].includes(e.kind) ||
          typeof e.server !== "string" ||
          !Number.isInteger(e.port) ||
          e.port < 1 ||
          e.port > 65535 ||
          typeof e.enabled !== "boolean"
        ) {
          p.finish(undefined, "unexpected_response");
          return true;
        }
        result.push({
          id: e.id,
          kind: e.kind,
          server: e.server,
          port: e.port,
          enabled: e.enabled,
        });
      }
      p.finish({ proxies: result });
    }
  } else if (p.op === "ping") {
    if (
      typeof v.latencyMs === "number" &&
      Number.isFinite(v.latencyMs) &&
      v.latencyMs >= 0
    )
      p.finish({ latencyMs: Math.round(v.latencyMs) });
    else p.finish(undefined, "unexpected_response");
  } else p.finish(p.op === "add" && v.queued === true ? { queued: true } : {});
  return true;
}
export function cancelProxyRequests() {
  for (const p of [...pending.values()])
    p.finish(undefined, "no_longer_current");
}
