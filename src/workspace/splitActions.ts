import { get, set, td } from "../store/useAppStore";
import { exportableChat } from "../store/exportPrivacy";
import { initialSplit, SPLIT_PAGE } from "./splitModel";
import { visibleChat, ids } from "./model";
export const MIN_SPLIT_WIDTH = 1080;
export function loadSplit(chat: number, older = false) {
  const s = get(),
    old = s.split;
  if (
    window.innerWidth < MIN_SPLIT_WIDTH ||
    s.security.locked ||
    s.switching !== null ||
    !s.current ||
    chat === s.current ||
    !exportableChat(s.chats[chat]) ||
    !visibleChat(chat, s.settings.focusMode, ids(s.settings.focusAllowed))
  )
    return;
  if (older && (!old || old.chat !== chat || old.loading || !old.more)) return;
  const token = crypto.randomUUID(),
    next =
      older && old
        ? { ...old, token, skip: [], loading: true, error: false }
        : initialSplit(chat, token);
  set({ split: next, modal: "" });
  void td(
    "getChatHistory",
    {
      chat_id: chat,
      from_message_id: older && old ? old.rows[0]?.id || 0 : 0,
      offset: 0,
      limit: SPLIT_PAGE,
      "@extra": { action: "split", chat_id: chat, actionToken: token },
    },
    () => {
      const current = get().split;
      if (current?.token === token)
        set({ split: { ...current, error: true, loading: false } });
    },
  );
}
// Called from visible rows only; rechecks overlays/session/chat on the final dispatch.
export function readSplit(chat: number, messageIds: number[]) {
  const s = get();
  if (
    s.split?.chat !== chat ||
    s.security.locked ||
    s.switching !== null ||
    s.modal ||
    s.viewer ||
    s.mediaId ||
    document.visibilityState !== "visible" ||
    !document.hasFocus() ||
    document.querySelector('dialog[open],[aria-modal="true"]')
  )
    return false;
  const ids = new Set(messageIds),
    visible = s.split.rows
      .filter((m) => !m.is_outgoing && ids.has(m.id))
      .map((m) => m.id)
      .slice(-100);
  if (!visible.length) return false;
  void td("viewMessages", {
    chat_id: chat,
    message_ids: visible,
    force_read: true,
  });
  return true;
}
