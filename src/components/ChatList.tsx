import { LiquidGlassPanel } from "../glass/LiquidGlassPanel";
import { memo, useEffect, useRef, useState } from "react";
import { useAvatar } from "../store/media";
import { avatarFile, avatarInitials } from "../store/mediaFiles";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Search,
  Send,
  Pin,
  X,
  Check,
  CheckCheck,
  Clock,
  AlertCircle,
  BadgeCheck,
  BellOff,
} from "lucide-react";
import {
  useAppStore as useApp,
  TD,
  select,
  jump,
  set,
  td,
  load,
  body,
} from "../store/useAppStore";
import {
  inFolder,
  unreadChats,
  sameDay,
  groupKey,
  isVerified,
  isOnline,
  muted,
} from "./chatPresentation";
import { CustomizeButton } from "./InterfaceCustomizer";
export const time = (t: number) =>
  new Date(t * 1000).toLocaleTimeString("ru", {
    hour: "2-digit",
    minute: "2-digit",
  });
export function Avatar({
  chat: c,
  interactive = true,
}: {
  chat: TD;
  interactive?: boolean;
}) {
  const has = useApp((s) => interactive && !!s.stories[c.id]?.length);
  const hue = Math.abs(c.id % 360);
  const file = useApp((s) => {
    const own = avatarFile(c.photo, s.files);
    if (own) return own;
    if (c.type?.["@type"] !== "chatTypePrivate") return undefined;
    return avatarFile(
      s.userDetails?.[c.type.user_id ?? c.id]?.profile_photo,
      s.files,
    );
  });
  const { url, onError } = useAvatar(file);
  return (
    <span
      className={"avatar " + (has ? "ringStory" : "")}
      title={has ? "Открыть истории" : undefined}
      onClick={(e) => {
        if (has) {
          e.stopPropagation();
          set({ viewer: c.id });
        }
      }}
      style={{
        background:
          "linear-gradient(140deg,hsl(" +
          hue +
          " 70% 72%),hsl(" +
          (hue + 44) +
          " 52% 43%))",
      }}
    >
      {url ? (
        <img key={url} src={url} alt="" onError={onError} />
      ) : (
        avatarInitials(c.title)
      )}
    </span>
  );
}
function previewTime(date: number) {
  if (sameDay(date, Date.now() / 1000)) return time(date);
  return new Date(date * 1000).toLocaleDateString("ru", {
    day: "numeric",
    month: "short",
  });
}
const Row = memo(function Row({ c, now }: { c: TD; now: number }) {
  const pinned = useApp((s) => s.settings.pins.includes(c.id)),
    draft = useApp((s) => s.drafts[c.id]);
  const active = useApp((s) => s.current === c.id),
    action = useApp((s) => s.action[c.id]);
  const user = useApp((s) => s.userDetails[c.type?.user_id]),
    group = useApp((s) => s.groupDetails[groupKey(c)]),
    mutedChat = useApp((s) => muted(c, s.notificationScopes)),
    sender = useApp(
      (s) =>
        s.users[c.last_message?.sender_id?.user_id] ||
        s.chats[c.last_message?.sender_id?.chat_id]?.title,
    );
  const groupChat =
    ["chatTypeBasicGroup", "chatTypeSupergroup"].includes(c.type?.["@type"]) &&
    !c.type?.is_channel;
  const outgoing = c.last_message?.is_outgoing;

  return (
    <button
      className={"row " + (active ? "active" : "")}
      onClick={() => select(c.id)}
      aria-current={active ? "true" : undefined}
    >
      <span className="row-avatar">
        <Avatar chat={c} />
        {isOnline(user, now) && <span className="online-dot" title="В сети" />}
      </span>
      <div className="row-main flex-1 min-w-0">
        <div className="row-title">
          <b className="truncate">{c.title}</b>
          {isVerified(user || group) && (
            <BadgeCheck
              size={15}
              className="verified"
              aria-label="Подтверждённый аккаунт"
            />
          )}
          {mutedChat && (
            <BellOff
              size={13}
              className="muted-icon"
              aria-label="Без уведомлений"
            />
          )}
        </div>
        <p className="truncate">
          {draft && !active ? (
            <>
              <span className="draft">Черновик: </span>
              {draft}
            </>
          ) : (
            action ||
            (c.last_message ? (
              <>
                {outgoing ? (
                  <span className="sender-prefix">Вы: </span>
                ) : groupChat && sender ? (
                  <span className="sender-prefix">{sender}: </span>
                ) : null}
                {body(c.last_message.content)}
              </>
            ) : (
              ""
            ))
          )}
        </p>
      </div>
      <div className="row-meta">
        <small>
          {c.last_message?.is_outgoing &&
            (c.last_message.sending_state?.["@type"] ===
            "messageSendingStateFailed" ? (
              <AlertCircle size={13} aria-label="Ошибка отправки" />
            ) : c.last_message.sending_state ? (
              <Clock size={13} aria-label="Отправляется" />
            ) : c.last_read_outbox_message_id >= c.last_message.id ? (
              <CheckCheck size={15} aria-label="Сообщение прочитано" />
            ) : (
              <Check size={14} aria-label="Сообщение отправлено" />
            ))}
          {pinned && <Pin size={12} />}
          {c.last_message && previewTime(c.last_message.date)}
        </small>
        {c.unread_count > 0 && (
          <em
            className={mutedChat ? "muted-badge" : ""}
            aria-label={c.unread_count + " непрочитанных"}
          >
            {c.unread_count > 999 ? "999+" : c.unread_count}
          </em>
        )}
      </div>
    </button>
  );
});
export default function ChatList() {
  const pins: number[] = useApp((s) => s.settings.pins);
  const chats = useApp((s) => s.chats),
    folder = useApp((s) => s.folder),
    folders = useApp((s) => s.folders),
    query = useApp((s) => s.query),
    results = useApp((s) => s.results);
  const ref = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (query.trim()) {
        td("searchChats", { query, limit: 50 });
        td("searchMessages", { query, limit: 40, "@extra": query });
      }
    }, 350);
    return () => clearTimeout(timeout);
  }, [query]);
  const list = Object.values(chats)
    .filter(
      (c) =>
        c.title?.toLowerCase().includes(query.toLowerCase()) &&
        (query || inFolder(c, folder, folders)),
    )
    .sort(
      (a, b) =>
        Number(pins.includes(b.id)) - Number(pins.includes(a.id)) ||
        (b.last_message?.date || 0) - (a.last_message?.date || 0),
    );
  const v = useVirtualizer({
    count: list.length + results.length,
    getScrollElement: () => ref.current,
    estimateSize: () => 68,
    getItemKey: (i) =>
      list[i]?.id ?? "result-" + results[i - list.length]?.id + "-" + i,
    overscan: 6,
  });
  useEffect(() => {
    ref.current?.scrollTo(0, 0);
  }, [folder, query, pins]);
  return (
    <LiquidGlassPanel as="aside" className="sidebar">
      <h1>
        <span className="brand-icon">
          <Send size={18} />
        </span>{" "}
        <span>negrGram</span>
      </h1>
      <div className="search">
        <Search size={19} />
        <input
          value={query}
          onChange={(e) => set({ query: e.target.value, results: [] })}
          placeholder="Поиск чатов и сообщений"
        />
        {query && (
          <button
            title="Очистить поиск"
            onClick={() => set({ query: "", results: [] })}
          >
            <X size={16} />
          </button>
        )}
      </div>
      <div
        className="tabs"
        onWheel={(e) => {
          if (!e.deltaX) e.currentTarget.scrollBy({ left: e.deltaY });
        }}
        onClick={(e) =>
          (e.target as HTMLElement)
            .closest("button")
            ?.scrollIntoView({ inline: "nearest", block: "nearest" })
        }
      >
        {[
          "Все",
          "Непрочитанные",
          ...folders.map((f) => String(f.id)),
          "Группы",
          "Каналы",
        ].map((k) => {
          const f = folders.find((x) => String(x.id) === k);
          const count = unreadChats(Object.values(chats), k, folders);
          return (
            <button
              key={k}
              className={folder === k ? "active" : ""}
              aria-pressed={folder === k}
              onClick={() => {
                set({ folder: k });
                if (f)
                  load({
                    "@type": "chatListFolder",
                    chat_folder_id: f.id,
                  });
              }}
            >
              {f?.name?.text?.text || k}
              {count > 0 && (
                <span className="folder-count">
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div
        className="scroll"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 5)
            td("loadChats", {
              chat_list: folders.some((f) => String(f.id) === folder)
                ? { "@type": "chatListFolder", chat_folder_id: Number(folder) }
                : { "@type": "chatListMain" },
              limit: 100,
              "@extra": "load",
            });
        }}
      >
        {!list.length && !results.length && (
          <p className="empty">
            {query
              ? "Ничего не найдено"
              : folder === "Непрочитанные"
                ? "Все сообщения прочитаны"
                : "Здесь пока нет чатов"}
          </p>
        )}
        <div style={{ height: v.getTotalSize(), position: "relative" }}>
          {v.getVirtualItems().map((i) => {
            const c = list[i.index],
              m = results[i.index - list.length];
            return (
              <div
                className="item"
                key={i.key}
                style={{ transform: "translateY(" + i.start + "px)" }}
              >
                {c ? (
                  <Row c={c} now={now} />
                ) : (
                  <button
                    className="result"
                    onClick={() => {
                      jump(m);
                    }}
                  >
                    <b>{chats[m.chat_id]?.title}</b>
                    <p className="truncate">{body(m.content)}</p>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <CustomizeButton />
    </LiquidGlassPanel>
  );
}
