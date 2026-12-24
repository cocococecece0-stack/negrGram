import { LiquidGlassPanel } from "../glass/LiquidGlassPanel";
import { GoDown } from "./ConversationTools";
import { invoke } from "@tauri-apps/api/core";
import { Voice, Player } from "./Voice";
import { useEffect, memo, useLayoutEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Trash2,
  Reply,
  Paperclip,
  Image,
  Send,
  Download,
  CheckCheck,
  Check,
  Clock,
  Copy,
  AlertCircle,
} from "lucide-react";
import {
  read,
  positions,
  transfer,
  TD,
  set,
  useAppStore as useApp,
  td,
  body,
  older,
  draft,
  restore,
  jump,
} from "../store/useAppStore";
import { useMedia } from "../store/media";
import { time } from "./ChatList";
const calendar = new Intl.DateTimeFormat("ru", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
function day(t: number) {
  const d = new Date(t * 1000);
  return d.toDateString() === new Date().toDateString()
    ? "Сегодня"
    : calendar.format(d);
}
function useAttachment(m: TD, auto = false) {
  const c = m.content,
    f =
      c.photo?.sizes?.at(-1)?.photo ||
      c.video?.video ||
      c.video_note?.video ||
      c.voice_note?.voice ||
      c.document?.document;
  const live = useMedia(
    f,
    !m.saved && (auto || (!!c.photo && f?.size < 5000000)),
  );
  const [archived, show] = useState("");
  useEffect(() => {
    if (!m.saved) return;
    let active = true,
      url = "";
    invoke<ArrayBuffer>("archived_media", { chat: m.chat_id, id: m.id })
      .then((bytes) => {
        if (active) {
          url = URL.createObjectURL(
            new Blob([bytes], {
              type: c.voice_note
                ? "audio/ogg"
                : c.photo
                  ? "image/jpeg"
                  : c.video || c.video_note
                    ? "video/mp4"
                    : "application/octet-stream",
            }),
          );
          show(url);
        }
      })
      .catch((e) => set({ error: String(e) }));
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [m.saved, m.id, m.chat_id]);
  const url = m.saved ? archived : live;
  return { url, c, f };
}
function Attachment({ m }: { m: TD }) {
  const { url, c, f } = useAttachment(m);
  if (m.saved && !url) return <small>Открытие архива…</small>;
  if (!f) return null;
  if (!url)
    return (
      <button
        onClick={() => td("downloadFile", { file_id: f.id, priority: 20 })}
      >
        <Download />
        Загрузить · {Math.ceil(f.size / 1024)} КБ
      </button>
    );
  if (c.photo || c.video)
    return (
      <button
        className="preview"
        title="Открыть медиа"
        onClick={() => set({ mediaId: m.id })}
      >
        {c.photo ? (
          <img className="photo" src={url} />
        ) : (
          <>
            <video className="photo" preload="metadata" src={url} />▶ Смотреть
            видео
          </>
        )}
      </button>
    );
  if (c.voice_note || c.video_note)
    return (
      <Player
        url={url}
        circle={!!c.video_note}
        seconds={(c.voice_note || c.video_note).duration}
        onPlay={() =>
          td("openMessageContent", { chat_id: m.chat_id, message_id: m.id })
        }
      />
    );
  return (
    <a download={c.document.file_name} href={url}>
      Сохранить файл
    </a>
  );
}
const Bubble = memo(function Bubble({ m }: { m: TD }) {
  const highlighted = useApp((s) => s.highlight === m.id);
  const seen = useApp(
    (s) =>
      m.is_outgoing &&
      (s.chats[m.chat_id]?.last_read_outbox_message_id || 0) >= m.id,
  );
  const [copied, copy] = useState(false);
  useEffect(() => {
    if (copied) {
      const timer = setTimeout(() => copy(false), 1400);
      return () => clearTimeout(timer);
    }
  }, [copied]);
  const user = useApp((s) => s.users[m.sender_id?.user_id]),
    reply = useApp((s) =>
      m.reply_to?.message_id
        ? s.messages.find((x) => x.id === m.reply_to.message_id)
        : null,
    );
  return (
    <div
      className={
        "bubble " +
        (highlighted ? "highlight " : "") +
        (m.is_outgoing ? "out " : "") +
        (m.deleted_at ? "deleted" : "")
      }
    >
      {!m.is_outgoing && user && <strong>{user}</strong>}
      {m.forward_info && (
        <p>
          Переслано ·{" "}
          {m.forward_info.origin?.sender_name ||
            m.forward_info.origin?.sender_user_id ||
            "Telegram"}
        </p>
      )}
      {m.reply_to && (
        <blockquote
          onClick={() => {
            if (reply) jump(reply);
            else if (m.reply_to.message_id)
              td("getMessage", {
                chat_id: m.chat_id,
                message_id: m.reply_to.message_id,
                "@extra": "jump",
              });
          }}
        >
          {reply
            ? body(reply.content)
            : "Ответ на сообщение № " + m.reply_to.message_id}
        </blockquote>
      )}
      <Attachment m={m} />
      {!m.content.voice_note && !m.content.video_note && body(m.content)}
      <footer>
        {(m.content.text?.text || m.content.caption?.text) && (
          <button
            className="copy"
            title={copied ? "Скопировано" : "Копировать текст"}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(body(m.content));
                copy(true);
              } catch {
                set({ error: "Буфер обмена недоступен" });
              }
            }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
        )}
        {!m.deleted_at && (
          <button title="Ответить" onClick={() => set({ reply: m })}>
            <Reply size={16} />
          </button>
        )}
        {!!m.deleted_at && (
          <span>
            <Trash2 size={14} /> удалено {time(m.deleted_at)}
          </span>
        )}
        {!!m.edit_date && (
          <button
            onClick={() =>
              td("history", { chat_id: m.chat_id, message_id: m.id })
            }
          >
            изм.
          </button>
        )}
        {time(m.date)}
        {m.is_outgoing &&
          (m.sending_state?.["@type"] === "messageSendingStateFailed" ? (
            <button
              title="Вернуть в черновик"
              onClick={() => {
                if (m.content.text) restore(m.chat_id, m.content.text.text);
                else set({ error: "Не удалось отправить вложение" });
              }}
            >
              <AlertCircle size={16} />
            </button>
          ) : m.sending_state ? (
            <Clock aria-label="Отправляется" size={14} />
          ) : seen ? (
            <CheckCheck aria-label="Прочитано" size={16} />
          ) : (
            <Check aria-label="Отправлено" size={15} />
          ))}
      </footer>
    </div>
  );
});
export default function MessageList() {
  const reply = useApp((s) => s.reply),
    target = useApp((s) => s.target);
  const messages = useApp((s) => s.messages),
    chat_id = useApp((s) => s.current),
    ref = useRef<HTMLDivElement>(null),
    text = useApp((s) => s.drafts[chat_id] || ""),
    input = useRef<HTMLTextAreaElement>(null),
    [away, showDown] = useState(false),
    last = useRef(0),
    typing = useRef(0),
    bottom = useRef(true);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(146, el.scrollHeight + 2) + "px";
  }, [text]);
  useEffect(() => {
    if (reply) input.current?.focus();
  }, [reply]);
  const highlight = useApp((s) => s.highlight);
  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => set({ highlight: undefined }), 2000);
    return () => clearTimeout(timer);
  }, [highlight]);
  const v = useVirtualizer({
    count: messages.length,
    getScrollElement: () => ref.current,
    estimateSize: () => 96,
    getItemKey: (i) => messages[i].id,
    overscan: 10,
  });
  const end = messages.at(-1)?.id;
  useLayoutEffect(() => {
    if (target) {
      const index = messages.findIndex((m) => m.id === target);
      if (index >= 0) {
        v.scrollToIndex(index, { align: "center" });
        last.current = end || 0;
        set({ target: undefined });
      }
      if (index >= 0 || !messages.length) return;
    }
    if (
      !highlight &&
      end &&
      end !== last.current &&
      (bottom.current || messages.at(-1)?.is_outgoing)
    ) {
      v.scrollToIndex(messages.length - 1, { align: "end" });
      last.current = end;
    }
  }, [end, target, messages.length]);
  function submit() {
    if (!text.trim()) return;
    draft(chat_id, "");
    td("sendMessage", {
      chat_id,
      reply_to: reply
        ? { "@type": "inputMessageReplyToMessage", message_id: reply.id }
        : undefined,
      input_message_content: {
        "@type": "inputMessageText",
        text: { "@type": "formattedText", text },
      },
    });
    set({ reply: undefined });
  }
  return (
    <>
      <div
        className="scroll feed"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          el.classList.toggle("scrolled", el.scrollTop > 3);
          bottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 100;
          if (bottom.current) positions.delete(chat_id);
          else {
            const anchor = v
              .getVirtualItems()
              .find(
                (i) =>
                  i.start <= el.scrollTop + el.clientHeight / 2 &&
                  i.end >= el.scrollTop + el.clientHeight / 2,
              );
            if (anchor && messages[anchor.index])
              positions.set(chat_id, messages[anchor.index].id);
          }
          showDown(!bottom.current);
        }}
      >
        <button className="mx-auto" onClick={() => older(messages[0]?.id)}>
          Загрузить предыдущие
        </button>
        <div style={{ position: "relative", height: v.getTotalSize() }}>
          {v.getVirtualItems().map((i) => (
            <div
              key={i.key}
              className="item"
              ref={v.measureElement}
              data-index={i.index}
              style={{ transform: "translateY(" + i.start + "px)" }}
            >
              {(i.index === 0 ||
                day(messages[i.index - 1].date) !==
                  day(messages[i.index].date)) && (
                <div className="day">
                  <span>{day(messages[i.index].date)}</span>
                </div>
              )}
              <Bubble m={messages[i.index]} />
            </div>
          ))}
        </div>
      </div>
      {away && !!messages.length && (
        <GoDown
          go={() => {
            v.scrollToIndex(messages.length - 1, { align: "end" });
            const latest = [...messages].reverse().find((m) => !m.deleted_at);
            if (latest) read(latest);
            positions.delete(chat_id);
            bottom.current = true;
            showDown(false);
          }}
        />
      )}
      {reply && (
        <button className="mx-5" onClick={() => set({ reply: undefined })}>
          <Reply />
          <span className="truncate">{body(reply.content)}</span> ×
        </button>
      )}
      <LiquidGlassPanel className="composer">
        <button title="Файл" onClick={() => td("attach", { chat_id })}>
          <Paperclip />
        </button>
        <button
          title="Фото"
          onClick={() => td("attach", { chat_id, photo: true })}
        >
          <Image />
        </button>
        <textarea
          ref={input}
          rows={1}
          maxLength={4096}
          placeholder="Сообщение…"
          value={text}
          onChange={(e) => {
            draft(chat_id, e.target.value);
            if (Date.now() - typing.current > 4000) {
              typing.current = Date.now();
              td("sendChatAction", {
                chat_id,
                action: { "@type": "chatActionTyping" },
              });
            }
          }}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Voice chat={chat_id} />
        <button className="primary" disabled={!text.trim()} onClick={submit}>
          <Send />
          Отправить
        </button>
      </LiquidGlassPanel>
    </>
  );
}
export function Gallery() {
  const messages = useApp((s) => s.messages),
    media = useApp((s) => s.mediaId);
  const items = messages.filter((m) => m.content.photo || m.content.video);
  const index = items.findIndex((m) => m.id === media);
  const move = (delta: number) =>
    set({
      mediaId: items[(index + delta + items.length) % items.length]?.id || 0,
    });
  useEffect(() => {
    if (index === -1) set({ mediaId: 0 });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") set({ mediaId: 0 });
      if (e.key === "ArrowLeft") move(-1);
      if (e.key === "ArrowRight") move(1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (index < 0) return null;
  return (
    <div className="overlay gallery" role="dialog" aria-label="Медиа">
      <button title="Предыдущее" onClick={() => move(-1)}>
        ‹
      </button>
      <Slide
        key={media}
        m={items[index]}
        counter={String(index + 1) + " / " + items.length}
      />
      <button title="Следующее" onClick={() => move(1)}>
        ›
      </button>
    </div>
  );
}
function Slide({ m, counter }: { m: TD; counter: string }) {
  const { url, c, f } = useAttachment(m, true);
  const [zoom, scale] = useState(1);
  const path = useApp((s) => s.files.get(f?.id)) || f?.local?.path;
  async function save() {
    const fmt = c.photo ? "jpg" : "mp4";
    if (!m.saved) return transfer(fmt, { path });
    try {
      const reader = new FileReader();
      reader.onload = () => transfer(fmt, String(reader.result).split(",")[1]);
      reader.onerror = () => set({ error: "Не удалось прочитать файл" });
      reader.readAsDataURL(await (await fetch(url)).blob());
    } catch (e) {
      set({ error: String(e) });
    }
  }
  return (
    <section>
      <div className="stage">
        {url ? (
          <div style={{ width: 100 * zoom + "%", height: 100 * zoom + "%" }}>
            {c.photo ? (
              <img src={url} />
            ) : (
              <video src={url} controls playsInline />
            )}
          </div>
        ) : (
          <p>Загрузка…</p>
        )}
      </div>
      <div className="gallery-tools">
        <b>{counter}</b>
        <button
          title="Уменьшить"
          onClick={() => scale(Math.max(0.5, zoom - 0.25))}
        >
          −
        </button>
        <button onClick={() => scale(1)}>{zoom * 100}%</button>
        <button
          title="Увеличить"
          onClick={() => scale(Math.min(4, zoom + 0.25))}
        >
          +
        </button>
        <button disabled={!url} onClick={save}>
          <Download />
          Сохранить
        </button>
        <button onClick={() => set({ mediaId: 0 })}>Закрыть</button>
      </div>
    </section>
  );
}
