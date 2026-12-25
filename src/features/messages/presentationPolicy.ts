// The regular content of an ephemeral message is NOT a fallback for its ephemeral_content.
// Drop the unsupported body, reply text and associated file references before they can
// enter list previews, search results, inspectors, a gallery or the composer.
import type { TD } from "../../store/useAppStore";
export function ephemeral(m?: TD) {
  return !!(
    m &&
    (m.unsafe_ephemeral ||
      m.ephemeral_content ||
      m.receiver_id ||
      Number(m.ephemeral_message_id || 0) !== 0 ||
      m.is_content_secret ||
      m.self_destruct_type)
  );
}
export function placeholder(m: TD): TD {
  return {
    "@type": "message",
    id: m.id,
    chat_id: m.chat_id,
    date: m.date,
    is_outgoing: m.is_outgoing,
    sender_id: m.sender_id,
    can_be_saved: false,
    can_be_forwarded: false,
    can_be_edited: false,
    unsafe_ephemeral: true,
    content: { "@type": "messageUnsupportedEphemeral" },
    ...(m["@extra"] ? { "@extra": m["@extra"] } : {}),
  };
}
export function presentMessage(m: TD): TD {
  return ephemeral(m) ? placeholder(m) : m;
}
export function presentEvent(v: TD): TD {
  if (v["@type"] === "updateMessageEphemeralContent")
    return {
      "@type": v["@type"],
      chat_id: v.chat_id,
      message_id: v.message_id,
      unavailable: !!v.ephemeral_content,
    };
  if (v["@type"] === "message") return presentMessage(v);
  let out = v;
  for (const key of ["message", "last_message"]) {
    if (ephemeral(v[key])) out = { ...out, [key]: placeholder(v[key]) };
  }
  if (v.chat?.last_message && ephemeral(v.chat.last_message))
    out = {
      ...out,
      chat: { ...v.chat, last_message: placeholder(v.chat.last_message) },
    };
  for (const key of ["messages", "items"]) {
    if (Array.isArray(v[key]) && v[key].some((m: TD) => ephemeral(m)))
      out = {
        ...out,
        [key]: v[key].map((m: TD) => (m ? presentMessage(m) : m)),
      };
  }
  return out;
}
