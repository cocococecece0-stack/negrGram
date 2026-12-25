import type { TD } from "../store/useAppStore";
export function positionIn(chat: TD, folder: string) {
  const list =
    folder === "Архив Telegram"
      ? "chatListArchive"
      : /^\d+$/.test(folder)
        ? "chatListFolder"
        : "chatListMain";
  return Array.isArray(chat.positions)
    ? chat.positions.find(
        (p: TD) =>
          p.list?.["@type"] === list &&
          (list !== "chatListFolder" ||
            String(p.list.chat_folder_id) === folder),
      )
    : undefined;
}
// TDLib encodes int64 chatPosition.order as a decimal string. Avoid JS number
// truncation for neighbours near 2^63; compare equal-length strings directly.
function order(position: TD | undefined) {
  const v = String(position?.order ?? 0);
  return /^\d{1,19}$/.test(v) ? v.replace(/^0+(?=\d)/, "") : "0";
}
export function orderChats(
  a: TD,
  b: TD,
  folder: string,
  pins: readonly number[],
) {
  const ai = pins.indexOf(a.id),
    bi = pins.indexOf(b.id);
  if (ai >= 0 || bi >= 0) return ai < 0 ? 1 : bi < 0 ? -1 : ai - bi;
  const ap = positionIn(a, folder),
    bp = positionIn(b, folder);
  if (!!ap?.is_pinned !== !!bp?.is_pinned) return bp?.is_pinned ? 1 : -1;
  const av = order(ap),
    bv = order(bp);
  if (av !== bv) return bv.length - av.length || (av < bv ? 1 : -1);
  return (
    Math.max(b.last_message?.date || 0, b.draft_message?.date || 0) -
      Math.max(a.last_message?.date || 0, a.draft_message?.date || 0) ||
    b.id - a.id
  );
}
export function remoteDraft(c: TD): string {
  const content = c.draft_message?.input_message_text;
  return content?.["@type"] === "inputMessageText" &&
    typeof content.text?.text === "string"
    ? content.text.text
    : "";
}
