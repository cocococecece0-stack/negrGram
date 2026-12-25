import { describe, expect, it } from "vitest";
import {
  conversationStatus,
  grouped,
  inFolder,
  unreadChats,
} from "../src/components/chatPresentation";

describe("Telegram-style message groups", () => {
  const date = Math.floor(new Date(2026, 0, 2, 12).getTime() / 1000);
  const message = { id: 1, chat_id: 15, date, sender_id: { user_id: 12 } };
  const next = { ...message, id: 2, date: date + 40 };
  it("groups only nearby messages from the same sender", () => {
    expect(grouped(message, next)).toBe(true);
    expect(grouped(message, { ...next, sender_id: { user_id: 99 } })).toBe(
      false,
    );
    expect(grouped(message, { ...next, is_outgoing: true })).toBe(false);
    expect(grouped(message, { ...next, chat_id: 16 })).toBe(false);
    expect(grouped(message, { ...next, date: date + 301 })).toBe(false);
    expect(grouped(message, { ...next, deleted_at: date })).toBe(false);
  });
  it("separates dates and distinguishes channel senders", () => {
    const beforeMidnight = Math.floor(
      new Date(2026, 0, 2, 23, 59, 50).getTime() / 1000,
    );
    expect(
      grouped(
        { ...message, date: beforeMidnight },
        { ...next, date: beforeMidnight + 20 },
      ),
    ).toBe(false);
    expect(
      grouped(
        { ...message, sender_id: { chat_id: 42 } },
        { ...next, sender_id: { chat_id: 42 } },
      ),
    ).toBe(true);
    expect(
      grouped(
        { ...message, sender_id: { chat_id: 42 } },
        { ...next, sender_id: { user_id: 42 } },
      ),
    ).toBe(false);
  });
});
it("counts unread chats in real folder and built-in categories", () => {
  const chat = {
    id: 15,
    type: { "@type": "chatTypeSupergroup", is_channel: false },
    unread_count: 9,
  };
  const channel = {
    id: 16,
    type: { "@type": "chatTypeSupergroup", is_channel: true },
    unread_count: 2,
  };
  const folders = [{ id: 7, ids: [15] }];
  expect(inFolder(chat, "Группы", folders)).toBe(true);
  expect(inFolder(channel, "Группы", folders)).toBe(false);
  expect(unreadChats([chat, channel], "Все", folders)).toBe(2);
  expect(unreadChats([chat, channel], "7", folders)).toBe(1);
  expect(unreadChats([chat, channel], "Каналы", folders)).toBe(1);
});
it("uses actual status and never invents online presence", () => {
  const chat = { type: { "@type": "chatTypePrivate" } };
  const user = { status: { "@type": "userStatusOnline", expires: 2000 } };
  expect(conversationStatus(chat, undefined)).toBe("Личный чат");
  expect(conversationStatus(chat, user, 1000000)).toBe("в сети");
  expect(conversationStatus(chat, user, 3000000)).not.toBe("в сети");
});
