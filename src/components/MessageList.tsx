import { chooseAttachment } from "../store/attachments";
import { conversationPreview } from "../features/messages/preview";
import { lang } from "../workspace/locale";
import { localMessage, type MessageLabel } from "../features/messages/strings";
import { useMessageText } from "../features/messages/useMessageText";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
  useRef,
  useState,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ListChecks,
  Forward,
  Type,
  Reply,
  Paperclip,
  Image,
  Send,
  Check,
  Pencil,
  Smile,
  X,
} from "lucide-react";
import { useDisplayedRead } from "../privacy/useDisplayedRead";
import { canForward } from "../features/messages/actions";
import { MessageTools, type Tool } from "../features/messages/MessageTools";
import { Bubble } from "../features/messages/MessageBubble";
import {
  styles,
  toggleMark,
  remapMarks,
  type Style,
} from "../features/messages/text";
import { LiquidGlassPanel } from "../glass/LiquidGlassPanel";
import { GoDown } from "./ConversationTools";
import AttachmentDraft from "./AttachmentDraft";
import { useClientLabels } from "./clientLabels";
import { MediaShelf } from "./MediaShelf";
import { Voice } from "./Voice";
import {
  positions,
  set,
  useAppStore as useApp,
  td,
  body,
  older,
  draft,
  get,
  submitEdit,
} from "../store/useAppStore";
import { grouped, sameDay } from "./chatPresentation";
export { Gallery } from "../features/messages/Attachments";
function day(t: number, language: string) {
  const mt = (key: MessageLabel) => localMessage(language, key);
  const calendar = new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const d = new Date(t * 1000);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return d.toDateString() === new Date().toDateString()
    ? mt("Сегодня")
    : d.toDateString() === yesterday.toDateString()
      ? mt("Вчера")
      : calendar.format(d);
}
export default function MessageList() {
  const mt = useMessageText();
  const label = useClientLabels();
  const historyState = useApp((s) => s.historyState);
  const [attachmentPending, pendingAttachment] = useState(false),
    [pickerBusy, picking] = useState(false);
  const pickerGuard = useRef(false);
  const language = useApp((s) => lang(s.settings.language));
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
  // Restore the caret as part of the same commit that displays the emoji.
  // Never defer focus/selection to a later frame: the user may already have
  // typed, started a new selection, or moved focus to another control.
  const emojiCaret = useRef<{ value: string; index: number } | null>(null);
  useDisplayedRead(ref, chat_id, messages);
  useLayoutEffect(() => {
    const caret = emojiCaret.current;
    const el = input.current;
    emojiCaret.current = null;
    if (caret && el?.value === caret.value) {
      el.focus();
      el.setSelectionRange(caret.index, caret.index);
    }
  }, [text, emojiOpen]);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(146, el.scrollHeight + 2) + "px";
  }, [text]);
  useEffect(() => {
    if (reply || editing) input.current?.focus();
  }, [reply, editing?.id]);
  const [selection, selectIds] = useState<number[]>([]),
    [tool, openTool] = useState<Tool | null>(null),
    [formatting, showFormat] = useState(false);
  const selectedIds = useMemo(
    () => selection.filter((id) => messages.some((m) => m.id === id)),
    [selection, messages],
  );
  const chat = useApp((s) => s.chats[chat_id]),
    draftMarks = useApp((s) => s.draftMarks[chat_id]);
  const selectId = useCallback((id: number) => {
    selectIds((old) =>
      old.includes(id)
        ? old.filter((i) => i !== id)
        : old.length < 100
          ? [...old, id]
          : old,
    );
  }, []);
  function markText(style: Style) {
    const el = input.current;
    if (!el || get().editing?.token) return;
    const a = el.selectionStart,
      b = el.selectionEnd;
    const entities = toggleMark(
      el.value,
      editing?.entities || draftMarks || [],
      a,
      b,
      style,
    );
    if (editing) set({ editing: { ...editing, entities } });
    else set((s) => ({ draftMarks: { ...s.draftMarks, [chat_id]: entities } }));
    el.focus();
    el.setSelectionRange(a, b);
  }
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
    emojiCaret.current = { value, index: start + emoji.length };
    if (state.editing)
      set({
        editing: {
          ...state.editing,
          text: value,
          entities: remapMarks(
            state.editing.text,
            value,
            state.editing.entities,
          ),
        },
      });
    else draft(chat_id, value);
    toggleEmoji(false);
  }
  async function picker(photo: boolean) {
    if (attachmentPending || pickerGuard.current) return;
    pickerGuard.current = true;
    picking(true);
    try {
      await chooseAttachment(chat_id, photo);
    } catch (e) {
      set({ error: String(e) });
    } finally {
      pickerGuard.current = false;
      picking(false);
    }
  }
  function submit() {
    if (
      attachmentPending ||
      pickerGuard.current ||
      get().current !== chat_id ||
      get().switching !== null ||
      get().security.locked
    )
      return;
    toggleEmoji(false);
    showFormat(false);
    const s = get();
    if (s.editing) {
      submitEdit();
      return;
    }
    const text = s.drafts[chat_id] || "";
    if (!text.trim()) return;
    const entities = s.draftMarks[chat_id] || [];
    draft(chat_id, "");
    td("sendMessage", {
      chat_id,
      reply_to: reply
        ? {
            "@type": "inputMessageReplyToMessage",
            message_id: reply.id,
            quote: reply.composerQuote,
          }
        : undefined,
      input_message_content: {
        "@type": "inputMessageText",
        text: { "@type": "formattedText", text, entities },
      },
    });
    set({ reply: undefined });
  }
  return (
    <>
      {tool && (
        <MessageTools
          key={tool.type + ":" + tool.ids.join("-")}
          tool={tool}
          close={() => openTool(null)}
          change={openTool}
          choose={selectId}
          clear={() => selectIds([])}
        />
      )}
      {!!selectedIds.length && (
        <div
          className="msg-selection"
          role="toolbar"
          aria-label={mt("Выбранные сообщения")}
        >
          <ListChecks size={18} />
          <strong>
            {mt("Выбрано:")} {selectedIds.length}
          </strong>
          <button
            title={mt("Переслать выбранные")}
            disabled={
              !messages
                .filter((m) => selectedIds.includes(m.id))
                .every((m) => canForward(m, chat))
            }
            onClick={() => openTool({ type: "forward", ids: selectedIds })}
          >
            <Forward size={17} />
          </button>
          <button
            title={mt("Сбросить выделение")}
            onClick={() => selectIds([])}
          >
            <X size={17} />
          </button>
        </div>
      )}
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
        {messages.length > 0 ? (
          <button className="mx-auto" onClick={() => older(messages[0]?.id)}>
            {mt("Загрузить предыдущие")}
          </button>
        ) : (
          <div className="history-state" role="status">
            <span>
              {label(
                historyState === "loading" || historyState === "idle"
                  ? "historyLoading"
                  : historyState === "error"
                    ? "historyUnavailable"
                    : "historyEmpty",
              )}
            </span>
            {historyState !== "loading" && historyState !== "idle" && (
              <button onClick={() => older()}>{label("historyRetry")}</button>
            )}
          </div>
        )}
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
                    {day(messages[i.index].date, language)}
                  </span>
                </div>
              )}
              <Bubble
                m={messages[i.index]}
                selection={!!selectedIds.length}
                selected={selectedIds.includes(messages[i.index].id)}
                onSelect={selectId}
                onMenu={openTool}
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
            <b>
              {editing
                ? mt("Редактирование")
                : reply?.composerQuote
                  ? mt("Ответ с цитатой")
                  : mt("Ответ на сообщение")}
            </b>
            <p className="truncate">
              {editing
                ? mt("Измените текст сообщения")
                : reply?.composerQuote?.text.text ||
                  conversationPreview(reply?.content, mt)}
            </p>
          </div>
          <button
            title={
              editing ? mt("Отменить редактирование") : mt("Отменить ответ")
            }
            disabled={!!editing?.token}
            onClick={() => set({ reply: undefined, editing: undefined })}
          >
            <X size={19} />
          </button>
        </div>
      )}
      {formatting && (
        <div
          className="msg-format-tools"
          role="toolbar"
          aria-label={mt("Оформление текста")}
        >
          <small>{mt("Выделите текст:")}</small>
          {Object.entries(styles).map(([k, label]) => (
            <button
              key={k}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => markText(k as Style)}
            >
              {mt(label)}
            </button>
          ))}
        </div>
      )}
      {!editing && (
        <AttachmentDraft chat={chat_id} onPending={pendingAttachment} />
      )}
      <LiquidGlassPanel
        className={
          "composer" +
          (attachmentPending && !editing ? " attachment-replaced" : "")
        }
      >
        {!editing && (
          <>
            <button
              title={mt("Файл")}
              disabled={pickerBusy}
              onClick={() => void picker(false)}
            >
              <Paperclip />
            </button>
            <button
              title={mt("Фото")}
              disabled={pickerBusy}
              onClick={() => void picker(true)}
            >
              <Image />
            </button>
          </>
        )}
        <button
          title={mt("Форматирование")}
          aria-expanded={formatting}
          onClick={() => showFormat(!formatting)}
        >
          <Type size={17} />
        </button>
        <textarea
          ref={input}
          rows={1}
          maxLength={4096}
          placeholder={mt("Сообщение…")}
          value={text}
          disabled={pickerBusy || !!editing?.token}
          onChange={(e) => {
            const currentEdit = get().editing;
            if (currentEdit) {
              if (!currentEdit.token)
                set({
                  editing: {
                    ...currentEdit,
                    text: e.target.value,
                    entities: remapMarks(
                      currentEdit.text,
                      e.target.value,
                      currentEdit.entities,
                    ),
                  },
                });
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
            if (
              (e.ctrlKey || e.metaKey) &&
              ["b", "i", "u"].includes(e.key.toLowerCase())
            ) {
              e.preventDefault();
              markText(
                (
                  {
                    b: "textEntityTypeBold",
                    i: "textEntityTypeItalic",
                    u: "textEntityTypeUnderline",
                  } as const
                )[e.key.toLowerCase() as "b" | "i" | "u"],
              );
              return;
            }
            if (e.key === "Escape") {
              toggleEmoji(false);
              showFormat(false);
            }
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
          title={mt("Эмодзи")}
          aria-expanded={emojiOpen}
          onClick={() => toggleEmoji(!emojiOpen)}
          disabled={!!editing?.token}
        >
          <Smile />
        </button>
        {emojiOpen && (
          <MediaShelf
            chat={chat_id}
            editing={!!editing}
            insert={insertEmoji}
            close={() => toggleEmoji(false)}
            title={mt("Выбор эмодзи")}
          />
        )}
        {!editing && !text.trim() && !attachmentPending && !pickerBusy && (
          <Voice chat={chat_id} />
        )}
        {(editing || text.trim()) && (
          <button
            className="primary"
            title={editing ? mt("Сохранить правку") : mt("Отправить")}
            disabled={pickerBusy || !text.trim() || !!editing?.token}
            onClick={submit}
          >
            {editing ? <Check /> : <Send />}
            <span>
              {editing
                ? editing.token
                  ? mt("Сохранение…")
                  : mt("Сохранить")
                : mt("Отправить")}
            </span>
          </button>
        )}
      </LiquidGlassPanel>
    </>
  );
}
