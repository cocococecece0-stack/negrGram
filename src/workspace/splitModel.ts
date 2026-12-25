import type { TD } from "../store/useAppStore";
import { ephemeral } from "../features/messages/presentationPolicy";
export const SPLIT_LIMIT = 120,
  SPLIT_PAGE = 40;
export interface SplitState {
  chat: number;
  token: string;
  loading: boolean;
  more: boolean;
  rows: TD[];
  skip: number[];
  error: boolean;
}
export const initialSplit = (chat: number, token: string): SplitState => ({
  chat,
  token,
  loading: true,
  more: true,
  rows: [],
  skip: [],
  error: false,
});
function allowed(m: TD) {
  return (
    !!m.id &&
    !m.deleted_at &&
    !m.sending_state &&
    !ephemeral(m) &&
    !m.is_content_secret &&
    !m.has_protected_content &&
    !m.auto_delete_in &&
    !m.self_destruct_in
  );
}
function retain(m: TD): TD {
  const c = m.content || {},
    content: TD = { "@type": c["@type"] };
  // A second pane shows text/caption/type only: never duplicate file handles,
  // secret media, transcripts or markup, or open message content here.
  for (const k of ["text", "caption"])
    if (typeof c[k]?.text === "string") content[k] = { text: c[k].text };
  if (typeof c.document?.file_name === "string")
    content.document = { file_name: c.document.file_name };
  return {
    id: m.id,
    chat_id: m.chat_id,
    date: m.date,
    sender_id: m.sender_id,
    is_outgoing: !!m.is_outgoing,
    content,
  };
}
export function applySplit(s: SplitState, v: TD): SplitState {
  const extra = v["@extra"],
    kind = v["@type"];
  if (extra?.action === "split") {
    if (extra.actionToken !== s.token || extra.chat_id !== s.chat || !s.loading)
      return s;
    if (kind === "error") return { ...s, loading: false, error: true };
    if (kind !== "messages") return s;
    const map = new Map(s.rows.map((m) => [m.id, m]));
    const raw: Array<TD> = Array.isArray(v.messages) ? v.messages : [];
    const skip = new Set(s.skip);
    for (const m of raw)
      if (
        m &&
        !skip.has(m.id) &&
        m.chat_id === s.chat &&
        allowed(m) &&
        !map.has(m.id)
      )
        map.set(m.id, retain(m));
    const rows = [...map.values()]
      .sort((a, b) => a.id - b.id)
      .slice(-SPLIT_LIMIT);
    return {
      ...s,
      rows,
      skip: [],
      loading: false,
      error: false,
      more:
        raw.length > 0 &&
        rows.length > s.rows.length &&
        rows.length < SPLIT_LIMIT,
    };
  }
  if (kind === "updateNewMessage" || kind === "updateMessageSendSucceeded") {
    const m = v.message;
    if (!m || m.chat_id !== s.chat || !allowed(m)) return s;
    const rows = s.rows.filter(
      (r) => r.id !== m.id && r.id !== v.old_message_id,
    );
    rows.push(retain(m));
    rows.sort((a, b) => a.id - b.id);
    return {
      ...s,
      rows: rows.slice(-SPLIT_LIMIT),
      more: s.more && rows.length < SPLIT_LIMIT,
    };
  }
  if (v.chat_id !== s.chat) return s;
  if (kind === "updateDeleteMessages" && v.is_permanent && !v.from_cache) {
    const gone = new Set(v.message_ids);
    const skip = s.loading ? [...new Set([...s.skip, ...v.message_ids])] : [];
    return skip.length > 512
      ? { ...s, rows: [], skip: [], token: "", loading: false, error: true }
      : { ...s, skip, rows: s.rows.filter((m) => !gone.has(m.id)) };
  }
  if (kind === "updateMessageContent") {
    const skip =
      s.loading && !s.rows.some((m) => m.id === v.message_id)
        ? [...new Set([...s.skip, v.message_id])]
        : s.skip;
    if (skip.length > 512)
      return {
        ...s,
        rows: [],
        skip: [],
        token: "",
        loading: false,
        error: true,
      };
    return {
      ...s,
      skip,
      rows: s.rows.flatMap((m) =>
        m.id !== v.message_id
          ? [m]
          : v.unavailable ||
              !v.new_content ||
              ephemeral({ ...m, content: v.new_content })
            ? []
            : [retain({ ...m, content: v.new_content })],
      ),
    };
  }
  return s;
}
