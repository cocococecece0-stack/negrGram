import { tr, lang } from "../workspace/locale";
import type { TD } from "../store/useAppStore";

export function inFolder(
  chat: TD,
  folder: string,
  folders: TD[],
  users: TD = {},
): boolean {
  const positions = Array.isArray(chat.positions) ? chat.positions : [];
  const archived = positions.some(
    (p: TD) =>
      p.list?.["@type"] === "chatListArchive" && String(p.order) !== "0",
  );
  if (folder === "Архив Telegram") return archived;
  if (
    archived &&
    !positions.some(
      (p: TD) =>
        p.list?.["@type"] === "chatListMain" && String(p.order) !== "0",
    ) &&
    !folders.some((f) => String(f.id) === folder)
  )
    return false;
  if (folder === "Боты")
    return (
      chat.type?.["@type"] === "chatTypePrivate" &&
      users[chat.type?.user_id]?.type?.["@type"] === "userTypeBot"
    );
  if (folder === "Личные")
    return (
      ["chatTypePrivate", "chatTypeSecret"].includes(chat.type?.["@type"]) &&
      users[chat.type?.user_id]?.type?.["@type"] !== "userTypeBot"
    );
  if (folder === "Все") return true;
  if (folder === "Непрочитанные") return chat.unread_count > 0;
  if (folder === "Каналы") return !!chat.type?.is_channel;
  if (folder === "Группы")
    return (
      ["chatTypeBasicGroup", "chatTypeSupergroup"].includes(
        chat.type?.["@type"],
      ) && !chat.type?.is_channel
    );
  return !!folders.find((f) => String(f.id) === folder)?.ids?.includes(chat.id);
}
export const unreadChats = (chats: TD[], folder: string, folders: TD[]) =>
  chats.filter((c) => c.unread_count > 0 && inFolder(c, folder, folders))
    .length;

export function sameDay(a: number, b: number) {
  return (
    new Date(a * 1000).toDateString() === new Date(b * 1000).toDateString()
  );
}
export function grouped(a?: TD, b?: TD): boolean {
  if (
    !a ||
    !b ||
    a.chat_id !== b.chat_id ||
    !!a.is_outgoing !== !!b.is_outgoing ||
    !!a.deleted_at !== !!b.deleted_at ||
    b.date < a.date ||
    b.date - a.date > 300 ||
    !sameDay(a.date, b.date)
  )
    return false;
  const sa = a.sender_id,
    sb = b.sender_id;
  if (sa?.user_id != null || sb?.user_id != null)
    return sa?.user_id != null && sa.user_id === sb?.user_id;
  if (sa?.chat_id != null || sb?.chat_id != null)
    return sa?.chat_id != null && sa.chat_id === sb?.chat_id;
  return !!a.is_outgoing && !!b.is_outgoing;
}
export function conversationStatus(
  chat: TD,
  user?: TD,
  now = Date.now(),
  group?: TD,
  locale: unknown = "ru",
) {
  const status = user?.status;
  const members = Number(group?.member_count);
  if (chat.type?.is_channel)
    return members > 0
      ? tr(locale, "subscribers") + ": " + members.toLocaleString(lang(locale))
      : tr(locale, "channel");
  if (
    ["chatTypeBasicGroup", "chatTypeSupergroup"].includes(chat.type?.["@type"])
  )
    return members > 0
      ? tr(locale, "members") + ": " + members.toLocaleString(lang(locale))
      : tr(locale, "group");
  if (user?.type?.["@type"] === "userTypeBot") return tr(locale, "bot");
  switch (status?.["@type"]) {
    case "userStatusOnline":
      return status.expires * 1000 > now
        ? tr(locale, "online")
        : tr(locale, "recently");
    case "userStatusOffline":
      return status.was_online
        ? tr(locale, "lastSeen") +
            " " +
            new Date(status.was_online * 1000).toLocaleString(lang(locale), {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })
        : tr(locale, "offline");
    case "userStatusRecently":
      return tr(locale, "recently");
    case "userStatusLastWeek":
      return tr(locale, "lastWeek");
    case "userStatusLastMonth":
      return tr(locale, "lastMonth");
    default:
      return tr(locale, "chatUser");
  }
}

export function groupKey(chat?: TD) {
  return chat?.type?.supergroup_id != null
    ? "super:" + chat.type.supergroup_id
    : chat?.type?.basic_group_id != null
      ? "basic:" + chat.type.basic_group_id
      : "";
}
export const isVerified = (details?: TD) =>
  details?.is_verified === true ||
  details?.verification_status?.is_verified === true;
export const isOnline = (details?: TD, now = Date.now()) =>
  details?.status?.["@type"] === "userStatusOnline" &&
  Number(details.status.expires) * 1000 > now;
export function muted(chat: TD, scopes: TD) {
  const settings = chat.notification_settings;
  if (!settings) return false;
  const scope = chat.type?.is_channel
    ? "notificationSettingsScopeChannelChats"
    : ["chatTypeBasicGroup", "chatTypeSupergroup"].includes(
          chat.type?.["@type"],
        )
      ? "notificationSettingsScopeGroupChats"
      : "notificationSettingsScopePrivateChats";
  return (
    Number(
      settings.use_default_mute_for
        ? scopes[scope]?.mute_for
        : settings.mute_for,
    ) > 0
  );
}
