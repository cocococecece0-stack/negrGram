import { describe, it, expect } from "vitest";
import {
  ids,
  toggleId,
  ranked,
  visibleChat,
  dueEntries,
  type Entry,
} from "../src/workspace/model";
import { lang, tr, strings } from "../src/workspace/locale";
import { inFolder } from "../src/components/chatPresentation";
describe("workspace projections", () => {
  it("isolates an empty focus allow-list, tab toggles are bounded and stable", () => {
    expect(visibleChat(4, true, [])).toBe(false);
    expect(visibleChat(4, false, [])).toBe(true);
    expect(visibleChat(-8, true, [-8])).toBe(true);
    expect(ids([-2, -2, 0, "3", Infinity, null])).toEqual([-2]);
    expect(toggleId([3, -6], -6)).toEqual([3]);
    expect(toggleId([5, 9], -2)).toEqual([-2, 5, 9]);
    expect(ids(Array.from({ length: 120 }, (_, i) => i + 1))).toHaveLength(100);
  });
  it("ranks complete matches and prefixes before substrings; handles Russian ё", () => {
    const rows = ["Совещание с Лёшей", "Лёша в сети", "Лёша"];
    expect(ranked(rows, "  ЛЕША ", (x) => x, 2)).toEqual([
      "Лёша",
      "Лёша в сети",
    ]);
  });
  it("reminders never appear early and re-evaluate after reopening", () => {
    const e = (kind: Entry["kind"], due: number): Entry => ({
      key: String(due),
      kind,
      chat: 4,
      text: "example",
      due,
    });
    expect(
      dueEntries(
        [
          e("reminder", 80),
          e("reminder", 200),
          e("note", 15),
          e("reminder", 23),
        ],
        80,
      ).map((x) => x.due),
    ).toEqual([23, 80]);
  });
  it("personal, bot and archived folders reflect real Telegram metadata", () => {
    const c = {
        id: 15,
        type: { "@type": "chatTypePrivate", user_id: 15 },
        positions: [{ list: { "@type": "chatListArchive" }, order: "4" }],
      },
      users = { 15: { type: { "@type": "userTypeBot" } } };
    expect(inFolder(c, "Архив Telegram", [], users)).toBe(true);
    expect(inFolder(c, "Все", [], users)).toBe(false);
    expect(inFolder({ ...c, positions: [] }, "Боты", [], users)).toBe(true);
    expect(inFolder({ ...c, positions: [] }, "Личные", [], users)).toBe(false);
  });
  it("all locale keys have translations in three languages", () => {
    expect(lang("eo")).toBe("ru");
    for (const a of Object.values(strings)) {
      expect(a.length).toBe(3);
      expect(a.every((x) => x.trim().length > 0)).toBe(true);
    }
    expect(tr("uk", "commands")).toBe("Центр команд");
    expect(tr("en", "commands")).toBe("Command center");
  });
});
import {
  orderChats,
  remoteDraft,
  positionIn,
} from "../src/workspace/chatOrder";
import { reorderIds } from "../src/workspace/model";
it("uses exact int64 TDLib positions, native pins and visible remote draft text", () => {
  const c = (id: number, order: string, is_pinned = false) => ({
    id,
    positions: [{ list: { "@type": "chatListMain" }, order, is_pinned }],
  });
  const a = c(2, "9223372036854775806"),
    b = c(3, "9223372036854775807"),
    p = c(8, "50", true);
  expect(
    [a, p, b].sort((x, y) => orderChats(x, y, "Все", [])).map((x) => x.id),
  ).toEqual([8, 3, 2]);
  expect(orderChats(a, p, "Все", [2])).toBeLessThan(0);
  expect(positionIn(a, "6")).toBeUndefined();
  expect(
    remoteDraft({
      draft_message: {
        input_message_text: {
          "@type": "inputMessageText",
          text: { text: "from TDLib" },
        },
      },
    }),
  ).toBe("from TDLib");
  expect(reorderIds([4, 7, 12], 12, 4)).toEqual([12, 4, 7]);
  expect(reorderIds([4, 7, 12], 9, 4)).toEqual([4, 7, 12]);
});
import {
  mediaInfo,
  fileState,
  trackFile,
  formatBytes,
} from "../src/workspace/mediaCatalog";
it("projects native file progress, avoids unchanged updates, and respects completed files", () => {
  const f = {
      id: 9,
      size: 2048,
      local: { downloaded_size: 512, is_downloading_active: true },
    },
    m = {
      content: {
        "@type": "messageDocument",
        document: { file_name: "example.pdf", document: f },
      },
    };
  expect(mediaInfo(m)?.label).toBe("example.pdf");
  expect(mediaInfo(m)?.file).toBe(f);
  const p = trackFile(new Map(), f);
  expect(trackFile(p, f)).toBe(p);
  expect(p.get(9)).toEqual({
    size: 2048,
    downloaded: 512,
    active: true,
    done: false,
    can: true,
  });
  expect(
    fileState({ ...f, local: { is_downloading_completed: true } }).done,
  ).toBe(true);
  expect(formatBytes(2048, "en")).toBe("2 KiB");
});
