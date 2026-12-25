import type { TD } from "../store/useAppStore";

export function inFolder(chat: TD, folder: string, folders: TD[]): boolean {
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
) {
  const status = user?.status;
  const members = Number(group?.member_count);
  if (chat.type?.is_channel)
    return members > 0
      ? "Подписчиков: " + members.toLocaleString("ru")
      : "Канал";
  if (
    ["chatTypeBasicGroup", "chatTypeSupergroup"].includes(chat.type?.["@type"])
  )
    return members > 0
      ? "Участников: " + members.toLocaleString("ru")
      : "Группа";
  if (user?.type?.["@type"] === "userTypeBot") return "Бот";
  switch (status?.["@type"]) {
    case "userStatusOnline":
      return status.expires * 1000 > now ? "в сети" : "был(а) недавно";
    case "userStatusOffline":
      return status.was_online
        ? "был(а) " +
            new Date(status.was_online * 1000).toLocaleString("ru", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })
        : "не в сети";
    case "userStatusRecently":
      return "был(а) недавно";
    case "userStatusLastWeek":
      return "был(а) на этой неделе";
    case "userStatusLastMonth":
      return "был(а) в этом месяце";
    default:
      return "Личный чат";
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
