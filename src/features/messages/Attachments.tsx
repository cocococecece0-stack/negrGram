import { useMessageText } from "./useMessageText";
import { useState, useEffect } from "react";
import { Download, Images } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useMedia } from "../../store/media";
import { sessionOf } from "../../store/session";
import {
  get,
  set,
  td,
  transfer,
  type TD,
  useAppStore as useApp,
} from "../../store/useAppStore";
import {
  completedPath,
  photoFile,
  miniThumbnail,
} from "../../store/mediaFiles";
import { exportableMessage } from "../../store/exportPrivacy";
import { Player } from "../../components/Voice";
import { ephemeral } from "./presentationPolicy";
import { sensitive } from "./actions";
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
        (!!(c.photo || c.voice_note) &&
          Math.max(f?.size || 0, f?.expected_size || 0) <= 5 * 1024 * 1024)),
    c.voice_note
      ? "audio/ogg"
      : c.video || c.video_note
        ? "video/mp4"
        : undefined,
  );
  const [archived, show] = useState("");
  useEffect(() => {
    if (!m.saved) return;
    let active = true,
      url = "";
    invoke<ArrayBuffer>("archived_media", {
      chat: m.chat_id,
      id: m.id,
      session: sessionOf(get().security),
    })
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
export function Attachment({ m }: { m: TD }) {
  const mt = useMessageText();
  const { url, c, f } = useAttachment(m);
  const noSave = useApp((s) => sensitive(m, s.chats[m.chat_id]));
  const thumb = miniThumbnail(c.photo?.minithumbnail);
  const [failedPhoto, failPhoto] = useState("");
  const [failedThumb, failThumb] = useState("");
  if (m.saved && !url && !thumb) return <small>{mt("Открытие архива…")}</small>;
  if (!f) return null;
  if (c.photo) {
    const live = url && failedPhoto !== url ? url : "";
    const preview = live || (failedThumb !== thumb ? thumb : "");
    if (preview)
      return (
        <button
          className="preview"
          title={mt("Открыть медиа")}
          onClick={() => set({ mediaId: m.id })}
        >
          <img
            key={preview}
            className="photo"
            src={preview}
            alt={mt("Фотография")}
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
        {mt("Загрузить ·")} {Math.ceil((f.size || f.expected_size || 0) / 1024)}{" "}
        {mt("КБ")}
      </button>
    );
  if (c.video)
    return (
      <button
        className="preview"
        title={mt("Открыть медиа")}
        onClick={() => set({ mediaId: m.id })}
      >
        <video className="photo" preload="metadata" src={url} />
        {mt("▶ Смотреть видео")}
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
  if (noSave)
    return <small>{c.document?.file_name || mt("Защищённый файл")}</small>;
  return (
    <a download={c.document.file_name} href={url}>
      {mt("Сохранить файл")}
    </a>
  );
}
export function Gallery() {
  const mt = useMessageText();
  const messages = useApp((s) => s.messages),
    media = useApp((s) => s.mediaId);
  const items = messages.filter(
    (m) => !ephemeral(m) && (m.content.photo || m.content.video),
  );
  const selected = items.find((m) => m.id === media);
  const album =
    selected?.media_album_id && String(selected.media_album_id) !== "0"
      ? items.filter((m) => m.media_album_id === selected.media_album_id)
      : [];
  const [albumMode, viewAlbum] = useState(false);
  const scope = albumMode && album.length > 1 ? album : items;
  const index = scope.findIndex((m) => m.id === media);
  const move = (delta: number) =>
    set({
      mediaId: scope[(index + delta + scope.length) % scope.length]?.id || 0,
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
    <div className="overlay gallery" role="dialog" aria-label={mt("Медиа")}>
      <button title={mt("Предыдущее")} onClick={() => move(-1)}>
        ‹
      </button>
      <Slide
        key={media}
        m={scope[index]}
        counter={String(index + 1) + " / " + scope.length}
      />
      {album.length > 1 && (
        <div className="gallery-album">
          <button
            title={mt("Альбом")}
            aria-pressed={albumMode}
            onClick={() => viewAlbum(!albumMode)}
          >
            <Images size={16} />
            {mt("Альбом ·")} {album.length}
          </button>
          {albumMode && (
            <div className="album-strip">
              {album.slice(0, 10).map((n, i) => (
                <AlbumTile key={n.id} m={n} i={i} active={n.id === media} />
              ))}
            </div>
          )}
        </div>
      )}
      <button title={mt("Следующее")} onClick={() => move(1)}>
        ›
      </button>
    </div>
  );
}
function AlbumTile({ m, i, active }: { m: TD; i: number; active: boolean }) {
  const mt = useMessageText();
  const thumb = useMedia(
    m.content.video?.thumbnail?.file || photoFile(m.content.photo),
    true,
  );
  const url =
    thumb || miniThumbnail((m.content.video || m.content.photo)?.minithumbnail);
  return (
    <button
      aria-pressed={active}
      title={mt("Кадр") + " " + (i + 1)}
      onClick={() => set({ mediaId: m.id })}
    >
      {url ? <img alt={String(i + 1)} src={url} /> : String(i + 1)}
    </button>
  );
}
function Slide({ m, counter }: { m: TD; counter: string }) {
  const mt = useMessageText();
  const { url, c } = useAttachment(m, true);
  const [zoom, scale] = useState(1);
  const noSave = useApp((s) => sensitive(m, s.chats[m.chat_id]));
  const canSave = useApp((s) => exportableMessage(m, s.chats[m.chat_id]));
  async function save() {
    if (noSave) return;
    const fmt = c.photo ? "jpg" : "mp4";
    if (!canSave) return;
    return transfer(fmt, { chat: m.chat_id, id: m.id, archived: !!m.saved });
  }
  return (
    <section>
      <div className="stage">
        {url ? (
          <div style={{ width: 100 * zoom + "%", height: 100 * zoom + "%" }}>
            {c.photo ? (
              <img src={url} />
            ) : (
              <video
                src={url}
                controls
                controlsList={noSave ? "nodownload" : undefined}
                playsInline
              />
            )}
          </div>
        ) : (
          <p>{mt("Загрузка…")}</p>
        )}
      </div>
      <div className="gallery-tools">
        <b>{counter}</b>
        <button
          title={mt("Уменьшить")}
          onClick={() => scale(Math.max(0.5, zoom - 0.25))}
        >
          −
        </button>
        <button onClick={() => scale(1)}>{zoom * 100}%</button>
        <button
          title={mt("Увеличить")}
          onClick={() => scale(Math.min(4, zoom + 0.25))}
        >
          +
        </button>
        <button disabled={!url || noSave || !canSave} onClick={save}>
          <Download />
          {mt("Сохранить")}
        </button>
        <button onClick={() => set({ mediaId: 0 })}>{mt("Закрыть")}</button>
      </div>
    </section>
  );
}
