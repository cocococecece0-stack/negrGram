import type { TD } from "../store/useAppStore";
import { miniThumbnail, photoFile } from "../store/mediaFiles";
const fileKinds: Record<string, [string, string, string]> = {
  messageAudio: ["audio", "audio", "audio"],
  messageDocument: ["document", "document", "file"],
  messageAnimation: ["animation", "animation", "gif"],
  messageVideo: ["video", "video", "video"],
  messageVoiceNote: ["voice_note", "voice", "voice"],
  messageVideoNote: ["video_note", "video", "video"],
  messageSticker: ["sticker", "sticker", "sticker"],
};
export const bytes = (x: unknown) => {
  const n = Number(x);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
};
export function mediaInfo(m: TD) {
  const c = m.content || {},
    kind = c["@type"];
  const spec = fileKinds[kind],
    photo = kind === "messagePhoto",
    part = photo ? c.photo : spec ? c[spec[0]] : null;
  if (!part) return;
  const file = photo ? photoFile(part, true) : part[spec[1]];
  if (!file || !Number.isSafeInteger(file.id) || file.id <= 0) return;
  const type = photo ? "photo" : spec[2];
  const label = String(part.file_name || part.title || c.caption?.text || "");
  return { file, type, label, thumb: miniThumbnail(part.minithumbnail) };
}
export interface FileState {
  size: number;
  downloaded: number;
  active: boolean;
  done: boolean;
  can: boolean;
}
export function fileState(f: TD): FileState {
  return {
    size: Math.max(bytes(f.size), bytes(f.expected_size)),
    downloaded: bytes(f.local?.downloaded_size),
    active: f.local?.is_downloading_active === true,
    done: f.local?.is_downloading_completed === true,
    can: f.local?.can_be_downloaded !== false,
  };
}
export function trackFile(prev: Map<number, FileState>, f: TD) {
  if (!Number.isSafeInteger(f.id) || f.id <= 0 || !f.local) return prev;
  const state = fileState(f),
    old = prev.get(f.id);
  if (
    old &&
    old.size === state.size &&
    old.downloaded === state.downloaded &&
    old.active === state.active &&
    old.done === state.done &&
    old.can === state.can
  )
    return prev;
  const next = new Map(prev);
  next.delete(f.id);
  next.set(f.id, state);
  while (next.size > 1024) next.delete(next.keys().next().value!);
  return next;
}
export function formatBytes(size: number, locale: string) {
  let v = size,
    n = 0;
  while (v >= 1024 && n < 3) {
    v /= 1024;
    n++;
  }
  return (
    v.toLocaleString(locale, { maximumFractionDigits: n ? 1 : 0 }) +
    " " +
    ["B", "KiB", "MiB", "GiB"][n]
  );
}
