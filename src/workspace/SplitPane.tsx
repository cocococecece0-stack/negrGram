import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Columns2, PanelRightClose, ArrowUpRight } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useAppStore, set, get, body, select } from "../store/useAppStore";
import { exportableChat } from "../store/exportPrivacy";
import { ids, visibleChat, ranked } from "./model";
import { loadSplit, readSplit, MIN_SPLIT_WIDTH } from "./splitActions";
import { useText } from "./useText";
import { lang } from "./locale";
export function SplitPicker() {
  const t = useText(),
    current = useAppStore((s) => s.current),
    chats = useAppStore((s) => s.chats),
    settings = useAppStore((s) => s.settings),
    [query, change] = useState("");
  const rows = ranked(
    Object.values(chats).filter(
      (c) =>
        c.id !== current &&
        exportableChat(c) &&
        visibleChat(c.id, settings.focusMode, ids(settings.focusAllowed)),
    ),
    query,
    (c) => c.title || "",
    50,
  );
  const [wide, width] = useState(window.innerWidth >= MIN_SPLIT_WIDTH);
  useEffect(() => {
    const resize = () => width(window.innerWidth >= MIN_SPLIT_WIDTH);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  return (
    <section className="workspace-block">
      <h2>
        <Columns2 />
        {t("split")}
      </h2>
      <p>{t(!current ? "chooseChat" : !wide ? "splitWidth" : "splitHint")}</p>
      {!!current && wide && (
        <>
          <input
            autoFocus
            placeholder={t("filter")}
            value={query}
            onChange={(e) => change(e.target.value)}
          />
          <div className="split-choices">
            {rows.map((c) => (
              <button key={c.id} onClick={() => loadSplit(c.id)}>
                {c.title}
                <ArrowUpRight size={16} />
              </button>
            ))}
            {!rows.length && <p>{t("empty")}</p>}
          </div>
        </>
      )}
    </section>
  );
}
export function SplitPane() {
  const split = useAppStore((s) => s.split),
    t = useText(),
    chat = useAppStore((s) => (s.split ? s.chats[s.split.chat] : undefined)),
    current = useAppStore((s) => s.current),
    settings = useAppStore((s) => s.settings),
    users = useAppStore((s) => s.users);
  const covered = useAppStore(
    (s) =>
      !!s.modal ||
      !!s.viewer ||
      !!s.mediaId ||
      s.security.locked ||
      s.switching !== null,
  );
  const ref = useRef<HTMLDivElement>(null),
    seen = useRef(new Set<number>()),
    atEnd = useRef(true),
    last = useRef({ chat: 0, max: 0 });
  const rows = split?.rows || [],
    v = useVirtualizer({
      count: rows.length,
      getScrollElement: () => ref.current,
      estimateSize: () => 68,
      overscan: 4,
      getItemKey: (i) => rows[i]?.id || i,
    }),
    virtual = v.getVirtualItems(),
    chatId = split?.chat;
  useEffect(() => {
    if (!split) return;
    const check = () => {
      if (
        window.innerWidth < MIN_SPLIT_WIDTH ||
        current === chatId ||
        !exportableChat(chat) ||
        !visibleChat(chatId!, settings.focusMode, ids(settings.focusAllowed))
      )
        set({ split: null });
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [chatId, current, chat, settings.focusMode, settings.focusAllowed]);
  useLayoutEffect(() => {
    if (last.current.chat !== chatId) {
      last.current = { chat: chatId || 0, max: 0 };
      seen.current.clear();
      atEnd.current = true;
    }
    const max = rows.at(-1)?.id || 0;
    if (rows.length && max > last.current.max && atEnd.current)
      v.scrollToIndex(rows.length - 1, { align: "end" });
    last.current.max = max;
  }, [rows, chatId, v]);
  // Visibility is geometric, independent of overscan: never mark prefetched
  // rows, covered content, switched accounts, minimized or unfocused windows.
  useEffect(() => {
    const el = ref.current;
    if (!el || !chatId || covered) return;
    let raf = 0;
    const inspect = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const b = el.getBoundingClientRect(),
          visible: number[] = [];
        for (const row of el.querySelectorAll<HTMLElement>(
          "[data-split-mid]",
        )) {
          const r = row.getBoundingClientRect(),
            id = Number(row.dataset.splitMid),
            height =
              Math.min(r.bottom, b.bottom, window.innerHeight) -
              Math.max(r.top, b.top, 0);
          if (
            !seen.current.has(id) &&
            height >= Math.min(36, r.height * 0.65) &&
            r.right > 0 &&
            r.left < window.innerWidth &&
            row.contains(
              document.elementFromPoint(
                (Math.max(0, r.left) + Math.min(r.right, window.innerWidth)) /
                  2,
                (Math.max(0, r.top, b.top) +
                  Math.min(window.innerHeight, r.bottom, b.bottom)) /
                  2,
              ),
            )
          )
            visible.push(id);
        }
        if (visible.length && readSplit(chatId, visible)) {
          for (const id of visible) seen.current.add(id);
          if (seen.current.size > 256) {
            const live = new Set(get().split?.rows.map((m) => m.id));
            seen.current = new Set(
              [...seen.current].filter((id) => live.has(id)),
            );
          }
        }
      });
    };
    inspect();
    el.addEventListener("scroll", inspect, { passive: true });
    window.addEventListener("focus", inspect);
    document.addEventListener("visibilitychange", inspect);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", inspect);
      window.removeEventListener("focus", inspect);
      document.removeEventListener("visibilitychange", inspect);
    };
  }, [chatId, rows, covered, virtual[0]?.index, virtual.at(-1)?.index]);
  if (!split || !chat) return null;
  return (
    <section className="split-pane" aria-label={t("split")}>
      <header>
        <div>
          <b>{chat.title}</b>
          <small>{t("splitReadOnly")}</small>
        </div>
        <button
          title={t("open")}
          onClick={() => {
            set({ split: null });
            select(chat.id);
          }}
        >
          <ArrowUpRight size={17} />
        </button>
        <button title={t("cancel")} onClick={() => set({ split: null })}>
          <PanelRightClose size={17} />
        </button>
      </header>
      {(split.more || split.error) && (
        <button
          className="split-older"
          disabled={split.loading}
          onClick={() => loadSplit(chat.id, true)}
        >
          {t(split.loading ? "waiting" : split.error ? "refresh" : "older")}
        </button>
      )}
      <div
        ref={ref}
        className="split-body"
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.clientHeight - el.scrollTop < 40;
        }}
      >
        {!split.loading && !rows.length && !split.error && (
          <p>{t("nothing")}</p>
        )}
        <div style={{ height: v.getTotalSize(), position: "relative" }}>
          {virtual.map((i) => {
            const m = rows[i.index];
            return (
              <article
                key={m.id}
                data-index={i.index}
                data-split-mid={m.id}
                ref={v.measureElement}
                style={{ transform: "translateY(" + i.start + "px)" }}
              >
                <small>
                  <b>
                    {m.is_outgoing
                      ? t("you")
                      : users[m.sender_id?.user_id] || chat.title}
                  </b>{" "}
                  ·{" "}
                  {new Date(m.date * 1000).toLocaleTimeString(
                    lang(settings.language),
                    { hour: "2-digit", minute: "2-digit" },
                  )}
                </small>
                <p>{body(m.content)}</p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
