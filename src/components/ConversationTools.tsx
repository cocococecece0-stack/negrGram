import { useEffect, useRef, useState } from "react";
import {
  Download,
  Search,
  Pin,
  PinOff,
  X,
  ArrowRight,
  ArrowDown,
  Keyboard,
} from "lucide-react";
import {
  useAppStore as useApp,
  set,
  get,
  td,
  update,
  jump,
  body,
} from "../store/useAppStore";

export function HeaderTools() {
  const current = useApp((s) => s.current),
    pins: number[] = useApp((s) => s.settings.pins);
  const pinned = pins.includes(current);
  return (
    <div className="tools">
      {current !== 0 && (
        <>
          <button
            title="Экспорт переписки"
            onClick={() => set({ modal: "export" })}
          >
            <Download />
          </button>
          <button
            title={pinned ? "Открепить чат" : "Закрепить чат"}
            aria-pressed={pinned}
            onClick={() =>
              update(
                "pins",
                pinned
                  ? pins.filter((id) => id !== current)
                  : [current, ...pins],
              )
            }
          >
            {pinned ? <PinOff /> : <Pin />}
          </button>
          <button
            title="Поиск в чате (Ctrl+F)"
            onClick={() => set({ find: true })}
          >
            <Search />
          </button>
        </>
      )}
      <button title="Быстрые клавиши" onClick={() => set({ modal: "keys" })}>
        <Keyboard />
      </button>
    </div>
  );
}

export function Find() {
  const chat_id = useApp((s) => s.current),
    hits = useApp((s) => s.hits),
    pending = useApp((s) => s.searching);
  const [query, change] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const text = query.trim();
    if (!text) return;
    const token = crypto.randomUUID();
    set({ token, searching: true, hits: [] });
    const timer = setTimeout(
      () =>
        td("searchChatMessages", {
          chat_id,
          query: text,
          limit: 50,
          from_message_id: 0,
          offset: 0,
          "@extra": { find: token },
        }),
      260,
    );
    return () => {
      clearTimeout(timer);
      if (get().token === token) set({ token: "", searching: false, hits: [] });
    };
  }, [chat_id, query]);
  return (
    <section className="finder">
      <div className="search">
        <Search size={18} />
        <input
          ref={input}
          autoFocus
          value={query}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && hits.length) jump(hits[0]);
          }}
          placeholder="Найти в переписке…"
        />
        <button title="Закрыть поиск" onClick={() => set({ find: false })}>
          <X size={17} />
        </button>
      </div>
      {query.trim() && (
        <div className="hits">
          {pending ? (
            <p>Поиск…</p>
          ) : !hits.length ? (
            <p>Ничего не найдено</p>
          ) : (
            hits.map((m) => (
              <button key={m.id} onClick={() => jump(m)}>
                <small>
                  {new Date(m.date * 1000).toLocaleDateString("ru")}
                </small>
                <span className="truncate">{body(m.content)}</span>
                <ArrowRight size={15} />
              </button>
            ))
          )}
        </div>
      )}
    </section>
  );
}

export function GoDown({ go }: { go: () => void }) {
  const count = useApp((s) => s.chats[s.current]?.unread_count);
  return (
    <button className="down" title="К последнему сообщению" onClick={go}>
      <ArrowDown />
      {count > 0 && <b>{count}</b>}
    </button>
  );
}
const keys = [
  ["Ctrl / ⌘ K", "Поиск по всем чатам"],
  ["Ctrl / ⌘ F", "Поиск в открытом чате"],
  ["Ctrl / ⌘ ,", "Настройки"],
  ["Ctrl / ⌘ /", "Быстрые клавиши"],
  ["Shift Enter", "Новая строка"],
  ["Esc", "Закрыть окно, отменить ответ или правку"],
];
export function Shortcuts() {
  return (
    <>
      <h2>Быстрые клавиши</h2>
      {keys.map(([key, label]) => (
        <div className="shortcut" key={key}>
          {label}
          <kbd>{key}</kbd>
        </div>
      ))}
    </>
  );
}
export function useKeys() {
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing) return;
      const s = get();
      if (s.mediaId) return;
      if (e.key === "Escape") {
        if (s.viewer) set({ viewer: 0, story: undefined });
        else if (s.modal) set({ modal: "" });
        else if (s.find) set({ find: false });
        else if (s.query) set({ query: "", results: [] });
        else if (!s.editing?.token)
          set({ reply: undefined, editing: undefined });
        return;
      }
      if (s.viewer || (!e.ctrlKey && !e.metaKey)) return;
      switch (e.code) {
        case "KeyK":
          set({ modal: "", find: false });
          document
            .querySelector<HTMLInputElement>("aside .search input")
            ?.select();
          break;
        case "KeyF":
          if (!s.current) return;
          set({ modal: "", find: true });
          document.querySelector<HTMLInputElement>(".finder input")?.select();
          break;
        case "Comma":
          set({ modal: "settings" });
          break;
        case "Slash":
          set({ modal: "keys" });
          break;
        default:
          return;
      }
      e.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
}
