import { describe, it, expect, vi, afterEach } from "vitest";
import { maskPreview, profileActive } from "../src/privacy/profile";
import { versionDiff } from "../src/privacy/diff";
import { get, set, read, defaults } from "../src/store/useAppStore";
import { invoke } from "@tauri-apps/api/core";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
const minutes = (h: number, m: number) => Date.UTC(2026, 0, 1, h, m);
describe("account-local privacy", () => {
  it("evaluates both ends of overnight schedule in UTC and preserves per-chat exceptions", () => {
    const s = {
      ghost: false,
      ghostSchedule: true,
      ghostStart: "22:00",
      ghostEnd: "06:15",
      ghostExcept: "-22, 42",
    };
    expect(profileActive(s, minutes(22, 0))).toBe(true);
    expect(profileActive(s, minutes(6, 14))).toBe(true);
    expect(profileActive(s, minutes(6, 15))).toBe(false);
    expect(maskPreview(s, -22, minutes(1, 0))).toBe(false);
    expect(maskPreview(s, 41, minutes(1, 0))).toBe(true);
    expect(profileActive({ ...s, ghostEnd: "22:00" }, minutes(22, 0))).toBe(
      false,
    );
    expect(
      maskPreview({ ghost: true, ghostLevel: "CUSTOM", ghostMask: false }, 41),
    ).toBe(false);
  });
  it("does not issue read from stale account/chat, hidden window, overlay or PIN", () => {
    const m = { chat_id: 12, id: 83 };
    set({
      current: 12,
      security: { generation: "fixture", slot: 1, locked: false },
      switching: null,
      settings: defaults,
      modal: "",
      viewer: 0,
      mediaId: 0,
    });
    for (const [visibility, focus] of [
      ["hidden", true],
      ["visible", false],
    ] as const) {
      vi.stubGlobal("document", {
        visibilityState: visibility,
        hasFocus: () => focus,
      });
      expect(read(m)).toBe(false);
    }
    vi.stubGlobal("document", {
      visibilityState: "visible",
      hasFocus: () => true,
    });
    expect(read({ ...m, chat_id: 13 })).toBe(false);
    set({ modal: "settings" });
    expect(read(m)).toBe(false);
    set({ modal: "", security: { ...get().security, locked: true } });
    expect(read(m)).toBe(false);
    set({ security: { ...get().security, locked: false }, switching: 2 });
    expect(read(m)).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
    set({ switching: null });
    expect(read(m)).toBe(true);
    expect(invoke).toHaveBeenCalledOnce();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });
  it("reconstructs before and after versions without breaking emoji surrogate pairs", () => {
    const before = "Новый 🪐, план",
      after = "Новый 🌍, план";
    const d = versionDiff(before, after);
    expect(d.prefix + d.removed + d.suffix).toBe(before);
    expect(d.prefix + d.added + d.suffix).toBe(after);
    expect(d.removed).toBe("🪐");
  });
});
