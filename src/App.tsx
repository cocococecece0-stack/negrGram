import { LiquidGlassPanel, Wallpaper } from "./glass/LiquidGlassPanel";
import {
  Accounts,
  Locked,
  Export,
  Timeline,
  ArchiveButton,
} from "./components/DesktopTools";
import { Gallery } from "./components/MessageList";
import { LockKeyhole } from "lucide-react";
import { protect } from "./store/useAppStore";
import {
  HeaderTools,
  Find,
  Shortcuts,
  useKeys,
} from "./components/ConversationTools";
import { Stories } from "./components/Stories";
import { createRoot } from "react-dom/client";
import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  MessageCircleMore,
  Users,
  Megaphone,
  Phone,
  Bookmark,
  Settings,
  Ghost,
  X,
  Minus,
  Square,
  Send,
} from "lucide-react";
import {
  boot,
  td,
  set,
  update,
  body,
  useAppStore as useApp,
  select,
} from "./store/useAppStore";
import ChatList, { Avatar } from "./components/ChatList";
import MessageList from "./components/MessageList";
import AuthModal from "./components/AuthModal";
import InterfaceCustomizer from "./components/InterfaceCustomizer";
import SettingsModal from "./components/SettingsModal";
import "./index.css";
const win = getCurrentWindow();
function Calls() {
  const results = useApp((s) => s.calls),
    chats = useApp((s) => s.chats);
  return (
    <>
      <h2>Звонки</h2>
      {results.length === 0 && <p>Нет записей</p>}
      {results.map((m) => (
        <button
          key={m.chat_id + "-" + m.id}
          onClick={() => {
            set({ modal: "" });
            select(m.chat_id);
          }}
        >
          {chats[m.chat_id]?.title} · {new Date(m.date * 1000).toLocaleString()}
        </button>
      ))}
    </>
  );
}
function Modal() {
  const modal = useApp((s) => s.modal),
    history = useApp((s) => s.history);
  if (!modal) return null;
  return (
    <div className="overlay" onMouseDown={() => set({ modal: "" })}>
      <LiquidGlassPanel
        as="section"
        className={"panel " + modal}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button className="float-right" onClick={() => set({ modal: "" })}>
          <X />
        </button>
        {modal === "timeline" ? (
          <Timeline />
        ) : modal === "export" ? (
          <Export />
        ) : modal === "keys" ? (
          <Shortcuts />
        ) : modal === "settings" ? (
          <div className="settings-scroll">
            <SettingsModal />
          </div>
        ) : modal === "style" ? (
          <InterfaceCustomizer />
        ) : modal === "calls" ? (
          <Calls />
        ) : (
          <>
            <h2>История правок</h2>
            {!history.length && <p>Нет сохранённых версий</p>}
            {history.map((m, i) => (
              <article key={i}>
                <small>{new Date(m.at * 1000).toLocaleString()}</small>
                <div>{body(m.content)}</div>
              </article>
            ))}
          </>
        )}
      </LiquidGlassPanel>
    </div>
  );
}
function Desktop() {
  useKeys();
  const enabled = useApp((s) => s.security.enabled),
    media = useApp((s) => s.mediaId);
  const find = useApp((s) => s.find);
  const viewer = useApp((s) => s.viewer),
    network = useApp((s) => s.network);
  const current = useApp((s) => s.current),
    c = useApp((s) => s.chats[s.current]),
    action = useApp((s) => s.action[s.current]),
    folder = useApp((s) => s.folder),
    me = useApp((s) => s.me),
    ghost = useApp((s) => s.settings.ghost);
  return (
    <main>
      <LiquidGlassPanel as="nav">
        {[MessageCircleMore, Users, Megaphone, Phone, Bookmark, Settings].map(
          (Icon, i) => {
            const label = [
              "Чаты",
              "Группы",
              "Каналы",
              "Звонки",
              "Избранное",
              "Настройки",
            ][i];
            return (
              <button
                key={label}
                className={folder === (i ? label : "Все") ? "active" : ""}
                onClick={() => {
                  if (i < 3)
                    set({ folder: i ? label : "Все", query: "", results: [] });
                  if (i === 3) {
                    set({ modal: "calls", results: [], query: "" });
                    td("searchMessages", {
                      query: "",
                      filter: { "@type": "searchMessagesFilterCall" },
                      limit: 50,
                      "@extra": "calls",
                    });
                  }
                  if (i === 4)
                    td("createPrivateChat", { user_id: me, "@extra": "saved" });
                  if (i === 5) set({ modal: "settings" });
                }}
              >
                <Icon />
                {label}
              </button>
            );
          },
        )}
        <ArchiveButton />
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
              <LockKeyhole />
            </button>
          )}
          <Accounts />
        </div>
      </LiquidGlassPanel>
      <ChatList />
      <section className="chat">
        <LiquidGlassPanel as="header">
          {c && (
            <>
              <Avatar chat={c} />
              <div className="truncate">
                <b>{c.title}</b>
                <p>{action || "ID " + current}</p>
              </div>
            </>
          )}
          <HeaderTools />
          <button
            className={ghost ? "primary" : ""}
            title="Режим призрака"
            onClick={() => update("ghost", !ghost)}
          >
            <Ghost />
          </button>
        </LiquidGlassPanel>
        {find && <Find key={"search-" + current} />}
        {current ? (
          <MessageList key={current} />
        ) : (
          <div className="center">
            <Send size={52} className="logo" />
            <p>Выберите чат, чтобы начать общение</p>
          </div>
        )}
      </section>
      <Modal />
      {media !== 0 && <Gallery />}
      {viewer !== 0 && <Stories key={viewer} />}
      {network && <span className="network">{network}</span>}
    </main>
  );
}
function App() {
  const locked = useApp((s) => s.security.locked);
  const switching = useApp((s) => s.switching);
  const s = useApp((x) => x.settings),
    auth = useApp((x) => x.auth),
    error = useApp((x) => x.error);
  useEffect(() => {
    boot().catch((e) => set({ error: String(e) }));
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.mode = s.performance;
    for (const [k, v] of Object.entries({
      alpha: s.glass / 100,
      refraction: s.refraction,
      blur: s.blur + "px",
      softness: s.blur / 300,
      radius: s.radius + "px",
      accent: s.accent,
      bg: s.background,
      font: s.font + "px",
      scale: s.scale / 115,
    }))
      root.style.setProperty("--" + k, String(v));
  }, [s]);
  useEffect(() => {
    invoke("glass", {
      enabled: s.performance !== "Максимум FPS",
      radius: s.blur,
    });
  }, [s.performance, s.blur]);
  return (
    <>
      <Wallpaper />
      <div
        className="bar"
        data-tauri-drag-region
        onDoubleClick={() => win.toggleMaximize()}
      >
        <button onClick={() => win.minimize()}>
          <Minus />
        </button>
        <button onClick={() => win.toggleMaximize()}>
          <Square />
        </button>
        <button onClick={() => win.close()}>
          <X />
        </button>
      </div>
      {switching !== null ? (
        <main className="center" role="status">
          Переключение на аккаунт {switching}…
        </main>
      ) : locked ? (
        <Locked />
      ) : auth === "Ready" ? (
        <Desktop />
      ) : (
        <AuthModal />
      )}
      {switching === null &&
        error &&
        (!locked ||
          error.includes("PIN") ||
          error.includes("попыток") ||
          !auth) && (
          <button className="error" onClick={() => set({ error: "" })}>
            {error}
            <X />
          </button>
        )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
