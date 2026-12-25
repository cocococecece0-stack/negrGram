import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Download,
  File,
  Film,
  Image,
  Images,
  Music2,
  RefreshCw,
  X,
} from "lucide-react";
import { get, jump, set, td, useAppStore } from "../store/useAppStore";
import { exportableChat, exportableMessage } from "../store/exportPrivacy";
import { fileState, formatBytes, mediaInfo } from "./mediaCatalog";
import { ranked } from "./model";
import { useText } from "./useText";
import { lang, type TextKey } from "./locale";
export default function MediaCenter() {
  const t = useText(),
    current = useAppStore((s) => s.current),
    chat = useAppStore((s) => s.chats[s.current]),
    messages = useAppStore((s) => s.messages),
    stats = useAppStore((s) => s.cacheStats),
    files = useAppStore((s) => s.fileTransfers),
    language = lang(useAppStore((s) => s.settings.language));
  const [query, change] = useState(""),
    [filter, type] = useState("all"),
    [page, next] = useState(1);
  useEffect(() => {
    void td("getStorageStatisticsFast", { "@extra": "cacheStats" });
  }, []);
  const items = useMemo(
    () =>
      messages
        .flatMap((m) => {
          if (m.deleted_at || !exportableMessage(m, chat)) return [];
          const info = mediaInfo(m);
          return info ? [{ m, ...info }] : [];
        })
        .reverse(),
    [messages, chat],
  );
  const rows = ranked(
    items.filter((i) => filter === "all" || i.type === filter),
    query,
    (i) =>
      [i.label, t(i.type as TextKey), i.m.content?.caption?.text].join(" "),
    items.length,
  );
  const download = (fileId: number, id: number) => {
    const s = get();
    const m = s.messages.find((x) => x.id === id),
      c = s.chats[s.current];
    if (
      s.security.locked ||
      s.current !== current ||
      s.switching !== null ||
      !m ||
      !exportableMessage(m, c) ||
      mediaInfo(m)?.file.id !== fileId
    )
      return;
    if ((s.fileTransfers.get(fileId) || fileState(mediaInfo(m)!.file)).active)
      td("cancelDownloadFile", { file_id: fileId, only_if_pending: false });
    else
      td("downloadFile", { file_id: fileId, priority: 12, synchronous: false });
  };
  return (
    <section className="workspace-block media-center">
      <h2>
        <Images />
        {t("media")}
      </h2>
      <p>
        {current && !exportableChat(chat)
          ? t("mediaRestricted")
          : t(current ? "mediaHint" : "chooseChat")}
      </p>
      <div className="media-cache">
        <span>
          {t("cache")}:{" "}
          {stats
            ? formatBytes(stats.size, language) +
              " · " +
              stats.count.toLocaleString(language) +
              " " +
              t("files")
            : "…"}
        </span>
        <button
          aria-label={t("refresh")}
          onClick={() =>
            td("getStorageStatisticsFast", { "@extra": "cacheStats" })
          }
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <div className="media-filter">
        <input
          placeholder={t("filter")}
          value={query}
          onChange={(e) => {
            change(e.target.value);
            next(1);
          }}
        />
        <select
          aria-label={t("mediaType")}
          value={filter}
          onChange={(e) => {
            type(e.target.value);
            next(1);
          }}
        >
          <option value="all">{t("allTab")}</option>
          {[...new Set(items.map((i) => i.type))].map((key) => (
            <option key={key} value={key}>
              {t(key as TextKey)}
            </option>
          ))}
        </select>
      </div>
      <div className="media-rows">
        {rows.slice(0, page * 60).map(({ m, file, type, label, thumb }) => {
          const st = files.get(file.id) || fileState(file),
            Icon =
              type === "photo"
                ? Image
                : type === "video" || type === "gif"
                  ? Film
                  : type === "audio" || type === "voice"
                    ? Music2
                    : File;
          const detail = [
            t(type as TextKey),
            st.size ? formatBytes(st.size, language) : "",
            st.done
              ? t("downloaded")
              : st.active
                ? formatBytes(st.downloaded, language)
                : "",
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <div className="media-center-row" key={m.id}>
              <button
                className="media-source"
                title={t("open")}
                onClick={() => {
                  set({ modal: "" });
                  jump(m);
                }}
              >
                {thumb ? <img src={thumb} alt="" /> : <Icon size={21} />}
                <span>
                  <b>{label || t(type as TextKey)}</b>
                  <small>{detail}</small>
                  {st.active && (
                    <progress
                      max={st.size || undefined}
                      value={
                        st.size ? Math.min(st.downloaded, st.size) : undefined
                      }
                    />
                  )}
                </span>
              </button>
              {st.done ? (
                <Check size={17} aria-label={t("downloaded")} />
              ) : (
                <button
                  aria-label={t(st.active ? "cancel" : "download")}
                  disabled={!st.active && !st.can}
                  onClick={() => download(file.id, m.id)}
                >
                  {st.active ? <X size={17} /> : <Download size={17} />}
                </button>
              )}
            </div>
          );
        })}
        {!rows.length && <p>{t("nothing")}</p>}
        {rows.length > page * 60 && (
          <button onClick={() => next(page + 1)}>{t("more")}</button>
        )}
      </div>
    </section>
  );
}
