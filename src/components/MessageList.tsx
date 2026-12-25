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
  Pencil,
  Smile,
  X,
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
  get,
  editMessage,
  submitEdit,
} from "../store/useAppStore";
import { useMedia } from "../store/media";
import { completedPath, photoFile, miniThumbnail } from "../store/mediaFiles";
import { Avatar, time } from "./ChatList";
import { grouped, sameDay } from "./chatPresentation";
const calendar = new Intl.DateTimeFormat("ru", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
function day(t: number) {
  const d = new Date(t * 1000);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return d.toDateString() === new Date().toDateString()
    ? "Сегодня"
    : d.toDateString() === yesterday.toDateString()
      ? "Вчера"
      : calendar.format(d);
}
function useAttachment(m: TD, auto = false) {
  const c = m.content,
    f =
      photoFile(c.photo, auto || !!m.saved) ||
      c.video?.video ||
      c.video_note?.video ||
      c.voice_note?.voice ||
      c.document?.document;
  const live = useMedia(
    f,
    !m.saved &&
      (auto ||
        (!!c.photo &&
          Math.max(f?.size || 0, f?.expected_size || 0) <= 5 * 1024 * 1024)),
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
      .catch((e) => {
        if (active) set({ error: String(e) });
      });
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
  const thumb = miniThumbnail(c.photo?.minithumbnail);
  const [failedPhoto, failPhoto] = useState("");
  const [failedThumb, failThumb] = useState("");
  if (m.saved && !url && !thumb) return <small>Открытие архива…</small>;
  if (!f) return null;
  if (c.photo) {
    const live = url && failedPhoto !== url ? url : "";
    const preview = live || (failedThumb !== thumb ? thumb : "");
    if (preview)
      return (
        <button
          className="preview"
          title="Открыть медиа"
          onClick={() => set({ mediaId: m.id })}
        >
          <img
            key={preview}
            className="photo"
            src={preview}
            alt="Фотография"
            onError={() => (live ? failPhoto(live) : failThumb(thumb))}
          />
        </button>
      );
  }
  if (!url || !!c.photo)
    return (
      <button
        onClick={() => td("downloadFile", { file_id: f.id, priority: 20 })}
      >
        <Download />
        Загрузить · {Math.ceil((f.size || f.expected_size || 0) / 1024)} КБ
      </button>
    );
  if (c.video)
    return (
      <button
        className="preview"
        title="Открыть медиа"
        onClick={() => set({ mediaId: m.id })}
      >
        <video className="photo" preload="metadata" src={url} />▶ Смотреть видео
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
const Bubble = memo(function Bubble({
  m,
  previous,
  next,
}: {
  m: TD;
  previous: boolean;
  next: boolean;
}) {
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
    channelChat = useApp((s) => s.chats[m.sender_id?.chat_id]),
    channel = channelChat?.title,
    groupChat = useApp((s) => {
      const type = s.chats[m.chat_id]?.type;
      return (
        ["chatTypeBasicGroup", "chatTypeSupergroup"].includes(
          type?.["@type"],
        ) && !type?.is_channel
      );
    }),
    reply = useApp((s) =>
      m.reply_to?.message_id
        ? s.messages.find((x) => x.id === m.reply_to.message_id)
        : null,
    );
  const showAvatar = groupChat && !m.is_outgoing;
  const sender = channelChat || {
    id: m.sender_id?.user_id ?? m.sender_id?.chat_id ?? 0,
    title: user || channel || "?",
    type:
      m.sender_id?.user_id != null
        ? { "@type": "chatTypePrivate", user_id: m.sender_id.user_id }
        : undefined,
  };
  return (
    <div className="message-line">
      {showAvatar && (
        <div className="message-avatar" aria-hidden>
          {!next && <Avatar chat={sender} interactive={false} />}
        </div>
      )}
      <div
        className={
          "bubble " +
          (highlighted ? "highlight " : "") +
          (m.is_outgoing ? "out " : "") +
          (m.deleted_at ? "deleted " : "") +
          (previous ? "group-prev " : "") +
          (next ? "group-next" : "")
        }
      >
        {!m.is_outgoing && !previous && (user || channel) && (
          <strong>{user || channel}</strong>
        )}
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
            <button
              title="Ответить"
              onClick={() => {
                if (!get().editing?.token)
                  set({ reply: m, editing: undefined });
              }}
            >
              <Reply size={16} />
            </button>
          )}
          {m.is_outgoing &&
            !m.deleted_at &&
            !m.sending_state &&
            m.content?.["@type"] === "messageText" &&
            m.can_be_edited !== false && (
              <button
                title="Редактировать сообщение"
                onClick={() => editMessage(m)}
              >
                <Pencil size={14} />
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
    </div>
  );
});
export default function MessageList() {
  const reply = useApp((s) => s.reply),
    editing = useApp((s) => s.editing),
    target = useApp((s) => s.target);
  const messages = useApp((s) => s.messages),
    chat_id = useApp((s) => s.current),
    ref = useRef<HTMLDivElement>(null),
    draftText = useApp((s) => s.drafts[chat_id] || ""),
    text = editing?.text ?? draftText,
    input = useRef<HTMLTextAreaElement>(null),
    [away, showDown] = useState(false),
    [emojiOpen, toggleEmoji] = useState(false),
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
    if (reply || editing) input.current?.focus();
  }, [reply, editing?.id]);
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
  function insertEmoji(emoji: string) {
    const el = input.current;
    const state = get();
    if (!el || state.editing?.token || state.switching !== null) return;
    const start = el.selectionStart,
      end = el.selectionEnd;
    const value = el.value.slice(0, start) + emoji + el.value.slice(end);
    if (value.length > 4096) return;
    if (state.editing) set({ editing: { ...state.editing, text: value } });
    else draft(chat_id, value);
    toggleEmoji(false);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(
        start + emoji.length,
        start + emoji.length,
      );
    });
  }
  function submit() {
    toggleEmoji(false);
    const s = get();
    if (s.editing) {
      submitEdit();
      return;
    }
    const text = s.drafts[chat_id] || "";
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
              className={
                "item message-item " +
                (grouped(messages[i.index - 1], messages[i.index])
                  ? "clustered"
                  : "")
              }
              ref={v.measureElement}
              data-index={i.index}
              style={{ transform: "translateY(" + i.start + "px)" }}
            >
              {(i.index === 0 ||
                !sameDay(
                  messages[i.index - 1].date,
                  messages[i.index].date,
                )) && (
                <div className="day">
                  <span className="date-chip">
                    {day(messages[i.index].date)}
                  </span>
                </div>
              )}
              <Bubble
                m={messages[i.index]}
                previous={grouped(messages[i.index - 1], messages[i.index])}
                next={grouped(messages[i.index], messages[i.index + 1])}
              />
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
      {(reply || editing) && (
        <div className="compose-context">
          {editing ? <Pencil size={19} /> : <Reply size={19} />}
          <div className="truncate">
            <b>{editing ? "Редактирование" : "Ответ на сообщение"}</b>
            <p className="truncate">
              {editing ? "Измените текст сообщения" : body(reply?.content)}
            </p>
          </div>
          <button
            title={editing ? "Отменить редактирование" : "Отменить ответ"}
            disabled={!!editing?.token}
            onClick={() => set({ reply: undefined, editing: undefined })}
          >
            <X size={19} />
          </button>
        </div>
      )}
      <LiquidGlassPanel className="composer">
        {!editing && (
          <>
            <button title="Файл" onClick={() => td("attach", { chat_id })}>
              <Paperclip />
            </button>
            <button
              title="Фото"
              onClick={() => td("attach", { chat_id, photo: true })}
            >
              <Image />
            </button>
          </>
        )}
        <textarea
          ref={input}
          rows={1}
          maxLength={4096}
          placeholder="Сообщение…"
          value={text}
          disabled={!!editing?.token}
          onChange={(e) => {
            const currentEdit = get().editing;
            if (currentEdit) {
              if (!currentEdit.token)
                set({ editing: { ...currentEdit, text: e.target.value } });
              return;
            }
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
            if (e.key === "Escape") toggleEmoji(false);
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
        <button
          title="Эмодзи"
          aria-expanded={emojiOpen}
          onClick={() => toggleEmoji(!emojiOpen)}
          disabled={!!editing?.token}
        >
          <Smile />
        </button>
        {emojiOpen && (
          <div className="emoji-picker" role="group" aria-label="Выбор эмодзи">
            {[
              "😀",
              "😂",
              "😊",
              "🥰",
              "😍",
              "😎",
              "🤔",
              "😅",
              "😭",
              "🙌",
              "👍",
              "👎",
              "❤️",
              "💙",
              "🔥",
              "🎉",
              "✨",
              "💯",
              "🙏",
              "👋",
              "🤝",
              "✅",
              "🚀",
              "💬",
            ].map((emoji) => (
              <button
                key={emoji}
                aria-label={emoji}
                onClick={() => insertEmoji(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        {!editing && !text.trim() && <Voice chat={chat_id} />}
        {(editing || text.trim()) && (
          <button
            className="primary"
            title={editing ? "Сохранить правку" : "Отправить"}
            disabled={!text.trim() || !!editing?.token}
            onClick={submit}
          >
            {editing ? <Check /> : <Send />}
            <span>
              {editing
                ? editing.token
                  ? "Сохранение…"
                  : "Сохранить"
                : "Отправить"}
            </span>
          </button>
        )}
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
  const path = useApp((s) => completedPath(f, s.files));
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
