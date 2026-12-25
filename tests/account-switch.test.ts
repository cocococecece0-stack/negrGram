import { it, beforeEach, expect, vi } from "vitest";

const { invoke, handlers } = vi.hoisted(() => ({
  invoke: vi.fn(),
  handlers: new Map<string, (e: { payload: unknown }) => void>(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (e: { payload: unknown }) => void) =>
    handlers.set(name, handler),
}));
const one = { slot: 1, generation: "first-boot" };
const state = (name: string) => ({
  "@type": "updateAuthorizationState",
  authorization_state: { "@type": "authorizationState" + name },
});
const push = (name: string, session: typeof one, payload: unknown) =>
  handlers.get(name)!({ payload: { session, payload } });
function pending() {
  let resolve!: (value?: unknown) => void, reject!: (reason: string) => void;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
beforeEach(() => {
  vi.resetModules();
  invoke.mockReset();
  handlers.clear();
  vi.stubGlobal("window", { addEventListener: () => {} });
  invoke.mockImplementation(async (cmd: string) =>
    cmd === "security" ? { ...one, locked: false } : {},
  );
});

it("retires a session before a second click, delayed event or IPC rejection can commit", async () => {
  const store = await import("../src/store/useAppStore");
  await store.boot();
  push("td", one, state("WaitCode"));
  const oldRequest = pending(),
    switching = pending();
  invoke.mockImplementation((_cmd, args) =>
    args.q["@type"] === "switch" ? switching.promise : oldRequest.promise,
  );
  const old = store.td("checkAuthenticationCode", { code: "test" });
  const first = store.switchAccount(2);
  await store.switchAccount(3); // the IPC call for 2 hasn't returned
  await store.td("checkAuthenticationPassword", { password: "test" });
  expect(invoke.mock.calls.filter(([cmd]) => cmd === "request")).toEqual([
    [
      "request",
      { session: one, q: { "@type": "checkAuthenticationCode", code: "test" } },
    ],
    ["request", { session: one, q: { "@type": "switch", slot: 2 } }],
  ]);
  push("td", one, state("Ready"));
  oldRequest.reject("retired request");
  await old;
  expect(store.get()).toMatchObject({
    switching: 2,
    auth: "WaitCode",
    error: "",
  });
  switching.resolve();
  await first;
  push("failure", one, "retired failure");
  expect(store.get()).toMatchObject({
    switching: 2,
    auth: "",
    authPending: null,
    error: "",
  });
});

it("rolls back a rejected switch and replays only the active account's events", async () => {
  const store = await import("../src/store/useAppStore");
  await store.boot();
  push("td", one, state("WaitPhoneNumber"));
  const switching = pending();
  invoke.mockReturnValue(switching.promise);
  const first = store.switchAccount(2);
  push("td", one, state("WaitCode"));
  push("td", { ...one, slot: 2 }, state("Ready"));
  push("td", { ...one, generation: "prior-1-boot" }, state("Ready"));
  switching.reject("cannot select slot");
  await first;
  expect(store.get()).toMatchObject({
    switching: null,
    auth: "WaitCode",
    error: "cannot select slot",
  });
  push("failure", { ...one, generation: "prior-1-boot" }, "stale error");
  expect(store.get().error).toBe("cannot select slot");
});

it("secondary history cannot enter another slot, stale generation, current-chat timeline or a locked pane", async () => {
  const store = await import("../src/store/useAppStore");
  const { initialSplit } = await import("../src/workspace/splitModel");
  await store.boot();
  store.set({ current: 8, split: initialSplit(12, "secondary") });
  const message = {
    id: 19,
    chat_id: 12,
    content: { "@type": "messageText", text: { text: "secondary only" } },
  };
  const payload = {
    "@type": "messages",
    "@extra": { chat_id: 12, action: "split", actionToken: "secondary" },
    messages: [message],
  };
  push("td", { ...one, slot: 2 }, payload);
  push("td", { ...one, generation: "old" }, payload);
  expect(store.get().split?.rows).toEqual([]);
  expect(store.get().messages).toEqual([]);
  push("td", one, payload);
  expect(store.get().split?.rows[0]?.id).toBe(19);
  expect(store.get().messages).toEqual([]);
  store.set({ security: { ...store.get().security, locked: true } });
  expect(store.get().split).toBeNull();
  push("td", one, payload);
  expect(store.get().split).toBeNull();
  expect(store.get().messages).toEqual([]);
});
