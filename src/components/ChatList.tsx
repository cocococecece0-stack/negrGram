import { LiquidGlassPanel } from "../glass/LiquidGlassPanel";
import { memo, useEffect, useRef } from "react";
import { useMedia } from "../store/media";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Search, Send, Pin, X } from "lucide-react";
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
import { CustomizeButton } from "./InterfaceCustomizer";
export const time = (t: number) =>
  new Date(t * 1000).toLocaleTimeString("ru", {
    hour: "2-digit",
    minute: "2-digit",
  });
export function Avatar({ chat: c }: { chat: TD }) {
  const has = useApp((s) => !!s.stories[c.id]?.length);
  const hue = Math.abs(c.id % 360);
  const url = useMedia(c.photo?.small);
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
      {url ? <img src={url} /> : c.title?.slice(0, 1)}
    </span>
  );
}
const Row = memo(function Row({ c }: { c: TD }) {
  const pinned = useApp((s) => s.settings.pins.includes(c.id)),
    draft = useApp((s) => s.drafts[c.id]);
  const active = useApp((s) => s.current === c.id),
    action = useApp((s) => s.action[c.id]);
  return (
    <button
      className={"row " + (active ? "active" : "")}
      onClick={() => select(c.id)}
    >
      <Avatar chat={c} />
      <div className="flex-1 min-w-0">
        <b className="block truncate">{c.title}</b>
        <p className="truncate">
          {draft && !active ? (
            <>
              <span className="draft">Черновик · </span>
              {draft}
            </>
          ) : (
            action || (c.last_message ? body(c.last_message.content) : "")
          )}
        </p>
      </div>
      <div>
        <small>
          {pinned && <Pin size={12} />}
          {c.last_message && time(c.last_message.date)}
        </small>
        {c.unread_count > 0 && <em>{c.unread_count}</em>}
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
        (query ||
          folder === "Все" ||
          (folder === "Непрочитанные"
            ? c.unread_count
            : folder === "Каналы"
              ? c.type?.is_channel
              : folder === "Группы"
                ? ["chatTypeBasicGroup", "chatTypeSupergroup"].includes(
                    c.type?.["@type"],
                  ) && !c.type?.is_channel
                : folders
                    .find((f) => String(f.id) === folder)
                    ?.ids?.includes(c.id))),
    )
    .sort(
      (a, b) =>
        Number(pins.includes(b.id)) - Number(pins.includes(a.id)) ||
        (b.last_message?.date || 0) - (a.last_message?.date || 0),
    );
  const v = useVirtualizer({
    count: list.length + results.length,
    getScrollElement: () => ref.current,
    estimateSize: () => 82,
    overscan: 6,
  });
  useEffect(() => {
    ref.current?.scrollTo(0, 0);
  }, [folder, query, pins]);
  return (
    <LiquidGlassPanel as="aside">
      <h1>
        <Send className="logo" /> negrGram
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
        <LiquidGlassPanel as="span" className="pill" follow={folder} />
        {[
          "Все",
          "Непрочитанные",
          ...folders.map((f) => String(f.id)),
          "Группы",
          "Каналы",
        ].map((k) => {
          const f = folders.find((x) => String(x.id) === k);
          return (
            <button
              key={k}
              className={folder === k ? "active" : ""}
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
              chat_list: { "@type": "chatListMain" },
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
                  <Row c={c} />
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
