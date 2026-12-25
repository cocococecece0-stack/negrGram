import { LiquidGlassPanel, Wallpaper } from "./glass/LiquidGlassPanel";
import {
  Accounts,
  Locked,
  Export,
  Timeline,
  ArchiveButton,
} from "./components/DesktopTools";
import { Gallery } from "./components/MessageList";
import { LockKeyhole, BadgeCheck, BellOff } from "lucide-react";
import { protect } from "./store/useAppStore";
import {
  HeaderTools,
  Find,
  Shortcuts,
  useKeys,
} from "./components/ConversationTools";
import { Stories } from "./components/Stories";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { applyTheme } from "./glass/theme";
import {
  conversationStatus,
  unreadChats,
  groupKey,
  isVerified,
  muted,
} from "./components/chatPresentation";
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
  const chats = useApp((s) => s.chats),
    folders = useApp((s) => s.folders),
    sidebar = useApp((s) => Number(s.settings.sidebarWidth) || 326);
  const [width, resize] = useState(sidebar);
  const drag = useRef<{ start: number; width: number } | null>(null);
  const constrain = (value: number) =>
    Math.max(224, Math.min(480, window.innerWidth - 390, value));
  useEffect(() => {
    resize(constrain(sidebar));
  }, [sidebar]);
  useEffect(() => {
    const adjust = () => resize((value) => constrain(value));
    window.addEventListener("resize", adjust);
    return () => window.removeEventListener("resize", adjust);
  }, []);

  const viewer = useApp((s) => s.viewer),
    network = useApp((s) => s.network);
  const current = useApp((s) => s.current),
    c = useApp((s) => s.chats[s.current]),
    action = useApp((s) => s.action[s.current]),
    folder = useApp((s) => s.folder),
    me = useApp((s) => s.me),
    ghost = useApp((s) => s.settings.ghost);
  const user = useApp((s) => s.userDetails[c?.type?.user_id]),
    group = useApp((s) => s.groupDetails[groupKey(c)]),
    mutedChat = useApp((s) => !!c && muted(c, s.notificationScopes));
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const status = c
    ? action || (network ? network : conversationStatus(c, user, now, group))
    : "";

  return (
    <main
      className="desktop"
      style={{ "--sidebar-width": width + "px" } as CSSProperties}
    >
      <LiquidGlassPanel as="nav" className="rail" aria-label="Разделы">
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
            const count =
              i < 3
                ? unreadChats(
                    Object.values(chats),
                    i === 0 ? "Все" : label,
                    folders,
                  )
                : 0;
            return (
              <button
                key={label}
                title={label}
                aria-pressed={
                  i < 3 ? folder === (i ? label : "Все") : undefined
                }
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
                <span className="rail-icon">
                  <Icon size={22} />
                  {count > 0 && (
                    <span className="rail-badge">
                      {Math.min(count, 99)}
                      {count > 99 ? "+" : ""}
                    </span>
                  )}
                </span>
                <span>{label}</span>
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
      <div
        className="sidebar-resizer"
        role="separator"
        aria-label="Ширина списка чатов"
        aria-orientation="vertical"
        aria-valuemin={224}
        aria-valuemax={480}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { start: e.clientX, width };
        }}
        onPointerMove={(e) => {
          if (drag.current)
            resize(
              constrain(drag.current.width + e.clientX - drag.current.start),
            );
        }}
        onPointerUp={(e) => {
          if (!drag.current) return;
          const w = constrain(
            drag.current.width + e.clientX - drag.current.start,
          );
          drag.current = null;
          resize(w);
          update("sidebarWidth", w);
        }}
        onPointerCancel={() => {
          drag.current = null;
          resize(constrain(sidebar));
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onDoubleClick={() => {
          const w = constrain(326);
          resize(w);
          update("sidebarWidth", w);
        }}
        onKeyDown={(e) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
            return;
          e.preventDefault();
          const w = constrain(
            e.key === "Home"
              ? 224
              : e.key === "End"
                ? 480
                : width + (e.key === "ArrowLeft" ? -16 : 16),
          );
          resize(w);
          update("sidebarWidth", w);
        }}
      />
      <section className="chat">
        <LiquidGlassPanel as="header">
          {c && (
            <>
              <Avatar chat={c} />
              <div className="truncate">
                <div className="header-title">
                  <b className="truncate">{c.title}</b>
                  {isVerified(user || group) && (
                    <BadgeCheck
                      size={17}
                      className="verified"
                      aria-label="Подтверждённый аккаунт"
                    />
                  )}
                  {mutedChat && (
                    <BellOff
                      size={15}
                      className="muted-icon"
                      aria-label="Без уведомлений"
                    />
                  )}
                </div>
                <p
                  className={
                    action || status === "в сети"
                      ? "chat-status live"
                      : "chat-status"
                  }
                >
                  {status}
                </p>
              </div>
            </>
          )}
          {!c && <div className="header-placeholder">Сообщения</div>}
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
          <div className="center empty-chat">
            <div className="empty-icon">
              <MessageCircleMore size={46} strokeWidth={1.5} />
            </div>
            <h2>Ваши сообщения</h2>
            <p>Выберите чат в списке, чтобы начать общение</p>
          </div>
        )}
      </section>
      <Modal />
      {media !== 0 && <Gallery />}
      {viewer !== 0 && <Stories key={viewer} />}
      {network && !current && <span className="network">{network}</span>}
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
    applyTheme(s);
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
