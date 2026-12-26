import { conversationPreview } from "./preview";
import { useMessageText } from "./useMessageText";
import { ephemeral } from "./presentationPolicy";
import { useEffect, useRef, useState } from "react";
import {
  Check,
  Forward,
  Info,
  ListChecks,
  Quote,
  SmilePlus,
  X,
} from "lucide-react";
import {
  body,
  get,
  set,
  td,
  useAppStore as useApp,
  type TD,
} from "../../store/useAppStore";
import {
  action,
  available,
  canForward,
  forward,
  live,
  sensitive,
  toggleReaction,
} from "./actions";
import { quoteAt } from "./text";
import { photoFile } from "../../store/mediaFiles";
import "./messages.css";

export type Tool = {
  type: "menu" | "forward" | "inspect" | "quote" | "react";
  ids: number[];
};
type Props = {
  tool: Tool;
  close: () => void;
  change: (t: Tool) => void;
  choose: (id: number) => void;
  clear: () => void;
};
export function MessageTools({ tool, close, change, choose, clear }: Props) {
  const mt = useMessageText();
  const language = useApp((s) => s.settings.language || "ru");
  const titles = {
    menu: mt("Действия с сообщением"),
    forward: mt("Переслать сообщения"),
    inspect: mt("Информация о сообщении"),
    quote: mt("Цитировать фрагмент"),
    react: mt("Реакция на сообщение"),
  };

  const dialog = useRef<HTMLDialogElement>(null);
  const quoteSource = useRef<HTMLTextAreaElement>(null);
  const current = useApp((s) => s.current),
    chat = useApp((s) => s.chats[current]),
    chats = useApp((s) => s.chats);
  const messages = useApp((s) => s.messages),
    m = messages.find((m) => m.id === tool.ids[0]);
  const src = m?.content?.text || m?.content?.caption,
    [range, selectRange] = useState<[number, number]>([0, 0]),
    [query, search] = useState(""),
    [target, dest] = useState(0),
    [emoji, showEmoji] = useState<string[] | null>(null),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    inFlight = useRef(false);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);
  // A useful default means quoting does not depend on the WebView dispatching
  // a synthetic select event from a read-only textarea. Manual selections are
  // still live, including keyboard, mouse and accessibility selection changes.
  useEffect(() => {
    if (tool.type !== "quote" || !src?.text || !quoteSource.current) return;
    const el = quoteSource.current;
    let end = Math.min(src.text.length, 1024);
    if (/[\uD800-\uDBFF]$/.test(src.text.slice(0, end))) end--;
    el.focus({ preventScroll: true });
    el.setSelectionRange(0, end);
    selectRange([0, end]);
    const sync = () => {
      const start = el.selectionStart, finish = el.selectionEnd;
      selectRange(prev => prev[0] === start && prev[1] === finish ? prev : [start, finish]);
    };
    el.addEventListener("selectionchange", sync);
    document.addEventListener("selectionchange", sync);
    return () => {
      el.removeEventListener("selectionchange", sync);
      document.removeEventListener("selectionchange", sync);
    };
  }, [tool.type, m?.id, src?.text]);
  const valid = !!m && !ephemeral(m);
  useEffect(() => {
    if (!valid) closeRef.current();
  }, [valid]);
  useEffect(() => {
    if (tool.type !== "react" || !m) return;
    let active = true;
    action(m, "getMessageAvailableReactions", { row_size: 8 })
      .then((r) => {
        if (active) showEmoji(available(r));
      })
      .catch((e) => {
        if (active) fail(String(e));
      });
    return () => {
      active = false;
    };
  }, [tool.type, m?.id, current]);
  async function run(fn: () => Promise<unknown>, after: () => void = close) {
    if (inFlight.current) return;
    inFlight.current = true;
    wait(true);
    fail("");
    try {
      await fn();
      after();
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
      inFlight.current = false;
    }
  }
  if (!m || !valid) return null;
  const forwardable = tool.ids.every((id) => {
    const n = messages.find((v) => v.id === id);
    return n && canForward(n, chat);
  });
  const opted = tool.ids.length;
  const when = (n: unknown) =>
    typeof n === "number" && n > 0
      ? new Date(n * 1000).toLocaleString(
          ["en", "uk"].includes(language) ? language : "ru",
        )
      : "—";
  const f =
    photoFile(m.content?.photo, true) ||
    m.content.video?.video ||
    m.content.audio?.audio ||
    m.content.sticker?.sticker ||
    m.content.animation?.animation ||
    m.content.document?.document ||
    m.content.voice_note?.voice ||
    m.content.video_note?.video;
  return (
    <dialog
      className="message-tools"
      ref={dialog}
      aria-labelledby="msg-tool-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!inFlight.current) close();
      }}
    >
      <div className="msg-tools-heading">
        <h2 id="msg-tool-title">{titles[tool.type]}</h2>
        <button title={mt("Закрыть")} onClick={close} disabled={busy}>
          <X size={17} />
        </button>
      </div>
      {tool.type === "menu" && (
        <div className="msg-tool-actions">
          {live(m) && (
            <button onClick={() => change({ type: "react", ids: [m.id] })}>
              <SmilePlus />
              {mt("Реакции")}
            </button>
          )}
          {src && live(m) && !sensitive(m, chat) && (
            <button onClick={() => change({ type: "quote", ids: [m.id] })}>
              <Quote />
              {mt("Цитировать фрагмент")}
            </button>
          )}
          {forwardable && (
            <button onClick={() => change({ type: "forward", ids: [m.id] })}>
              <Forward />
              {mt("Переслать")}
            </button>
          )}
          <button
            onClick={() => {
              choose(m.id);
              close();
            }}
          >
            <ListChecks />
            {mt("Выбрать сообщение")}
          </button>
          <button onClick={() => change({ type: "inspect", ids: [m.id] })}>
            <Info />
            {mt("Информация о сообщении")}
          </button>
        </div>
      )}
      {tool.type === "react" && (
        <div className="msg-emoji-grid">
          {emoji === null && !error && (
            <small>{mt("Запрос реакций у Telegram…")}</small>
          )}
          {emoji?.length === 0 && (
            <p>{mt("Для этого сообщения нет доступных обычных реакций.")}</p>
          )}
          {emoji?.map((e) => (
            <button
              key={e}
              aria-label={mt("Реакция") + " " + e}
              disabled={busy}
              onClick={() => run(() => toggleReaction(m, e))}
            >
              {e}
            </button>
          ))}
        </div>
      )}
      {tool.type === "quote" && src && (
        <>
          <label htmlFor="quote-source">
            {mt("Выделите фрагмент (до 1024 знаков)")}
          </label>
          <textarea
            id="quote-source"
            ref={quoteSource}
            readOnly
            value={src.text}
            onSelect={(e) => selectRange([e.currentTarget.selectionStart, e.currentTarget.selectionEnd])}
            onPointerUp={(e) => selectRange([e.currentTarget.selectionStart, e.currentTarget.selectionEnd])}
            onKeyUp={(e) => selectRange([e.currentTarget.selectionStart, e.currentTarget.selectionEnd])}
          />
          <button
            className="msg-confirm"
            disabled={!quoteAt(src, ...range)}
            onClick={() => {
              const el = quoteSource.current;
              const quote = quoteAt(src, ...(el ? [el.selectionStart, el.selectionEnd] as [number, number] : range));
              if (!quote || get().editing?.token) return;
              set({
                reply: { ...m, composerQuote: quote },
                editing: undefined,
              });
              close();
            }}
          >
            <Quote size={16} />
            {mt("Ответить с цитатой")}
          </button>
        </>
      )}
      {tool.type === "inspect" && (
        <>
          <dl>
            {[
              [mt("ID сообщения"), m.id],
              [mt("ID чата"), m.chat_id],
              [mt("Отправлено"), when(m.date)],
              ...(m.edit_date ? [[mt("Изменено"), when(m.edit_date)]] : []),
              ...(m.deleted_at
                ? [[mt("Удаление обнаружено"), when(m.deleted_at)]]
                : []),
              [mt("Тип"), m.content["@type"]],
              ...(f
                ? [
                    [
                      mt("Размер файла"),
                      String(f.size || f.expected_size || 0) + " " + mt("Б"),
                    ],
                  ]
                : []),
              ...(m.media_album_id && m.media_album_id !== "0"
                ? [[mt("Медиаальбом"), String(m.media_album_id)]]
                : []),
              ...(m.interaction_info?.view_count
                ? [[mt("Просмотры"), m.interaction_info.view_count]]
                : []),
            ].map(([label, v]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {!!m.edit_date && !sensitive(m, chat) && (
            <button
              className="msg-confirm"
              onClick={() => {
                td("history", { chat_id: m.chat_id, message_id: m.id });
                close();
              }}
            >
              {mt("История локальных правок")}
            </button>
          )}
        </>
      )}
      {tool.type === "forward" && (
        <>
          <p className="msg-preview">
            {opted === 1
              ? conversationPreview(m.content, mt)
              : mt("Выбрано сообщений:") + " " + opted}
          </p>
          <label htmlFor="forward-query">{mt("Кому переслать")}</label>
          <input
            id="forward-query"
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder={mt("Найти среди загруженных чатов")}
          />
          <div className="msg-destinations">
            {Object.values(chats)
              .filter(
                (c: TD) =>
                  c?.title &&
                  c.type?.["@type"] !== "chatTypeSecret" &&
                  c.title
                    .toLocaleLowerCase()
                    .includes(query.toLocaleLowerCase()),
              )
              .sort((a, b) => a.title.localeCompare(b.title))
              .map((c) => (
                <button
                  key={c.id}
                  disabled={busy}
                  aria-pressed={target === c.id}
                  onClick={() => dest(c.id)}
                >
                  {c.title}
                  {target === c.id && <Check size={15} />}
                </button>
              ))}
          </div>
          <button
            className="msg-confirm"
            disabled={!target || !forwardable || busy}
            onClick={() =>
              run(
                () => forward(current, tool.ids, target),
                () => {
                  clear();
                  close();
                },
              )
            }
          >
            <Forward size={16} />
            {busy
              ? mt("Отправка…")
              : mt("Переслать") +
                (target ? " " + mt("в «") + chats[target]?.title + "»" : "")}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
