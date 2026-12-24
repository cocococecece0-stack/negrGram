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
} from "lucide-react";
import {
  TD,
  set,
  useAppStore as useApp,
  td,
  body,
  older,
} from "../store/useAppStore";
import { useMedia } from "../store/media";
import { time } from "./ChatList";
function Attachment({ m }: { m: TD }) {
  const c = m.content,
    f =
      c.photo?.sizes?.at(-1)?.photo ||
      c.voice_note?.voice ||
      c.document?.document;
  const live = useMedia(f, !m.saved && !!c.photo && f?.size < 5000000);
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
  if (c.photo) return <img className="photo" src={url} />;
  if (c.voice_note)
    return (
      <Player
        url={url}
        seconds={c.voice_note.duration}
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
        <blockquote>
          {reply
            ? body(reply.content)
            : "Ответ на сообщение № " + m.reply_to.message_id}
        </blockquote>
      )}
      <Attachment m={m} />
      {!m.content.voice_note && body(m.content)}
      <footer>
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
        {m.is_outgoing && <CheckCheck size={15} />}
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
    [text, setText] = useState(""),
    last = useRef(0),
    typing = useRef(0),
    bottom = useRef(true);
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
      return;
    }
    if (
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
    setText("");
    set({ reply: undefined });
  }
  return (
    <>
      <div
        className="scroll feed"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          bottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 100;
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
              <Bubble m={messages[i.index]} />
            </div>
          ))}
        </div>
      </div>
      {reply && (
        <button className="mx-5" onClick={() => set({ reply: undefined })}>
          <Reply />
          <span className="truncate">{body(reply.content)}</span> ×
        </button>
      )}
      <div className="composer">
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
          rows={1}
          placeholder="Сообщение…"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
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
        <button className="primary" onClick={submit}>
          <Send />
          Отправить
        </button>
      </div>
    </>
  );
}
