import { conversationPreview } from "./preview";
import { useMessageText } from "./useMessageText";
import { useState, useEffect, memo } from "react";
import {
  MoreHorizontal,
  Square,
  SquareCheck,
  Trash2,
  Reply,
  CheckCheck,
  Check,
  Clock,
  Copy,
  AlertCircle,
  Pencil,
} from "lucide-react";
import { openProfile } from "../../components/ProfilePanel";
import { useClientLabels } from "../../components/clientLabels";
import { Avatar, time } from "../../components/ChatList";
import {
  get,
  set,
  td,
  body,
  jump,
  editMessage,
  restore,
  type TD,
  useAppStore as useApp,
} from "../../store/useAppStore";
import { ephemeral } from "./presentationPolicy";
import { sensitive } from "./actions";
import { RichText } from "./RichText";
import { Reactions, Poll, StickerOrAnimation } from "./MessageExtras";
import { Attachment } from "./Attachments";
import type { Tool } from "./MessageTools";
export const Bubble = memo(function Bubble({
  m,
  previous,
  next,
  selection,
  selected,
  onSelect,
  onMenu,
}: {
  m: TD;
  previous: boolean;
  next: boolean;
  selection: boolean;
  selected: boolean;
  onSelect: (id: number) => void;
  onMenu: (t: Tool) => void;
}) {
  const mt = useMessageText();
  const label = useClientLabels();
  const showProfile = () =>
    m.sender_id?.user_id
      ? openProfile("user", m.sender_id.user_id)
      : m.sender_id?.chat_id
        ? openProfile("chat", m.sender_id.chat_id)
        : undefined;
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
  const protectedMessage = useApp((s) => sensitive(m, s.chats[m.chat_id]));
  const expiredOrEphemeral = ephemeral(m);
  const rich = m.content.text || m.content.caption;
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
    <div
      className={
        "message-line" +
        (selected ? " msg-selected" : "") +
        (protectedMessage ? " msg-protected" : "")
      }
      onCopy={(e) => {
        if (protectedMessage) e.preventDefault();
      }}
      onContextMenu={(e) => {
        if (expiredOrEphemeral) {
          e.preventDefault();
          return;
        }
        if (!protectedMessage && window.getSelection()?.toString()) return;
        e.preventDefault();
        onMenu({ type: "menu", ids: [m.id] });
      }}
    >
      {selection && (
        <button
          className="msg-select"
          title={selected ? mt("Снять выделение") : mt("Выбрать сообщение")}
          aria-pressed={selected}
          onClick={() => onSelect(m.id)}
        >
          {selected ? <SquareCheck size={17} /> : <Square size={17} />}
        </button>
      )}
      {showAvatar && (
        <div className="message-avatar">
          {!next && (
            <button
              className="sender-profile"
              title={label("profile")}
              onClick={showProfile}
            >
              <Avatar chat={sender} interactive={false} />
            </button>
          )}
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
          <strong>
            <button className="sender-name" onClick={showProfile}>
              {user || channel}
            </button>
          </strong>
        )}
        {m.forward_info && (
          <p>
            {mt("Переслано ·")}{" "}
            {m.forward_info.origin?.sender_name ||
              m.forward_info.origin?.sender_user_id ||
              "Telegram"}
          </p>
        )}
        {m.reply_to && (
          <blockquote
            onClick={() => {
              if (m.reply_to.chat_id && m.reply_to.chat_id !== m.chat_id) {
                if (get().chats[m.reply_to.chat_id])
                  td("getMessage", {
                    chat_id: m.reply_to.chat_id,
                    message_id: m.reply_to.message_id,
                    "@extra": {
                      chat_id: m.chat_id,
                      context: true,
                      action: "jump",
                    },
                  });
                return;
              }
              if (reply) jump(reply);
              else if (m.reply_to.message_id)
                td("getMessage", {
                  chat_id: m.chat_id,
                  message_id: m.reply_to.message_id,
                  "@extra": "jump",
                });
            }}
          >
            {m.reply_to.quote?.text?.text ||
              (reply
                ? conversationPreview(reply.content, mt)
                : mt("Ответ на сообщение №") +
                  " " +
                  (m.reply_to.message_id || "…"))}
          </blockquote>
        )}
        {expiredOrEphemeral ? (
          <small>
            {mt("Самоуничтожающееся содержимое · просмотр здесь недоступен")}
          </small>
        ) : (
          <>
            {m.content.poll ? (
              <Poll m={m} />
            ) : m.content.sticker || m.content.animation || m.content.audio ? (
              <StickerOrAnimation m={m} />
            ) : (
              <Attachment m={m} />
            )}
            {rich?.text ? (
              <RichText value={rich} />
            ) : (
              !(
                m.content.poll ||
                m.content.sticker ||
                m.content.animation ||
                m.content.audio ||
                m.content.voice_note ||
                m.content.video_note
              ) && conversationPreview(m.content, mt)
            )}
          </>
        )}
        <Reactions m={m} />
        <footer>
          <button
            className="msg-more"
            disabled={expiredOrEphemeral}
            title={mt("Действия с сообщением")}
            onClick={() => onMenu({ type: "menu", ids: [m.id] })}
          >
            <MoreHorizontal size={15} />
          </button>
          {!protectedMessage &&
            (m.content.text?.text || m.content.caption?.text) && (
              <button
                className="copy"
                title={copied ? mt("Скопировано") : mt("Копировать текст")}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(body(m.content));
                    copy(true);
                  } catch {
                    set({ error: mt("Буфер обмена недоступен") });
                  }
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            )}
          {!m.deleted_at && !expiredOrEphemeral && (
            <button
              title={mt("Ответить")}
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
                title={mt("Редактировать сообщение")}
                onClick={() => editMessage(m)}
              >
                <Pencil size={14} />
              </button>
            )}
          {!!m.deleted_at && (
            <span>
              <Trash2 size={14} /> {mt("удалено")} {time(m.deleted_at)}
            </span>
          )}
          {!!m.edit_date && (
            <button
              onClick={() =>
                td("history", { chat_id: m.chat_id, message_id: m.id })
              }
            >
              {mt("изм.")}
            </button>
          )}
          {time(m.date)}
          {m.is_outgoing &&
            (m.sending_state?.["@type"] === "messageSendingStateFailed" ? (
              <button
                title={mt("Вернуть в черновик")}
                onClick={() => {
                  if (m.content.text) restore(m.chat_id, m.content.text.text);
                  else set({ error: mt("Не удалось отправить вложение") });
                }}
              >
                <AlertCircle size={16} />
              </button>
            ) : m.sending_state ? (
              <Clock aria-label={mt("Отправляется")} size={14} />
            ) : seen ? (
              <CheckCheck aria-label={mt("Прочитано")} size={16} />
            ) : (
              <Check aria-label={mt("Отправлено")} size={15} />
            ))}
        </footer>
      </div>
    </div>
  );
});
