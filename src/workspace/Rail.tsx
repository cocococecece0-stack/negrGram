import {
  Archive as ArchiveIcon,
  Bot,
  Bookmark,
  LockKeyhole,
  MessageCircleMore,
  Megaphone,
  Phone,
  Settings,
  Users,
  Focus,
  UserRound,
  CircleUserRound,
  Folder,
} from "lucide-react";
import { LiquidGlassPanel } from "../glass/LiquidGlassPanel";
import { Accounts, ArchiveButton } from "../components/DesktopTools";
import { inFolder } from "../components/chatPresentation";
import { load, protect, set, td, useAppStore } from "../store/useAppStore";
import { openProfile } from "../components/ProfilePanel";
import { useClientLabels } from "../components/clientLabels";
import { useText } from "./useText";
import { ids, visibleChat } from "./model";

export const folderSpec = [
  ["Все", "all", MessageCircleMore],
  ["Личные", "direct", UserRound],
  ["Группы", "groups", Users],
  ["Каналы", "channels", Megaphone],
  ["Боты", "bots", Bot],
  ["Архив Telegram", "telegramArchive", ArchiveIcon],
] as const;
export function switchFolder(folder: string) {
  set({ folder, query: "", results: [] });
  if (folder === "Архив Telegram") load({ "@type": "chatListArchive" });
}
export default function Rail() {
  const t = useText(),
    chats = useAppStore((s) => s.chats),
    users = useAppStore((s) => s.userDetails),
    folder = useAppStore((s) => s.folder),
    folders = useAppStore((s) => s.folders),
    enabled = useAppStore((s) => s.security.enabled),
    me = useAppStore((s) => s.me),
    opts = useAppStore((s) => s.settings);
  const label = useClientLabels();
  const allowed = ids(opts.focusAllowed);
  const counts = Object.values(chats).filter(
    (c) => c.unread_count > 0 && visibleChat(c.id, opts.focusMode, allowed),
  );
  if (opts.railHidden) return null;
  return (
    <LiquidGlassPanel
      as="nav"
      className={"rail" + (opts.railSide === "right" ? " right-rail" : "")}
      aria-label={t("section")}
    >
      <button
        className="own-profile"
        title={label("me")}
        onClick={() => openProfile("me")}
      >
        <CircleUserRound size={21} />
        <span>{label("profile")}</span>
      </button>
      {folderSpec.map(([key, title, Icon]) => {
        const n = counts.filter((c) => inFolder(c, key, folders, users)).length;
        return (
          <button
            key={key}
            aria-pressed={folder === key}
            className={folder === key ? "active" : ""}
            title={t(title)}
            aria-label={t(title)}
            onClick={() => switchFolder(key)}
          >
            <span className="rail-icon">
              <Icon size={21} />
              {n > 0 && (
                <span className="rail-badge">{n > 99 ? "99+" : n}</span>
              )}
            </span>
            <span>
              {t(title === "telegramArchive" ? "archiveShort" : title)}
            </span>
          </button>
        );
      })}
      {folders.map((f) => {
        const title = f.name?.text?.text || f.name?.text;
        if (typeof title !== "string") return null;
        const n = counts.filter((c) =>
          inFolder(c, String(f.id), folders, users),
        ).length;
        return (
          <button
            key={f.id}
            title={title}
            aria-pressed={folder === String(f.id)}
            onClick={() => {
              switchFolder(String(f.id));
              load({ "@type": "chatListFolder", chat_folder_id: f.id });
            }}
          >
            <span className="rail-icon">
              <Folder size={19} />
              {n > 0 && <span className="rail-badge">{n}</span>}
            </span>
            <span>{title}</span>
          </button>
        );
      })}
      <button
        title={t("calls")}
        onClick={() => {
          set({ modal: "calls", calls: [] });
          td("searchMessages", {
            query: "",
            filter: { "@type": "searchMessagesFilterCall" },
            limit: 50,
            "@extra": "calls",
          });
        }}
      >
        <Phone size={20} />
        {t("calls")}
      </button>
      <button
        title={t("saved")}
        disabled={!me}
        onClick={() =>
          td("createPrivateChat", { user_id: me, "@extra": "saved" })
        }
      >
        <Bookmark size={20} />
        {t("saved")}
      </button>
      <ArchiveButton />
      <button
        title={t("focus")}
        className={opts.focusMode ? "active" : ""}
        aria-pressed={!!opts.focusMode}
        onClick={() => set({ modal: "focus" })}
      >
        <Focus size={20} />
        {t("focus")}
      </button>
      <button title={t("settings")} onClick={() => set({ modal: "settings" })}>
        <Settings size={20} />
        {t("settings")}
      </button>
      <div className="mt-auto">
        {enabled && (
          <button
            className="w-full"
            title="Заблокировать"
            onClick={() => {
              set({ modal: "", mediaId: 0, viewer: 0 });
              protect("lock");
            }}
          >
            <LockKeyhole size={17} />
          </button>
        )}
        <Accounts />
      </div>
    </LiquidGlassPanel>
  );
}
