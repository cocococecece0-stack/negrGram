import type { AuthAction, AuthValues } from "../components/AuthForm";
import { sessionOf, type Session } from "../store/session";

export interface AuthSnapshot {
  authState: string;
  ready: boolean;
  pending: boolean;
  failed: boolean;
}

export interface LoginTransport {
  start(): Promise<void>;
  snapshot(): Promise<AuthSnapshot>;
  submit(
    action: AuthAction,
    values: AuthValues,
    attempt: string,
  ): Promise<void>;
  close(): void;
}

/** Browser receives only an auth-state snapshot, never a stream of TDLib updates. */
export function localTransport(base: URL, secret: string): LoginTransport {
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname) ||
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password
  )
    throw Error("not-loopback");
  if (!/^[A-Za-z\d_-]{24,256}$/.test(secret)) throw Error("missing-token");

  const controller = new AbortController();
  let session: Session | null = null;
  let bearer = secret;

  async function json(path: "/api/invoke" | "/api/status", body?: object) {
    if (!bearer) throw Error("closed");
    const res = await fetch(new URL(path, base.origin), {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + bearer,
        ...(body && { "Content-Type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      mode: "same-origin",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    });
    if (!res.headers.get("Content-Type")?.includes("application/json"))
      throw Error("invalid-response");
    const data = await res.json();
    if (!res.ok || data?.ok !== true) {
      // Do not ever include the body, token, TDLib input or address in an error.
      if (
        (body as { command?: string } | undefined)?.command === "request" &&
        ![401, 403].includes(res.status) &&
        (res.ok || [400, 409, 422, 429].includes(res.status))
      )
        throw new Rejected();
      throw Error("connection-failed");
    }
    return data;
  }

  return {
    async start() {
      const security = await json("/api/invoke", {
        command: "security",
        args: { op: "state" },
      });
      session = sessionOf(security.value);
      if (!session || session.slot !== 1 || security.value.locked !== false)
        throw Error("invalid-session");
      await json("/api/invoke", { command: "start", args: { session } });
    },
    async snapshot() {
      const s = await json("/api/status");
      if (
        s.readsEnabled !== false ||
        typeof s.ready !== "boolean" ||
        typeof s.pending !== "boolean" ||
        typeof s.authState !== "string" ||
        !/^(?:[A-Za-z][A-Za-z0-9]{0,99})?$/.test(s.authState)
      )
        throw Error("invalid-state");
      return {
        authState: s.authState,
        ready: s.ready,
        pending: s.pending,
        failed: !!s.lastAuthError,
      };
    },
    async submit(action, values, attempt) {
      if (
        !session ||
        ![
          "params",
          "setAuthenticationPhoneNumber",
          "checkAuthenticationCode",
          "checkAuthenticationPassword",
        ].includes(action)
      )
        throw Error("not-an-authorization-action");
      await json("/api/invoke", {
        command: "request",
        args: {
          session,
          q: { ...values, "@type": action, "@extra": { auth: attempt } },
        },
      });
    },
    close() {
      controller.abort();
      bearer = "";
      session = null;
    },
  };
}

export class Rejected extends Error {}

/** Remove the fragment even if malformed. Never persist the key in web storage. */
export function consumeFragment(location: Location, history: History) {
  const fragment = location.hash.slice(1);
  if (location.hash || location.search)
    history.replaceState(null, "", location.pathname);
  const params = new URLSearchParams(fragment);
  return params.getAll("token").length === 1 ? params.get("token")! : "";
}
