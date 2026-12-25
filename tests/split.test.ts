import { expect, it } from "vitest";
import {
  applySplit,
  initialSplit,
  SPLIT_LIMIT,
} from "../src/workspace/splitModel";
const m = (id: number, chat_id = 9) => ({
  id,
  chat_id,
  sender_id: { user_id: 23 },
  content: { "@type": "messageText", text: { text: "x" + id } },
});
const result = (messages: object[], token = "t") => ({
  "@type": "messages",
  "@extra": { action: "split", actionToken: token, chat_id: 9 },
  messages,
});
it("split history accepts only the current token/chat and caps visible retained data", () => {
  const s = initialSplit(9, "t");
  expect(applySplit(s, result([m(1)], "old"))).toBe(s);
  const loaded = applySplit(
    s,
    result([
      m(1, 19),
      ...Array.from({ length: 200 }, (_, i) => m(i + 2)),
      { ...m(210), is_content_secret: true },
    ]),
  );
  expect(loaded.rows).toHaveLength(SPLIT_LIMIT);
  expect(loaded.rows.at(-1)?.id).toBe(201);
  expect(loaded.rows.every((x) => x.chat_id === 9)).toBe(true);
  expect(loaded.more).toBe(false);
});
it("late history cannot resurrect a deleted message or roll back a live edit", () => {
  let s = initialSplit(9, "t");
  s = applySplit(s, { "@type": "updateNewMessage", message: m(6) });
  s = applySplit(s, {
    "@type": "updateDeleteMessages",
    chat_id: 9,
    is_permanent: true,
    message_ids: [3],
  });
  s = applySplit(s, {
    "@type": "updateMessageContent",
    chat_id: 9,
    message_id: 6,
    new_content: { "@type": "messageText", text: { text: "new" } },
  });
  s = applySplit(s, {
    "@type": "updateMessageContent",
    chat_id: 9,
    message_id: 4,
    new_content: {
      "@type": "messageText",
      text: { text: "unknown then edited" },
    },
  });
  s = applySplit(s, result([m(3), m(4), m(5), m(6)]));
  expect(s.rows.map((m) => m.id)).toEqual([5, 6]);
  expect(s.rows[1].content.text.text).toBe("new");
});
