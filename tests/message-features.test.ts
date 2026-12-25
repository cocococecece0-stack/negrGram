import { expect, it, vi } from "vitest";
import {
  quoteAt,
  remapMarks,
  textRuns,
  toggleMark,
  validMarks,
} from "../src/features/messages/text";
import {
  cancelActions,
  requestAction,
  resolveAction,
} from "../src/features/messages/actionBus";
const bold = { "@type": "textEntityTypeBold" };
it("segments nested entities by UTF-16 positions and drops spans splitting a surrogate pair", () => {
  const text = "я🦊вечер",
    entities = [
      { offset: 1, length: 2, type: bold },
      { offset: 0, length: 3, type: { "@type": "textEntityTypeSpoiler" } },
      { offset: 2, length: 1, type: bold },
    ];
  expect(validMarks(text, entities)).toHaveLength(2);
  expect(
    textRuns({ text, entities }).map((r) => [r.text, r.marks.length]),
  ).toEqual([
    ["я", 1],
    ["🦊", 2],
    ["вечер", 0],
  ]);
  expect(quoteAt({ text, entities }, 1, 3)).toMatchObject({
    position: 1,
    text: {
      text: "🦊",
      entities: [
        { offset: 0, length: 2 },
        { offset: 0, length: 2 },
      ],
    },
  });
  expect(quoteAt({ text }, 2, 4)).toBeUndefined();
  expect(quoteAt({ text: "a".repeat(1100) }, 0, 1025)).toBeUndefined();
});
it("toggle + edit selections retain only representable spans and shift them correctly", () => {
  const text = "abc DEF ghi";
  const marked = toggleMark(text, [], 4, 7, "textEntityTypeBold");
  expect(toggleMark(text, marked, 4, 7, "textEntityTypeBold")).toEqual([]);
  expect(remapMarks(text, "🦊" + text, marked)).toEqual([
    { offset: 6, length: 3, type: bold },
  ]);
  expect(remapMarks(text, "abc D-EF ghi", marked)[0].length).toBe(4);
  expect(remapMarks(text, "abc  ghi", marked)).toEqual([]);
  const crossing = toggleMark(text, marked, 5, 9, "textEntityTypeItalic");
  expect(crossing).toHaveLength(1);
});
it("correlates TDLib replies, rejects real errors and prevents old-session callbacks", async () => {
  const send = vi.fn();
  const pending = requestAction(send, "forwardMessages", { chat_id: 1 });
  const extra = send.mock.calls[0][1]["@extra"];
  expect(resolveAction({ "@type": "ok", "@extra": { auth: "other" } })).toBe(
    false,
  );
  resolveAction({
    "@type": "error",
    message: "CHAT_WRITE_FORBIDDEN",
    "@extra": extra,
  });
  await expect(pending).rejects.toThrow("CHAT_WRITE_FORBIDDEN");
  const stale = requestAction(send, "getMessageAvailableReactions", {});
  const retired = send.mock.calls[1][1]["@extra"];
  cancelActions();
  await expect(stale).rejects.toThrow("Сеанс");
  expect(
    resolveAction({ "@type": "availableReactions", "@extra": retired }),
  ).toBe(true);
});
import { presentEvent } from "../src/features/messages/presentationPolicy";
it("redacts unsupported ephemeral data before reaching messages, chat previews, export pages or search", () => {
  const m = {
    "@type": "message",
    id: 12,
    chat_id: 1,
    content: { "@type": "messageText", text: { text: "underlying" } },
    ephemeral_content: {
      content: {
        "@type": "messagePhoto",
        photo: { secretPath: "photo reference" },
      },
    },
  };
  for (const e of [
    m,
    { "@type": "chat", last_message: m },
    { "@type": "updateNewMessage", message: m },
    { "@type": "messages", messages: [m] },
    { "@type": "foundMessages", messages: [m] },
  ]) {
    expect(JSON.stringify(presentEvent(e))).not.toMatch(
      /underlying|photo reference/,
    );
    expect(JSON.stringify(presentEvent(e))).toContain("unsafe_ephemeral");
  }
  expect(
    presentEvent({
      "@type": "updateMessageEphemeralContent",
      message_id: 12,
      chat_id: 1,
      ephemeral_content: m.ephemeral_content,
    }),
  ).toEqual({
    "@type": "updateMessageEphemeralContent",
    chat_id: 1,
    message_id: 12,
    unavailable: true,
  });
});
import { pollView } from "../src/features/messages/poll";
it("permutes the display order, not the TDLib vote index; respects authoritative result and revote flags", () => {
  const p = {
    options: [{ text: "A", is_chosen: true }, { text: "B" }],
    option_order: [1, 0],
    allows_multiple_answers: true,
    allows_revoting: false,
    can_see_results: false,
  };
  expect(pollView(p)).toMatchObject({
    order: [1, 0],
    chosen: [0],
    multiple: true,
    canVote: false,
    canSeeResults: false,
  });
  expect(
    pollView({ ...p, allows_revoting: true, can_see_results: true }),
  ).toMatchObject({ canVote: true, canSeeResults: true });
  expect(
    pollView({
      ...p,
      option_order: [1, 1],
      allows_revoting: true,
      vote_restriction_reason: { "@type": "restricted" },
    }),
  ).toMatchObject({ order: [0, 1], canVote: false });
});
import { messageLabels, localMessage } from "../src/features/messages/strings";
import { conversationPreview } from "../src/features/messages/preview";
it("localizes conversation labels live in RU/UK/EN but never translates a sender's text", () => {
  for (const [key, translations] of Object.entries(messageLabels)) {
    expect(translations).toHaveLength(2);
    expect(translations.every((v) => v.trim())).toBe(true);
    expect(localMessage("ru", key as keyof typeof messageLabels)).toBe(key);
  }
  expect(localMessage("uk", "Цитировать фрагмент")).toBe("Цитувати фрагмент");
  expect(localMessage("en", "Выделите фрагмент (до 1024 знаков)")).toContain(
    "1,024",
  );
  const english = (k: keyof typeof messageLabels) => localMessage("en", k);
  expect(conversationPreview({ "@type": "messageVoiceNote" }, english)).toBe(
    "Voice message",
  );
  expect(
    conversationPreview(
      { "@type": "messageText", text: { text: "Голосовое сообщение" } },
      english,
    ),
  ).toBe("Голосовое сообщение");
});
