import { useState, type ReactNode } from "react";
import { Search, ArrowUpRight, SlidersHorizontal } from "lucide-react";
import { set, update, useAppStore } from "../store/useAppStore";
import {
  PrivacySettings,
  ArchiveSettings,
  NotificationSettings,
} from "../components/PrivacyArchiveSettings";
import { ProxySettingsButton } from "../features/proxy/ProxySettings";
import { SecuritySettings, Accounts } from "../components/DesktopTools";
import { openProfile } from "../components/ProfilePanel";
import { useClientLabels } from "../components/clientLabels";
import { useText } from "./useText";
import { normalized } from "./model";
import type { TextKey } from "./locale";
export default function SettingsHub() {
  const t = useText(),
    s = useAppStore((x) => x.settings),
    [q, find] = useState("");
  const search = normalized(q);
  const label = useClientLabels();
  const visit = (modal: string, key: TextKey) => (
    <button className="ws-section-link" onClick={() => set({ modal })}>
      {t(key)}
      <ArrowUpRight size={15} />
    </button>
  );
  const groups: {
    key: TextKey;
    words: string;
    content: ReactNode;
    open?: boolean;
  }[] = [
    {
      key: "studio",
      words:
        "wallpaper color accent blur glass font fps animations motion тема обои цвет шрифт стиль размытие анимации продуктивність шпалери",
      content: visit("style", "studio"),
    },
    {
      key: "workspace",
      words:
        "notes reminders templates tags вкладки заметки напоминания метки шаблоны теги нагадування",
      content: visit("workspace", "workspace"),
    },
    {
      key: "focus",
      words: "focus mode notifications уведомления исключения фокус сповіщення",
      content: visit("focus", "focus"),
    },
    {
      key: "rail",
      words: "position sidebar sizing панель расположение розмір панелі",
      content: (
        <>
          <label>
            {t("hideRail")}
            <input
              type="checkbox"
              checked={!!s.railHidden}
              onChange={(e) => update("railHidden", e.target.checked)}
            />
          </label>
          <label>
            {t("railRight")}
            <input
              type="checkbox"
              checked={s.railSide === "right"}
              onChange={(e) =>
                update("railSide", e.target.checked ? "right" : "left")
              }
            />
          </label>
          <label>
            {t("railWidth")}
            <input
              type="range"
              min={54}
              max={92}
              defaultValue={s.railWidth || 74}
              onChange={(e) => update("railWidth", Number(e.target.value))}
            />
          </label>
        </>
      ),
    },
    {
      key: "language",
      words: "язык мова language english русский українська",
      content: (
        <label>
          {t("language")}
          <select
            aria-label={t("language")}
            value={s.language || "ru"}
            onChange={(e) => update("language", e.target.value)}
          >
            <option value="ru">Русский</option>
            <option value="uk">Українська</option>
            <option value="en">English</option>
          </select>
        </label>
      ),
    },
    {
      key: "proxySettings",
      words:
        "прокси проксі сеть мережа подключение соединение connection network proxy MTProto SOCKS5",
      content: <ProxySettingsButton />,
    },
    {
      key: "account",
      words: "profiles профили аккаунты облікові записи сессии",
      content: (
        <>
          <button className="ws-section-link" onClick={() => openProfile("me")}>
            {label("me")}
            <ArrowUpRight size={15} />
          </button>
          <Accounts />
        </>
      ),
    },
    {
      key: "shortcuts",
      words: "panic lock скрыть клавиши сочетания блокировка приховати",
      content: (
        <>
          {visit("keys", "shortcuts")}
          <label>
            {t("panicKey")}
            <select
              value={s.panicKey === "KeyP" ? "KeyP" : "KeyL"}
              onChange={(e) => update("panicKey", e.target.value)}
            >
              <option value="KeyL">Ctrl / ⌘ ⇧ L</option>
              <option value="KeyP">Ctrl / ⌘ ⇧ P</option>
            </select>
          </label>
        </>
      ),
    },
    {
      key: "about",
      words:
        "update sha256 installer version обновления версия инсталлятор версія",
      content: visit("about", "about"),
    },
    {
      key: "pNotifications",
      words: "уведомления звук сповіщення звук notification sound alerts",
      content: <NotificationSettings />,
    },
    {
      key: "ghost",
      words:
        "privacy ghost mode stealth previews schedule призрак расписание конфиденциальность превью приватність",
      content: <PrivacySettings />,
      open: true,
    },
    {
      key: "archive",
      words:
        "archive anti-delete anti-edit quota retention encrypted deleted history исключения архив память удалённые правки дані видалені",
      content: <ArchiveSettings />,
    },
    {
      key: "privacy",
      words:
        "security pin lock timeout import export json защита пин экспорт импорт безопасность автоблокировка безпека",
      content: <SecuritySettings />,
      open: true,
    },
  ];
  const filtered = groups.filter(
    (g) => !search || normalized(t(g.key) + " " + g.words).includes(search),
  );
  return (
    <section className="workspace-block ws-settings">
      <h2>
        <SlidersHorizontal />
        {t("settings")}
      </h2>
      <div className="search">
        <Search size={16} />
        <input
          placeholder={t("searchSettings")}
          aria-label={t("searchSettings")}
          value={q}
          onChange={(e) => find(e.target.value)}
        />
      </div>
      {filtered.length === 0 && <p>{t("empty")}</p>}
      {filtered.map((g) => (
        <details key={g.key + String(!!search)} open={search ? true : g.open}>
          <summary>{t(g.key)}</summary>
          <div>{g.content}</div>
        </details>
      ))}
    </section>
  );
}
