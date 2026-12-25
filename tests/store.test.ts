import { it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import {
  td,
  defaults,
  set,
  get,
  transcript,
  restore,
  draft,
  positions,
  select,
  protect,
} from "../src/store/useAppStore";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => ({})) }));
beforeEach(() => {
  vi.clearAllMocks();
  set({
    settings: defaults,
    drafts: {},
    current: 0,
    security: { slot: 1, generation: "test", locked: false },
    switching: null,
  });
});
it.each(["openMessageContent", "openStory", "closeStory", "sendChatAction"])(
  "local privacy leaves Telegram %s intact",
  async (type) => {
    set({ settings: { ...defaults, ghost: true } });
    await td(type);
    expect(invoke).toHaveBeenCalledOnce();
    vi.clearAllMocks();
    set({ settings: defaults });
    await td(type);
    expect(invoke).toHaveBeenCalledOnce();
  },
);
it("separates drafts after failed send", () => {
  draft(1, "a");
  draft(2, "b");
  restore(1, "c");
  expect(get().drafts).toEqual({ 1: "c\na", 2: "b" });
});
it("restores only the selected chat anchor", () => {
  positions.set(1, 21);
  select(1);
  expect(get().target).toBe(21);
  select(2);
  expect(get().target).toBeUndefined();
});
it("only exports transcript fields", () => {
  const row = transcript(
    {
      id: 1,
      date: 1,
      chat_id: 3,
      sender_id: { user_id: 2 },
      content: { caption: { text: "hello" }, local: { path: "secret" } },
    },
    { 2: "Alice" },
  );
  expect(row.sender).toBe("Alice");
  expect(row.text).toBe("hello");
  expect(JSON.stringify(row)).not.toContain("secret");
});
it("does not start TDLib behind PIN", async () => {
  vi.mocked(invoke).mockResolvedValueOnce({
    slot: 1,
    generation: "test",
    locked: true,
  });
  await protect("state");
  expect(get().security.locked).toBe(true);
  expect(invoke).toHaveBeenCalledOnce();
});
