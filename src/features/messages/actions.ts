import { localMessage, type MessageLabel } from "./strings";
const msg = (key: MessageLabel) => localMessage(get().settings.language, key);
import { exportableMessage } from "../../store/exportPrivacy";
import { ephemeral } from "./presentationPolicy";
import { get, td, type TD } from "../../store/useAppStore";
import { requestAction, type ActionName } from "./actionBus";
export function live(m: TD) {
  return (
    !ephemeral(m) &&
    Number.isSafeInteger(m.id) &&
    m.id > 0 &&
    !m.deleted_at &&
    !m.sending_state
  );
}
export function sensitive(m: TD, chat?: TD) {
  return !exportableMessage(m, chat);
}
export function canForward(m: TD, c?: TD) {
  return live(m) && !sensitive(m, c) && m.can_be_forwarded !== false;
}
export function action(m: TD, name: ActionName, args: TD = {}) {
  const s = get();
  if (
    s.security.locked ||
    s.switching !== null ||
    s.current !== m.chat_id ||
    !live(m)
  )
    return Promise.reject(Error(msg("Сообщение недоступно")));
  return requestAction(
    td,
    name,
    {
      chat_id: m.chat_id,
      message_id: m.id,
      ...args,
    },
    s.settings.language,
  );
}
export function forward(from: number, ids: number[], to: number) {
  const s = get();
  const current = s.messages.filter(
    (m) => m.chat_id === from && ids.includes(m.id),
  );
  if (
    s.current !== from ||
    s.security.locked ||
    s.switching !== null ||
    !s.chats[to] ||
    !ids.length ||
    ids.length > 100 ||
    current.length !== ids.length ||
    !current.every((m) => canForward(m, s.chats[from]))
  )
    return Promise.reject(Error(msg("Нельзя переслать выбранные сообщения")));
  return requestAction(
    td,
    "forwardMessages",
    {
      chat_id: to,
      from_chat_id: from,
      message_ids: [...ids].sort((a, b) => a - b),
    },
    s.settings.language,
  ).then((r) => {
    const count = Array.isArray(r.messages)
      ? r.messages.filter(Boolean).length
      : 0;
    if (count !== ids.length)
      throw Error(
        msg("Telegram принял") +
          " " +
          count +
          " " +
          msg("из") +
          " " +
          ids.length +
          msg(". Проверьте чат получателя перед повтором."),
      );
  });
}
export function available(v: TD) {
  if (v.unavailability_reason) return [];
  const entries: TD[] = [
    ...(v.top_reactions || []),
    ...(v.recent_reactions || []),
    ...(v.popular_reactions || []),
  ];
  return [
    ...new Set(
      entries
        .filter(
          (r) => r?.type?.["@type"] === "reactionTypeEmoji" && !r.needs_premium,
        )
        .map((r) => String(r.type.emoji))
        .filter(Boolean),
    ),
  ].slice(0, 100);
}
export function toggleReaction(m: TD, emoji: string) {
  const old = m.interaction_info?.reactions?.reactions?.find(
    (r: TD) => r.type?.emoji === emoji,
  );
  return action(
    m,
    old?.is_chosen ? "removeMessageReaction" : "addMessageReaction",
    {
      reaction_type: { "@type": "reactionTypeEmoji", emoji },
      is_big: false,
      update_recent_reactions: true,
    },
  );
}
