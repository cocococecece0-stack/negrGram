import { beforeEach, expect, it, vi } from "vitest";
const { invoke, handlers } = vi.hoisted(() => ({
  invoke: vi.fn(),
  handlers: new Map<string, (event: { payload: unknown }) => void>(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    name: string,
    handler: (event: { payload: unknown }) => void,
  ) => handlers.set(name, handler),
}));
const session = { slot: 1, generation: "edit-test" };
const original = {
  "@type": "message",
  id: 20,
  chat_id: 9,
  is_outgoing: true,
  content: { "@type": "messageText", text: { text: "before" } },
};
const push = (payload: unknown) =>
  handlers.get("td")!({ payload: { session, payload } });
beforeEach(() => {
  vi.resetModules();
  invoke.mockReset();
  handlers.clear();
  vi.stubGlobal("window", { addEventListener: () => {} });
  invoke.mockImplementation(async (cmd: string) =>
    cmd === "security" ? { ...session, locked: false } : {},
  );
});
it("edits only eligible messages, preserves the draft, and retries after correlated TD error", async () => {
  const store = await import("../src/store/useAppStore");
  await store.boot();
  store.set({ current: 9, messages: [original], auth: "Ready" });
  store.draft(9, "draft");
  store.editMessage({ ...original, is_outgoing: false });
  expect(store.get().editing).toBeUndefined();
  store.editMessage(original);
  store.set({ editing: { ...store.get().editing!, text: "after" } });
  await store.submitEdit();
  await store.submitEdit();
  const calls = invoke.mock.calls.filter(
    ([cmd, args]) => cmd === "request" && args.q["@type"] === "editMessageText",
  );
  expect(calls).toHaveLength(1);
  const request = calls[0][1].q;
  expect(request.input_message_content.text.text).toBe("after");
  const token = request["@extra"].edit;
  push({ "@type": "error", message: "rejected", "@extra": { edit: token } });
  expect(store.get().editing).toMatchObject({
    text: "after",
    token: undefined,
  });
  await store.submitEdit();
  const retry = store.get().editing?.token;
  expect(retry).not.toBe(token);
  push({ "@type": "error", message: "stale", "@extra": { edit: token } });
  expect(store.get().editing?.token).toBe(retry);
  push({
    ...original,
    content: { "@type": "messageText", text: { text: "after" } },
    "@extra": { edit: retry },
  });
  expect(store.get().editing).toBeUndefined();
  expect(store.get().messages[0].content.text.text).toBe("after");
  expect(store.get().drafts[9]).toBe("draft");
});
