import { afterEach, describe, expect, it, vi } from "vitest";
import {
  emptyDraft,
  parseProxyLink,
  proxyConfig,
} from "../src/features/proxy/model";
import {
  cancelProxyRequests,
  consumeProxyResult,
  proxyRequest,
} from "../src/features/proxy/transport";

describe("proxy form and explicit (non-navigating) link import", () => {
  it("normalizes IPv6 and reads escaped SOCKS credentials without persisting them", () => {
    const d = parseProxyLink(
      "tg://socks?server=%5B2001%3Adb8%3A%3A1%5D&port=1080&user=jan&pass=a%2Bb%26c",
    );
    expect(proxyConfig(d)).toEqual({
      kind: "socks5",
      server: "2001:db8::1",
      port: 1080,
      username: "jan",
      password: "a+b&c",
    });
  });
  it("accepts both official MTProto link forms and does not leak stale SOCKS credentials", () => {
    for (const prefix of ["https://t.me/proxy?", "tg://proxy?"]) {
      const secret = "dd" + "ab".repeat(16);
      const d = parseProxyLink(
        prefix + "server=Example.ORG&port=443&secret=" + secret,
      );
      expect(proxyConfig({ ...d, username: "old", password: "old" })).toEqual({
        kind: "mtproto",
        server: "example.org",
        port: 443,
        secret,
      });
    }
  });
  it.each([
    "https://t.me.evil.test/proxy?server=x&port=9&secret=key",
    "https://t.me@evil.test/socks?server=x&port=9",
    "http://t.me/socks?server=x&port=9",
    "javascript:alert(1)",
    "https://t.me/p/../socks?server=x&port=9",
    "tg://socks?server=x&server=evil.test&port=100",
    "tg://socks?server=x&port=100#data",
    "tg://socks?server=x&port=100&pass=%00test",
    "tg://socks?server=x&port=100&user=%xy",
    "tg://socks?server=x&port=100&forward=elsewhere",
    "tg://proxy?server=x&port=443&secret=short",
  ])("rejects malformed/look-alike link %s", (s) =>
    expect(() => parseProxyLink(s)).toThrow(),
  );
  it.each([
    "https://x",
    "abc/a",
    "x@evil",
    "x:99",
    "127.1",
    "256.0.1.2",
    "[invalid:ip]",
    "-host",
    "a..b",
    "a\nx",
  ])("rejects non-host %s", (server) =>
    expect(() => proxyConfig({ ...emptyDraft(), server, port: "443" })).toThrow(
      "invalid_host",
    ),
  );
  it.each(["0", "-1", "65536", "1.5", "0x50", "1e2", "", "443\n9"])(
    "rejects non-port %s",
    (port) =>
      expect(() =>
        proxyConfig({ ...emptyDraft(), server: "x.test", port }),
      ).toThrow("invalid_port"),
  );
  it("rejects overlong SOCKS5 credentials by bytes", () => {
    expect(() =>
      proxyConfig({
        ...emptyDraft(),
        server: "x",
        port: "9",
        username: "界".repeat(86),
      }),
    ).toThrow("invalid_auth");
  });
});

describe("native proxy request/result correlation", () => {
  afterEach(() => {
    cancelProxyRequests();
    vi.useRealTimers();
  });
  const start = () => {
    const send = vi.fn();
    const p = proxyRequest(send, { op: "list" });
    return { p, send, token: send.mock.calls[0][1].token as string };
  };
  const response = (token: string, fields: Record<string, unknown>) =>
    consumeProxyResult({
      "@type": "proxyResult",
      token,
      op: "list",
      ...fields,
    });
  it("waits for matching token and operation; accepts only public metadata", async () => {
    const { p, send, token } = start();
    expect(send.mock.calls[0][0]).toBe("proxy");
    expect(response("not-" + token, { ok: false })).toBe(true);
    expect(response(token, { op: "ping", ok: false })).toBe(true);
    const info = {
      id: 3,
      kind: "mtproto",
      server: "x",
      port: 443,
      enabled: true,
    };
    response(token, {
      ok: true,
      proxies: [
        { ...info, secret: "secret", password: "pw", username: "name" },
      ],
    });
    await expect(p).resolves.toEqual({ proxies: [info] });
  });
  it("drops pending replies on account switch or PIN lock", async () => {
    const { p, token } = start();
    cancelProxyRequests();
    await expect(p).rejects.toThrow("no_longer_current");
    expect(response(token, { ok: true, proxies: [] })).toBe(true);
  });
  it("rejects malformed success without claiming direct connection", async () => {
    const { p, token } = start();
    response(token, { ok: true, proxies: [{ id: 3 }] });
    await expect(p).rejects.toThrow("unexpected_response");
  });
  it("converts arbitrary native errors to safe localized keys", async () => {
    const { p, token } = start();
    response(token, { ok: false, error: "sensitive connection URL" });
    await expect(p).rejects.toThrow(/^unavailable$/);
    const result = proxyRequest(
      (_type, _data, fail) => fail("sensitive validation detail"),
      { op: "disable" },
    );
    await expect(result).rejects.toThrow(/^invalid_proxy$/);
  });
  it("times out pending calls without replaying a mutation", async () => {
    vi.useFakeTimers();
    const send = vi.fn();
    const p = proxyRequest(send, { op: "enable", id: 1 });
    const check = expect(p).rejects.toThrow("timeout");
    await vi.advanceTimersByTimeAsync(35_000);
    await check;
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("does not equate enable with test: latency comes only from a matching real ping reply", async () => {
    const send = vi.fn();
    const p = proxyRequest(send, { op: "ping", id: 1 });
    const token = send.mock.calls[0][1].token;
    response(token, { op: "ping", ok: true, latencyMs: 12.3 });
    await expect(p).resolves.toEqual({ latencyMs: 12 });
  });
});
