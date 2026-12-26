import { useMessageText } from "./useMessageText";
import { pollView } from "./poll";
import { useEffect, useState, useRef } from "react";
import { Check, Download, Play, Pause } from "lucide-react";
import { td, type TD, useAppStore as useApp } from "../../store/useAppStore";
import { useMedia } from "../../store/media";
import { miniThumbnail } from "../../store/mediaFiles";
import { action, live, sensitive, toggleReaction } from "./actions";
import { RichText } from "./RichText";

export function Reactions({ m }: { m: TD }) {
  const mt = useMessageText();
  const items: TD[] = m.interaction_info?.reactions?.reactions || [];
  const [busy, pending] = useState(""),
    [error, fail] = useState("");
  const gate = useRef(false);
  if (!items.length) return null;
  return (
    <div className="message-reactions">
      {items.map((r, i) => {
        const emoji = r.type?.emoji;
        if (!emoji || r.type?.["@type"] !== "reactionTypeEmoji")
          return (
            <small key={i}>
              {r.type?.["@type"] === "reactionTypePaid" ? "⭐" : "◈"}{" "}
              {r.total_count}
            </small>
          );
        return (
          <button
            key={emoji}
            title={
              (r.is_chosen
                ? mt("Убрать реакцию") + " "
                : mt("Добавить реакцию") + " ") + emoji
            }
            aria-pressed={!!r.is_chosen}
            disabled={!live(m) || !!busy}
            onClick={async () => {
              if (gate.current) return;
              gate.current = true;
              pending(emoji);
              fail("");
              try {
                await toggleReaction(m, emoji);
              } catch (e) {
                fail(String(e));
              } finally {
                gate.current = false;
                pending("");
              }
            }}
          >
            {emoji} <span>{r.total_count}</span>
          </button>
        );
      })}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
export function Poll({ m }: { m: TD }) {
  const mt = useMessageText();
  const p = m.content.poll;
  const { options, chosen, order, multiple, canVote, canSeeResults } =
    pollView(p);
  const signature = chosen.join(",");
  const [selected, choose] = useState<number[]>(chosen),
    [busy, pending] = useState(false),
    [error, fail] = useState("");

  const gate = useRef(false);
  useEffect(() => {
    choose(chosen);
  }, [signature, p.is_closed]);
  const quiz = p.type?.["@type"] === "pollTypeQuiz";
  const disabled =
    !canVote || !live(m) || busy || options.some((o) => o.is_being_chosen);
  const showResults = canSeeResults;
  async function vote(ids: number[]) {
    if (disabled || gate.current) return;
    gate.current = true;
    pending(true);
    fail("");
    try {
      await action(m, "setPollAnswer", { option_ids: ids });
    } catch (e) {
      fail(String(e));
    } finally {
      gate.current = false;
      pending(false);
    }
  }
  return (
    <section className="message-poll" aria-label={mt("Опрос")}>
      <b>
        <RichText
          value={
            typeof p.question === "string" ? { text: p.question } : p.question
          }
        />
      </b>
      <small>
        {quiz
          ? mt("Викторина")
          : p.is_anonymous
            ? mt("Анонимный опрос")
            : mt("Открытый опрос")}
        {p.is_closed ? " " + mt("· закрыт") : ""}
      </small>
      {order.map((i) => {
        const o = options[i];
        return (
          <button
            key={String(o.id || i)}
            disabled={disabled}
            aria-pressed={multiple ? selected.includes(i) : !!o.is_chosen}
            onClick={() => {
              if (multiple)
                choose((a) =>
                  a.includes(i)
                    ? a.filter((k) => k !== i)
                    : [...a, i].sort((a, b) => a - b),
                );
              else if (!o.is_chosen) void vote([i]);
            }}
          >
            <span>
              {typeof o.text === "string" ? o.text : o.text?.text}
              {o.is_chosen && <Check size={13} />}
            </span>
            {showResults && <small>{o.vote_percentage || 0}%</small>}
          </button>
        );
      })}
      {p.vote_restriction_reason && (
        <small>
          {mt("Telegram ограничил голосование для этого аккаунта.")}
        </small>
      )}
      {quiz && showResults && p.type?.explanation?.text && (
        <details>
          <summary>{mt("Пояснение")}</summary>
          <RichText value={p.type.explanation} />
        </details>
      )}
      <footer>
        <small>
          {p.total_voter_count || 0} {mt("голосов")}
        </small>
        {multiple && !disabled && (
          <button
            disabled={
              selected.join(",") === signature ||
              (!chosen.length && !selected.length)
            }
            onClick={() => vote(selected)}
          >
            {mt("Проголосовать")}
          </button>
        )}
        {!!chosen.length && !quiz && !disabled && (
          <button onClick={() => vote([])}>{mt("Отозвать голос")}</button>
        )}
      </footer>
      {error && <small role="alert">{error}</small>}
    </section>
  );
}
export function StickerOrAnimation({ m }: { m: TD }) {
  const mt = useMessageText();
  const noSave = useApp((s) => sensitive(m, s.chats[m.chat_id]));
  const c = m.content,
    st = c.sticker,
    a = c.animation,
    au = c.audio;
  const lite = useApp((s) =>
    ["POTATO", "PERFORMANCE", "Максимум FPS"].includes(s.settings.performance),
  );
  const tgs = st?.format?.["@type"] === "stickerFormatTgs";
  const f = tgs ? st.thumbnail?.file : st?.sticker || a?.animation || au?.audio;
  const thumb = useMedia((st || a || au)?.thumbnail?.file, true);
  const gif =
    !!a && (a.mime_type === "image/gif" || /\.gif$/i.test(a.file_name || ""));
  const [gifOverride, setGif] = useState<boolean | null>(null);
  const available = useMedia(
    f,
    !m.deleted_at &&
      (!!st || (!!a && !lite)) &&
      Math.max(f?.size || 0, f?.expected_size || 0) <=
        (st ? 1024 * 1024 : 3 * 1024 * 1024),
    tgs
      ? undefined
      : gif
        ? "image/gif"
        : a
          ? "video/mp4"
          : st
            ? st.format?.["@type"] === "stickerFormatWebm"
              ? "video/webm"
              : "image/webp"
            : undefined,
  );
  const preview = thumb || miniThumbnail((a || au)?.minithumbnail);
  const motion =
    typeof matchMedia !== "undefined" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (m.deleted_at)
    return <span>{st?.emoji || au?.title || (a ? "GIF" : mt("Стикер"))}</span>;
  if (
    st &&
    (tgs || st.format?.["@type"] === "stickerFormatWebp") &&
    (available || thumb)
  )
    return (
      <img
        className="message-sticker"
        src={available || thumb}
        alt={st.emoji || mt("Стикер")}
      />
    );
  if (available && au)
    return (
      <div>
        <small>{[au.performer, au.title].filter(Boolean).join(" · ")}</small>
        <audio
          controls
          controlsList={noSave ? "nodownload" : undefined}
          onContextMenu={(e) => {
            if (noSave) e.preventDefault();
          }}
          preload="metadata"
          src={available}
        />
      </div>
    );
  if (available && gif) {
    const playing = gifOverride ?? (!lite && !motion);
    return (
      <button
        className="inline-gif"
        aria-label={playing ? mt("Пауза") : mt("Воспроизвести")}
        onClick={() => setGif(!playing)}
      >
        {(playing || preview) && (
          <img
            className="message-animation"
            alt="GIF"
            src={playing ? available : preview}
          />
        )}
        <span>{playing ? <Pause size={13} /> : <Play size={13} />} GIF</span>
      </button>
    );
  }
  if (available && (a || st))
    return (
      <video
        className="message-animation"
        muted
        controlsList={noSave ? "nodownload" : undefined}
        onContextMenu={(e) => {
          if (noSave) e.preventDefault();
        }}
        playsInline
        loop={!lite && !motion}
        autoPlay={!lite && !motion}
        controls={!!a || lite || motion}
        preload="metadata"
        poster={preview || undefined}
        src={available}
      />
    );
  if (!f) return <span>{st?.emoji || mt("Предпросмотр недоступен")}</span>;
  return (
    <button
      className="message-file-download"
      title={mt("Загрузить медиа")}
      onClick={() => td("downloadFile", { file_id: f.id, priority: 16 })}
    >
      {preview && <img className="message-sticker" alt="" src={preview} />}
      <Download size={15} />
      {st?.emoji || au?.title || "GIF"} ·{" "}
      {Math.ceil((f.size || f.expected_size || 0) / 1024)} {mt("КБ")}
    </button>
  );
}
