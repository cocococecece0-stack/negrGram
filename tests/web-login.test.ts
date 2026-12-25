import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginController } from "../src/webtest/controller";
import {
  consumeFragment,
  localTransport,
  Rejected,
  type AuthSnapshot,
} from "../src/webtest/transport";

const phone: AuthSnapshot = {
  ready: false,
  pending: false,
  failed: false,
  authState: "WaitPhoneNumber",
};
const next = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
const bridge = () => ({
  start: vi.fn().mockResolvedValue(undefined),
  snapshot: vi.fn().mockResolvedValue(phone),
  submit: vi.fn().mockResolvedValue(undefined),
  close: vi.fn(),
});

describe("local login controller", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stops at native Ready without querying any account data", async () => {
    const b = bridge(),
      c = new LoginController(b);
    b.snapshot.mockResolvedValueOnce({
      ...phone,
      ready: true,
      authState: "Ready",
    });
    await c.start();
    await c.start();
    await vi.advanceTimersByTimeAsync(60_000);
    await c.submit("WaitPhoneNumber", "setAuthenticationPhoneNumber", {});
    expect(c.read().phase).toBe("ready");
    expect(b.start).toHaveBeenCalledTimes(1);
    expect(b.close).toHaveBeenCalledTimes(1);
    expect(b.snapshot).toHaveBeenCalledTimes(1);
    expect(b.submit).not.toHaveBeenCalled();
  });

  it("deduplicates double submit; a slow old poll cannot re-enable input", async () => {
    const b = bridge(),
      c = new LoginController(b, 100);
    await c.start();
    const older = next<AuthSnapshot>(),
      request = next<void>();
    b.snapshot.mockReturnValueOnce(older.promise);
    vi.advanceTimersByTime(100); // passive poll, still outstanding
    b.submit.mockReturnValueOnce(request.promise);
    const first = c.submit(phone.authState, "setAuthenticationPhoneNumber", {});
    await c.submit(phone.authState, "setAuthenticationPhoneNumber", {});
    older.resolve(phone);
    await Promise.resolve();
    expect(c.read().pending).toBe(true);
    expect(b.submit).toHaveBeenCalledTimes(1);
    b.snapshot.mockResolvedValueOnce({ ...phone, pending: true });
    request.resolve();
    await first;
    expect(c.read().pending).toBe(true); // Accepted is not an auth transition
    b.snapshot.mockResolvedValueOnce({ ...phone, authState: "WaitCode" });
    await vi.advanceTimersByTimeAsync(100);
    expect(c.read()).toMatchObject({ auth: "WaitCode", pending: false });
    await c.submit(phone.authState, "setAuthenticationPhoneNumber", {});
    expect(b.submit).toHaveBeenCalledTimes(1); // stale step
    c.stop();
  });

  it("keeps a server-pending attempt disabled even in a newly opened tab", async () => {
    const b = bridge(),
      c = new LoginController(b);
    b.snapshot.mockResolvedValue({ ...phone, pending: true });
    await c.start();
    await c.submit(phone.authState, "setAuthenticationPhoneNumber", {});
    expect(b.submit).not.toHaveBeenCalled();
    c.stop();
  });

  it("does not silently retry a request with an ambiguous result", async () => {
    const b = bridge(),
      c = new LoginController(b);
    b.submit.mockRejectedValue(new TypeError("network"));
    await c.start();
    await c.submit(phone.authState, "setAuthenticationPhoneNumber", {});
    await vi.advanceTimersByTimeAsync(60_000);
    expect(c.read().phase).toBe("unavailable");
    expect(b.submit).toHaveBeenCalledTimes(1);
    expect(b.close).toHaveBeenCalledTimes(1);
  });

  it("displays rejection without retaining sensitive input or displaying remote error bodies", async () => {
    const b = bridge(),
      c = new LoginController(b);
    b.submit.mockRejectedValue(new Rejected("sensitive detail"));
    await c.start();
    await c.submit(phone.authState, "setAuthenticationPhoneNumber", {});
    expect(c.read()).toEqual({
      phase: "form",
      auth: phone.authState,
      pending: false,
      error: true,
    });
    c.stop();
  });
});

describe("local browser transport", () => {
  const token = "x".repeat(44),
    url = new URL("http://127.0.0.1:12345/");
  afterEach(() => vi.unstubAllGlobals());

  it("removes the key from history without persisting it", () => {
    const history = { replaceState: vi.fn() } as unknown as History;
    const loc = {
      hash: "#token=" + token,
      pathname: "/",
      search: "?ignored=1",
    } as Location;
    expect(consumeFragment(loc, history)).toBe(token);
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/");
    expect(consumeFragment({ ...loc, hash: "#token=a&token=b" }, history)).toBe(
      "",
    );
  });

  it("refuses non-loopback hosts and missing tokens before contacting them", () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    for (const bad of [
      "https://example.com/",
      "http://127.0.0.1.example.com/",
      "http://localhost@public.example/",
    ])
      expect(() => localTransport(new URL(bad), token)).toThrow();
    expect(() => localTransport(url, "")).toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it("sends bearer solely in request headers and refuses redirects and read-capable status", async () => {
    const f = vi.fn().mockImplementation(async (u: URL, init: RequestInit) => {
      expect(u.href).not.toContain(token);
      expect(init).toMatchObject({
        redirect: "error",
        credentials: "omit",
        mode: "same-origin",
        referrerPolicy: "no-referrer",
        headers: { Authorization: "Bearer " + token },
      });
      const response = !init.body
        ? {
            ok: true,
            readsEnabled: true,
            ready: true,
            authState: "Ready",
            pending: false,
          }
        : {
            ok: true,
            value:
              JSON.parse(String(init.body)).command === "security"
                ? { slot: 1, generation: "test", locked: false }
                : {},
          };
      return Response.json(response);
    });
    vi.stubGlobal("fetch", f);
    const b = localTransport(url, token);
    await b.start();
    await expect(b.snapshot()).rejects.toThrow("invalid-state");
    b.close();
    await expect(b.snapshot()).rejects.toThrow("closed");
    expect(f).toHaveBeenCalledTimes(3);
  });
});
