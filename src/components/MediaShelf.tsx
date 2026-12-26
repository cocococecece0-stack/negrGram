import { useEffect, useRef, useState } from "react";
import { Film, Sticker, RotateCw } from "lucide-react";
import { getSavedMedia, sendSavedMedia } from "../store/attachments";
import { useMedia } from "../store/media";
import { miniThumbnail } from "../store/mediaFiles";
import { get, type TD } from "../store/useAppStore";
import { useClientLabels } from "./clientLabels";
const emoji =
  "😀 😂 😊 🥰 😍 😎 🤔 😅 😭 🙌 👍 👎 ❤️ 💙 🔥 🎉 ✨ 💯 🙏 👋 🤝 ✅ 🚀 💬 😁 🤣 🤗 🥳 😌 🥲 🫡 😴 😮 😬 🫣 🧐 🫶 💪 👏 👀 🌞 🌙 ⭐ 🌈 🌻 🌿 🐱 🐶 🍎 🍕 ☕ 🎨 🎧 🎮 ⚡ 🏆 💚 🧡 💜 ✌️".split(
    " ",
  );
type Kind = "sticker" | "animation";
function Tile({
  item,
  kind,
  title,
  disabled,
  send,
}: {
  item: TD;
  kind: Kind;
  title: string;
  disabled: boolean;
  send: (id: number) => void;
}) {
  const file = kind === "sticker" ? item.sticker : item.animation;
  const webp =
    kind === "sticker" && item.format?.["@type"] === "stickerFormatWebp";
  const url = useMedia(item.thumbnail?.file || (webp ? file : undefined), true);
  const image = url || miniThumbnail(item.minithumbnail);
  const text = item.emoji || item.file_name || title;
  return (
    <button
      className="shelf-tile"
      title={text}
      aria-label={text}
      disabled={disabled || !file?.id}
      onClick={() => send(file.id)}
    >
      {image ? (
        <img loading="lazy" alt="" src={image} />
      ) : kind === "sticker" ? (
        item.emoji || <Sticker />
      ) : (
        <Film />
      )}
    </button>
  );
}
export function MediaShelf({
  chat,
  editing,
  insert,
  close,
  title,
}: {
  chat: number;
  editing: boolean;
  insert: (s: string) => void;
  close: () => void;
  title: string;
}) {
  const label = useClientLabels(),
    [tab, show] = useState<"emoji" | Kind>("emoji");
  const [items, update] = useState<TD[]>([]),
    [state, stage] = useState<"loading" | "error" | "ready">("loading");
  const [attempt, retry] = useState(0),
    [busy, working] = useState(false),
    [sendError, failSend] = useState(false);
  const lock = useRef(false),
    active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (tab === "emoji") return;
    let valid = true;
    update([]);
    stage("loading");
    failSend(false);
    getSavedMedia(tab)
      .then((rows) => {
        if (valid) {
          update(rows);
          stage("ready");
        }
      })
      .catch(() => {
        if (valid) stage("error");
      });
    return () => {
      valid = false;
    };
  }, [tab, attempt]);
  async function send(id: number) {
    if (
      tab === "emoji" ||
      lock.current ||
      get().current !== chat ||
      get().editing
    )
      return;
    lock.current = true;
    working(true);
    failSend(false);
    try {
      await sendSavedMedia(tab, id, chat);
      if (active.current) close();
    } catch {
      if (active.current) failSend(true);
    } finally {
      lock.current = false;
      if (active.current) working(false);
    }
  }
  return (
    <div className="emoji-picker media-shelf" role="group" aria-label={title}>
      {!editing && (
        <div className="shelf-tabs" role="tablist">
          {(["emoji", "sticker", "animation"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              disabled={busy}
              aria-selected={tab === k}
              onClick={() => show(k)}
            >
              {k === "emoji"
                ? label("emoji")
                : k === "sticker"
                  ? label("stickers")
                  : "GIF"}
            </button>
          ))}
        </div>
      )}
      {tab === "emoji" ? (
        <div className="shelf-emoji-grid">
          {emoji.map((e) => (
            <button key={e} aria-label={e} onClick={() => insert(e)}>
              {e}
            </button>
          ))}
        </div>
      ) : state === "loading" ? (
        <p role="status">{label("loading")}</p>
      ) : state === "error" ? (
        <div className="media-feedback">
          {label("unavailable")}
          <button onClick={() => retry((n) => n + 1)}>
            <RotateCw size={15} />
            {label("retry")}
          </button>
        </div>
      ) : !items.length ? (
        <p>{label(tab === "sticker" ? "emptyStickers" : "emptyGifs")}</p>
      ) : (
        <div className="shelf-media-grid">
          {items.map((item) => (
            <Tile
              key={item.sticker?.id || item.animation?.id}
              item={item}
              kind={tab}
              title={tab === "sticker" ? label("stickers") : "GIF"}
              disabled={busy}
              send={send}
            />
          ))}
        </div>
      )}
      {sendError && <p role="alert">{label("errorSend")}</p>}
    </div>
  );
}
