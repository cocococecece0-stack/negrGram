import { useEffect, useState } from "react";
import {
  BellRing,
  LockKeyhole,
  Focus,
  Plus,
  Trash2,
  X,
  FileText,
  Image,
  StickyNote,
  PanelTop,
  ArrowRight,
} from "lucide-react";
import {
  body,
  draft,
  get,
  jump,
  select,
  set,
  td,
  update,
  useAppStore,
} from "../store/useAppStore";
import {
  ids,
  toggleId,
  dueEntries,
  reorderIds,
  visibleChat,
  ranked,
  type Entry,
  type EntryKind,
} from "./model";
import { useText } from "./useText";

export function FocusSettings() {
  const t = useText(),
    settings = useAppStore((s) => s.settings),
    chats = useAppStore((s) => s.chats),
    [q, filter] = useState("");
  const allowed = ids(settings.focusAllowed);
  return (
    <section className="workspace-block">
      <h2>
        <Focus />
        {t("focus")}
      </h2>
      <p>{t("focusHint")}</p>
      <label>
        {t("focus")}
        <input
          type="checkbox"
          role="switch"
          checked={!!settings.focusMode}
          onChange={(e) => update("focusMode", e.target.checked)}
        />
      </label>
      <h3>
        {t("allowFocus")} · {allowed.length}
      </h3>
      <input
        className="w-full"
        aria-label={t("filter")}
        placeholder={t("filter")}
        value={q}
        onChange={(e) => filter(e.target.value)}
      />
      <div className="focus-list">
        {ranked(
          Object.values(chats)
            .filter((c) => c.title)
            .sort(
              (a, b) =>
                Number(allowed.includes(b.id)) - Number(allowed.includes(a.id)),
            ),
          q,
          (c) => c.title,
          60,
        ).map((c) => (
          <label key={c.id}>
            {c.title}
            <input
              type="checkbox"
              checked={allowed.includes(c.id)}
              disabled={!allowed.includes(c.id) && allowed.length >= 100}
              onChange={() => update("focusAllowed", toggleId(allowed, c.id))}
            />
          </label>
        ))}
      </div>
    </section>
  );
}
export function WorkspaceTabs() {
  const t = useText(),
    tabs = useAppStore((s) => s.settings.workspaceTabs),
    chats = useAppStore((s) => s.chats),
    current = useAppStore((s) => s.current);
  const focus = useAppStore((s) => s.settings.focusMode),
    allowed = ids(useAppStore((s) => s.settings.focusAllowed));
  const open = ids(tabs).filter(
    (id) => chats[id]?.title && visibleChat(id, focus, allowed),
  );
  if (!open.length) return null;
  return (
    <nav className="workspace-tabs" aria-label={t("tabs")}>
      {open.map((id) => (
        <div
          key={id}
          className={id === current ? "selected" : ""}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("application/x-negrgram-tab", String(id));
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("application/x-negrgram-tab"))
              e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            const from = Number(
              e.dataTransfer.getData("application/x-negrgram-tab"),
            );
            if (open.includes(from))
              update("workspaceTabs", reorderIds(tabs, from, id));
          }}
        >
          <button
            onClick={() => {
              if (id !== current) select(id);
            }}
          >
            {chats[id].title}
          </button>
          <button
            aria-label={t("tabClose") + " · " + chats[id].title}
            onClick={() => update("workspaceTabs", toggleId(tabs, id))}
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </nav>
  );
}
export function WorkspaceSignals() {
  const t = useText(),
    entries = useAppStore((s) => s.workspaceEntries),
    vault = useAppStore((s) => s.vault),
    blocked = useAppStore((s) => s.settings.focusMode),
    [now, tick] = useState(Date.now);
  useEffect(() => {
    if (vault) td("workspaceVault", { op: "list" });
  }, [vault]);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const due = dueEntries(entries, now);
  return due.length && !blocked ? (
    <button
      className="reminder-signal"
      aria-live="polite"
      onClick={() => set({ modal: "reminders" })}
    >
      <BellRing size={15} />
      {t("due")} · {due.length}
    </button>
  ) : null;
}
export function Workspace({ reminders = false }: { reminders?: boolean }) {
  const t = useText(),
    current = useAppStore((s) => s.current),
    chats = useAppStore((s) => s.chats),
    entries = useAppStore((s) => s.workspaceEntries),
    vault = useAppStore((s) => s.vault),
    tabs = useAppStore((s) => s.settings.workspaceTabs);
  const [kind, type] = useState<EntryKind>(
      reminders ? "reminder" : current ? "note" : "template",
    ),
    [text, write] = useState(""),
    [date, when] = useState(""),
    [edit, setEdit] = useState<string | null>(null);
  const needsChat = kind === "note" || kind === "tag";
  const items = entries
    .filter((e) => e.kind === kind && (!needsChat || e.chat === current))
    .sort((a, b) => (kind === "reminder" ? a.due - b.due : 0));
  const due = Date.parse(date),
    canSave =
      !!vault &&
      !!text.trim() &&
      (kind !== "reminder" || (Number.isFinite(due) && due > Date.now())) &&
      (!needsChat || !!current);
  const reset = () => {
    write("");
    when("");
    setEdit(null);
  };
  const editEntry = (entry: Entry) => {
    setEdit(entry.key);
    write(entry.text);
    if (entry.due) {
      const local = new Date(entry.due);
      when(
        new Date(local.getTime() - local.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16),
      );
    }
  };
  // Preserve the editor until the authoritative encrypted snapshot confirms the write.
  const [pending, setPending] = useState<{
    key: string;
    text: string;
    due: number;
  } | null>(null);
  useEffect(() => {
    if (
      pending &&
      entries.some(
        (e) =>
          e.key === pending.key &&
          e.text === pending.text &&
          e.due === pending.due,
      )
    ) {
      setPending(null);
      reset();
    }
  }, [entries, pending]);
  return (
    <section className="workspace-block">
      <h2>
        <StickyNote />
        {t("workspace")}
      </h2>
      {current !== 0 && (
        <div className="ws-context">
          <span>{chats[current]?.title}</span>
          <button
            aria-pressed={ids(tabs).includes(current)}
            onClick={() => update("workspaceTabs", toggleId(tabs, current))}
          >
            <PanelTop size={16} />
            {t(ids(tabs).includes(current) ? "tabClose" : "tabAdd")}
          </button>
        </div>
      )}
      <div className="ws-kind">
        {(["note", "tag", "template", "reminder"] as const).map((k) => (
          <button
            key={k}
            aria-pressed={kind === k}
            onClick={() => {
              type(k);
              reset();
              setPending(null);
            }}
          >
            {t(k)}
          </button>
        ))}
      </div>
      <p className="ws-caption">
        <LockKeyhole size={13} />
        {t(vault ? "vault" : "noVault")}
      </p>
      {needsChat && !current ? (
        <p>{t("chooseChat")}</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!canSave) return;
            const key = edit || pending?.key || crypto.randomUUID(),
              content = text.trim(),
              at = kind === "reminder" ? due : 0;
            setPending({ key, text: content, due: at });
            void td("workspaceVault", {
              op: "put",
              key,
              entry: {
                kind,
                chat: kind === "template" ? 0 : current,
                text: content,
                due: at,
              },
            });
          }}
        >
          <textarea
            aria-label={t("content")}
            placeholder={t(kind)}
            value={text}
            rows={kind === "tag" ? 1 : 3}
            maxLength={kind === "tag" ? 36 : 2048}
            onChange={(e) => write(e.target.value)}
          />
          {kind === "reminder" && (
            <label>
              {t("when")}
              <input
                type="datetime-local"
                value={date}
                required
                onChange={(e) => when(e.target.value)}
              />
            </label>
          )}
          <button className="primary" disabled={!canSave} type="submit">
            <Plus size={16} />
            {t("add")}
          </button>
        </form>
      )}
      <div className="workspace-entries">
        {items.length === 0 && <p>{t("nothing")}</p>}
        {items.map((e) => (
          <article key={e.key}>
            <button className="entry-text" onClick={() => editEntry(e)}>
              {e.text}
            </button>
            {e.due > 0 && (
              <time dateTime={new Date(e.due).toISOString()}>
                {new Date(e.due).toLocaleString()}
              </time>
            )}
            {e.kind === "template" && !!current && (
              <button
                title={t("insert")}
                onClick={() => {
                  const old = get().drafts[current];
                  draft(current, (old ? old + "\n" : "") + e.text);
                  set({ modal: "" });
                }}
              >
                <FileText size={16} />
              </button>
            )}
            {e.kind === "reminder" && e.chat !== 0 && chats[e.chat] && (
              <button
                title={t("open")}
                onClick={() => {
                  set({ modal: "" });
                  if (get().current !== e.chat) select(e.chat);
                }}
              >
                <ArrowRight size={16} />
              </button>
            )}
            <button
              title={t("remove")}
              onClick={() => td("workspaceVault", { op: "remove", key: e.key })}
            >
              <Trash2 size={16} />
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
