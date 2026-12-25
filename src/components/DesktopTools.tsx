import { StartupSetting } from "../security/StartupSetting";
import { useText } from "../workspace/useText";
import { invoke } from "@tauri-apps/api/core";
import { sessionOf, sameSession } from "../store/session";
import { useEffect, useState } from "react";
import {
  Archive,
  ArrowRight,
  LockKeyhole,
  ShieldCheck,
  Trash2,
  History,
  Download,
} from "lucide-react";
import {
  body,
  protect,
  switchAccount,
  logoutProfile,
  td,
  select,
  set,
  useAppStore as useApp,
  transfer,
  exportChat,
} from "../store/useAppStore";
export function Accounts() {
  const slot = useApp((s) => s.security.slot);
  return (
    <div className="accounts">
      {[1, 2, 3].map((n) => (
        <button
          key={n}
          title={"Аккаунт " + n}
          aria-pressed={slot === n}
          disabled={slot === n}
          onClick={() => switchAccount(n)}
        >
          {n}
        </button>
      ))}
    </div>
  );
}
export function Locked() {
  const labels = useText();
  const ready = useApp((s) => s.security.enabled);
  return (
    <main className="center">
      <form
        className="panel auth"
        onSubmit={(e) => {
          e.preventDefault();
          const pin = String(new FormData(e.currentTarget).get("pin") || "");
          e.currentTarget.reset();
          protect("unlock", pin);
        }}
      >
        <LockKeyhole className="logo" size={48} />
        <h1>negrGram</h1>
        {ready === false && (
          <>
            <p>{labels("shieldOnly")}</p>
            <button className="primary">{labels("resumeApp")}</button>
          </>
        )}
        {ready && (
          <>
            <p>Введите локальный PIN</p>
            <input
              name="pin"
              inputMode="numeric"
              type="password"
              maxLength={12}
              autoFocus
              required
              placeholder="PIN"
            />
            <button className="primary">Разблокировать</button>
          </>
        )}
      </form>
    </main>
  );
}
export function SecuritySettings() {
  const labels = useText();
  const s = useApp((x) => x.security);
  const settings = useApp((x) => x.settings);
  return (
    <>
      <h2>Защита приложения</h2>
      <form
        className="security-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            d = new FormData(form),
            pin = String(d.get("newPin"));
          if (
            await protect(
              "change",
              String(d.get("old") || ""),
              pin,
              Number(d.get("minutes")),
            )
          ) {
            form.reset();
            set({ error: pin ? "PIN сохранён" : "PIN отключён" });
          }
        }}
      >
        {s.enabled && (
          <input
            required
            type="password"
            inputMode="numeric"
            name="old"
            placeholder="Текущий PIN"
          />
        )}
        <input
          required={!s.enabled}
          pattern="[0-9]{6,12}"
          type="password"
          inputMode="numeric"
          name="newPin"
          placeholder="Новый PIN · 6–12 цифр"
        />
        <label>
          Автоблокировка
          <select name="minutes" defaultValue={s.minutes}>
            {[1, 5, 15, 30, 60].map((n) => (
              <option key={n} value={n}>
                {n} мин
              </option>
            ))}
          </select>
        </label>
        {s.enabled && <p>Для отключения оставьте новый PIN пустым.</p>}
        <button className="primary">Сохранить PIN</button>
      </form>
      <StartupSetting />
      <h2>{labels("sessionTitle")}</h2>
      <button type="button" onClick={logoutProfile}>
        {labels("signOut")} · {s.slot}
      </button>
      <p>{labels("signOutHint")}</p>
      <h2>Настройки профиля</h2>
      <div className="flex gap-2">
        <button onClick={() => transfer("settings", settings)}>
          Экспорт JSON
        </button>
        <button onClick={() => transfer("import")}>Импорт JSON</button>
      </div>
    </>
  );
}
export function Export() {
  const busy = useApp((s) => s.busy);
  return (
    <>
      <Download />
      <h2>Экспорт переписки</h2>
      <p>
        Текст и подписи из доступной истории Telegram. Файл сохраняется без
        шифрования.
      </p>
      <div className="flex gap-2 mt-4">
        {["json", "txt", "md", "html"].map((fmt) => (
          <button
            className="primary"
            key={fmt}
            disabled={busy}
            onClick={() => exportChat(fmt)}
          >
            {fmt === "md" ? "Markdown" : fmt.toUpperCase()}
          </button>
        ))}
      </div>
      {busy && <p>Загрузка истории…</p>}
    </>
  );
}
export function ArchiveButton() {
  return (
    <button onClick={() => set({ modal: "timeline" })}>
      <Archive />
      Архив
    </button>
  );
}
export function Timeline() {
  const localize = useText(),
    language = useApp((s) => s.settings.language) || "ru";
  const chats = useApp((s) => s.chats),
    vault = useApp((s) => s.vault),
    rows = useApp((s) => s.timeline);
  const [exporting, setExporting] = useState(false);
  const [query, search] = useState(""),
    [chat, filter] = useState(""),
    [event, type] = useState(""),
    [offset, page] = useState(0);
  useEffect(() => {
    const token = crypto.randomUUID();
    set({ archiveToken: token, timeline: [] });
    const timer = setTimeout(
      () =>
        td("timeline", { token, chat_id: Number(chat), query, event, offset }),
      200,
    );
    return () => clearTimeout(timer);
  }, [query, chat, event, offset]);
  return (
    <>
      <h2>{localize("aTimeline")}</h2>
      <p className="flex items-center gap-2">
        <ShieldCheck size={16} />
        {vault ? localize("aEncryptedLocal") : localize("aUnavailable")}
      </p>
      <div className="filters">
        <input
          autoFocus
          placeholder={localize("aSearch")}
          value={query}
          onChange={(e) => {
            search(e.target.value);
            page(0);
          }}
        />
        <select
          aria-label={localize("aChat")}
          value={chat}
          onChange={(e) => {
            filter(e.target.value);
            page(0);
          }}
        >
          <option value="">{localize("aAllChats")}</option>
          {Object.values(chats).map((c) => (
            <option key={c.id} value={c.id}>
              {c.title || c.id}
            </option>
          ))}
        </select>
        <select
          aria-label={localize("aEvent")}
          value={event}
          onChange={(e) => {
            type(e.target.value);
            page(0);
          }}
        >
          <option value="">{localize("aAllEvents")}</option>
          <option value="deleted">{localize("aDelLabel")}</option>
          <option value="edited">{localize("aEditLabel")}</option>
        </select>
      </div>
      <details>
        <summary>{localize("aExport")}</summary>
        <p>{localize("aExportHint")}</p>
        <div className="flex gap-2">
          {["json", "html", "txt"].map((format) => (
            <button
              key={format}
              disabled={!vault || exporting}
              onClick={async () => {
                const session = sessionOf(useApp.getState().security);
                if (!session) return;
                const active = () =>
                  sameSession(session, sessionOf(useApp.getState().security)) &&
                  !useApp.getState().security.locked &&
                  useApp.getState().switching === null;
                setExporting(true);
                try {
                  const count = await invoke<number | null>("export_archive", {
                    session,
                    format,
                    filter: { chat_id: Number(chat), event, query },
                  });
                  if (count !== null && active())
                    set({ error: localize("aExportSuccess") + count });
                } catch (e) {
                  if (active()) set({ error: String(e) });
                } finally {
                  setExporting(false);
                }
              }}
            >
              {format.toUpperCase()}
            </button>
          ))}
        </div>
      </details>
      <div className="archive-list">
        {!rows.length && <p>{localize("aEmpty")}</p>}
        {rows.slice(0, 50).map((m, i) => (
          <button
            className="record"
            key={i}
            title={localize("aGo")}
            onClick={() => {
              set({ modal: "" });
              if (!chats[m.chat_id]) td("getChat", { chat_id: m.chat_id });
              select(m.chat_id);
            }}
          >
            {m.event === "deleted" ? (
              <Trash2 color="#ffadae" />
            ) : (
              <History color="#97deff" />
            )}
            <div>
              <b>{chats[m.chat_id]?.title || m.chat_id}</b>
              <small>
                {m.event === "deleted"
                  ? localize("aDelLabel")
                  : localize("aPreEdit")}{" "}
                · {new Date(m.at * 1000).toLocaleString(language)}
              </small>
              <div>{body(m.content)}</div>
            </div>
            <ArrowRight />
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between mt-4">
        <button
          className="danger"
          disabled={!vault}
          onClick={() => {
            if (confirm(localize("aPurgeConfirm"))) {
              td("clear");
              page(0);
            }
          }}
        >
          {localize("aPurge")}
        </button>
        {offset > 0 && (
          <button onClick={() => page(offset - 50)}>{localize("aBack")}</button>
        )}
        {rows.length > 50 && (
          <button onClick={() => page(offset + 50)}>{localize("aNext")}</button>
        )}
      </div>
    </>
  );
}
