import { expect, it } from "vitest";
import { exportableChat, exportableMessage } from "../src/store/exportPrivacy";
const c = {
  id: 1,
  type: { "@type": "chatTypePrivate" },
  has_protected_content: false,
  message_auto_delete_time: 0,
};
const m = {
  id: 2,
  chat_id: 1,
  can_be_saved: true,
  content: { "@type": "messageText" },
};
it("exports an ordinary cloud message but fails closed on protected or missing capabilities", () => {
  expect(exportableMessage(m, c)).toBe(true);
  for (const bad of [
    undefined,
    { id: 1 },
    { ...c, type: { "@type": "chatTypeSecret" } },
    { ...c, has_protected_content: true },
    { ...c, message_auto_delete_time: 1 },
  ])
    expect(exportableChat(bad)).toBe(false);
  for (const bad of [
    { can_be_saved: false },
    { chat_id: 2 },
    { receiver_id: 3 },
    { ephemeral_content: {} },
    { ephemeral_message_id: 1 },
    { unsafe_ephemeral: true },
    { auto_delete_in: 2 },
    { self_destruct_type: {} },
    { content: { "@type": "messagePaidMedia" } },
    { scheduling_state: {} },
  ])
    expect(exportableMessage({ ...m, ...bad }, c)).toBe(false);
});
