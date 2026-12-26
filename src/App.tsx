import { HistoryDiff } from "./components/HistoryDiff";
import { LiquidGlassPanel, Wallpaper } from "./glass/LiquidGlassPanel";
import { Locked, Export, Timeline } from "./components/DesktopTools";
import { Gallery } from "./components/MessageList";
import { BadgeCheck, BellOff } from "lucide-react";
import {
  HeaderTools,
  Find,
  Shortcuts,
  useKeys,
} from "./components/ConversationTools";
import { Stories } from "./components/Stories";
import { createRoot } from "react-dom/client";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { applyTheme } from "./glass/theme";
import {
  conversationStatus,
  groupKey,
  isVerified,
  muted,
} from "./components/chatPresentation";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { MessageCircleMore, Ghost, X, Minus, Square } from "lucide-react";
import {
  boot,
  set,
  update,
  useAppStore as useApp,
  select,
} from "./store/useAppStore";
import ChatList, { Avatar } from "./components/ChatList";
import MessageList from "./components/MessageList";
import AuthModal from "./components/AuthModal";
import Rail from "./workspace/Rail";
import {
  Workspace,
  WorkspaceTabs,
  WorkspaceSignals,
  FocusSettings,
} from "./workspace/WorkspaceTools";
import { useText } from "./workspace/useText";
import { lang } from "./workspace/locale";
import { qualityOf } from "./glass/palette";
import { profileActive } from "./privacy/profile";
import ProfilePanel, { openProfile } from "./components/ProfilePanel";
import { useClientLabels } from "./components/clientLabels";
import { useDialogFocus } from "./components/useDialogFocus";
import "./index.css";
import "./workspace/workspace.css";
import "./components/client-polish.css";
const InterfaceCustomizer = lazy(
  () => import("./components/InterfaceCustomizer"),
);
const SettingsHub = lazy(() => import("./workspace/SettingsHub"));
const UpdatesPanel = lazy(() => import("./components/UpdatesPanel"));
const ChatMedia = lazy(() => import("./workspace/MediaCenter"));
const CommandCenter = lazy(() => import("./workspace/CommandCenter"));
const SplitPicker = lazy(() =>
  import("./workspace/SplitPane").then((m) => ({ default: m.SplitPicker })),
);
const SplitPane = lazy(() =>
  import("./workspace/SplitPane").then((m) => ({ default: m.SplitPane })),
);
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
  const language = useApp((s) => s.settings.language);
  const modal = useApp((s) => s.modal),
    history = useApp((s) => s.history);
  const label = useClientLabels();
  const overlay = useRef<HTMLDivElement>(null);
  useDialogFocus(overlay, modal);
  if (!modal) return null;
  return (
    <div
      className={"overlay app-overlay"+(modal.startsWith("profile/")?" profile-overlay":"")}
      ref={overlay}
      onMouseDown={() => set({ modal: "" })}
    >
      <LiquidGlassPanel
        as="section"
        role="dialog"
        aria-modal="true"
        aria-label={modal.startsWith("profile/") ? label("profile") : undefined}
        className={
          "panel " + (modal.startsWith("profile/") ? "profile" : modal)
        }
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          className="float-right"
          title={label("close")}
          aria-label={label("close")}
          onClick={() => set({ modal: "" })}
        >
          <X />
        </button>
        <Suspense
          fallback={
            <p role="status">
              {language === "uk"
                ? "Завантаження…"
                : language === "en"
                  ? "Loading…"
                  : "Загрузка…"}
            </p>
          }
        >
          {modal.startsWith("profile/") ? (
            <ProfilePanel key={modal} route={modal} />
          ) : modal === "timeline" ? (
            <Timeline />
          ) : modal === "export" ? (
            <Export />
          ) : modal === "keys" ? (
            <Shortcuts />
          ) : modal === "settings" ? (
            <div className="settings-scroll">
              <SettingsHub />
            </div>
          ) : modal === "commands" ? (
            <CommandCenter />
          ) : modal === "workspace" || modal === "reminders" ? (
            <Workspace reminders={modal === "reminders"} />
          ) : modal === "focus" ? (
            <FocusSettings />
          ) : modal === "about" ? (
            <UpdatesPanel />
          ) : modal === "splitPicker" ? (
            <SplitPicker />
          ) : modal === "chatMedia" ? (
            <ChatMedia />
          ) : modal === "style" ? (
            <InterfaceCustomizer />
          ) : modal === "calls" ? (
            <Calls />
          ) : (
            <HistoryDiff history={history} />
          )}
        </Suspense>
      </LiquidGlassPanel>
    </div>
  );
}
function Desktop() {
  const t = useText(),
    opts = useApp((s) => s.settings);
  useKeys();
  const label = useClientLabels();
  const media = useApp((s) => s.mediaId);
  const splitOpen = useApp((s) => !!s.split);
  const find = useApp((s) => s.find);
  const sidebar = useApp((s) => Number(s.settings.sidebarWidth) || 326);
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
    ? (action === "печатает…" ? t("typing") : action) ||
      (network
        ? network
        : conversationStatus(c, user, now, group, opts.language))
    : "";

  return (
    <main
      className="desktop"
      onContextMenu={(e) => {
        const el = e.target instanceof Element ? e.target : null;
        // Keep native editing/selection and media menus, not the host reload/print menu.
        if (
          !el?.closest(
            "input,textarea,[contenteditable=true],audio,video,a[href]",
          ) &&
          !window.getSelection()?.toString()
        )
          e.preventDefault();
      }}
      style={
        {
          "--sidebar-width": width + "px",
          "--rail-width": (opts.railWidth || 74) + "px",
        } as CSSProperties
      }
    >
      <Rail />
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
            <button
              className="header-profile"
              title={label("profile")}
              onClick={() => openProfile("chat", c.id)}
            >
              <Avatar chat={c} interactive={false} />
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
                    action || status === t("online")
                      ? "chat-status live"
                      : "chat-status"
                  }
                >
                  {status}
                </p>
              </div>
            </button>
          )}
          {!c && <div className="header-placeholder">{t("messages")}</div>}
          <HeaderTools />
          <button
            className={profileActive(opts, now) ? "primary" : ""}
            title={t("ghost")}
            onClick={() => update("ghost", !ghost)}
          >
            <Ghost />
          </button>
        </LiquidGlassPanel>
        <WorkspaceTabs />
        <WorkspaceSignals />
        {find && <Find key={"search-" + current} />}
        {current ? (
          <MessageList key={current} />
        ) : (
          <div className="center empty-chat">
            <div className="empty-icon">
              <MessageCircleMore size={46} strokeWidth={1.5} />
            </div>
            <h2>{t("emptyTitle")}</h2>
            <p>{t("emptyHint")}</p>
          </div>
        )}
      </section>
      {splitOpen && (
        <Suspense fallback={null}>
          <SplitPane />
        </Suspense>
      )}
      <Modal />
      {media !== 0 && <Gallery />}
      {viewer !== 0 && <Stories key={viewer} />}
      {network && !current && <span className="network">{network}</span>}
    </main>
  );
}
function App() {
  const locked = useApp((s) => s.security.locked);
  const logoutPending = useApp((s) => s.logoutPending);
  const switching = useApp((s) => s.switching);
  const s = useApp((x) => x.settings),
    auth = useApp((x) => x.auth),
    error = useApp((x) => x.error);
  useEffect(() => {
    boot().catch((e) => set({ error: String(e) }));
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang(s.language);
    applyTheme(s);
  }, [s]);
  useEffect(() => {
    invoke("glass", {
      enabled: !["performance", "potato"].includes(qualityOf(s.performance)),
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
      ) : logoutPending ? (
        <main className="center" role="status">
          Завершение сессии Telegram…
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
