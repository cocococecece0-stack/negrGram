import type { TD } from "./useAppStore";
export type FilePaths = Map<number, { path: string; revision: number }>;
let revision = 0;

// A present-but-empty entry is authoritative: TDLib may have deleted the
// local copy, while a chat or message still contains its old embedded path.
export function completedPath(file: TD | undefined, files: FilePaths) {
  if (!file || !Number.isSafeInteger(file.id) || file.id <= 0) return "";
  if (files.has(file.id)) return files.get(file.id)?.path || "";
  return file.local?.is_downloading_completed === true &&
    typeof file.local.path === "string"
    ? file.local.path
    : "";
}

export function updateFilePath(files: FilePaths, file: TD) {
  if (
    !Number.isSafeInteger(file.id) ||
    file.id <= 0 ||
    typeof file.local?.is_downloading_completed !== "boolean"
  )
    return files;
  const next = new Map(files);
  const path =
    file.local.is_downloading_completed && typeof file.local.path === "string"
      ? file.local.path
      : "";
  if (files.get(file.id)?.path === path) return files;
  // Distinguish a completely re-downloaded file even when the path is the
  // same. Old object URLs/data-URL fallbacks must not be reused.
  next.delete(file.id);
  next.set(file.id, { path, revision: ++revision });
  while (next.size > 2048) next.delete(next.keys().next().value!);
  return next;
}

function valid(file: TD | undefined): file is TD {
  return !!file && Number.isSafeInteger(file.id) && file.id > 0;
}
export function avatarFile(photo: TD | undefined, files: FilePaths) {
  const candidates = [photo?.small, photo?.big].filter(valid);
  return (
    candidates.find((f) => completedPath(f, files)) ||
    candidates.find((f) => f.local?.can_be_downloaded !== false) ||
    candidates[0]
  );
}

// Inline photos benefit from a smaller photoSize; gallery/export always use
// the largest variant. Don't assume TDLib's photoSize array is sorted.
export function photoFile(photo: TD | undefined, full = false): TD | undefined {
  const sizes: TD[] = Array.isArray(photo?.sizes)
    ? photo.sizes.filter((s: TD) => valid(s?.photo))
    : [];
  if (!sizes.length) return;
  if (sizes.length === 1) return sizes[0].photo;
  const pixels = (s: TD) =>
    Math.max(Number(s.width) || 0, Number(s.height) || 0);
  const bytes = (s: TD) =>
    Math.max(s.photo?.size || 0, s.photo?.expected_size || 0);
  sizes.sort((a, b) => pixels(a) - pixels(b) || bytes(a) - bytes(b));
  if (full) return sizes.at(-1)?.photo;
  const light = sizes.filter((s) => bytes(s) <= 5 * 1024 * 1024);
  const choices = light.length ? light : sizes;
  return (choices.find((s) => pixels(s) >= 480) || choices.at(-1))?.photo;
}

// TDLib minithumbnails are tiny JPEGs, not arbitrary data URLs. Reject
// malformed/oversized payloads rather than letting remote data drive src.
export function miniThumbnail(thumb: TD | undefined) {
  const data = thumb?.data;
  return typeof data === "string" &&
    data.length <= 64 * 1024 &&
    data.startsWith("/9j/") &&
    /^[a-z0-9+/=]+$/i.test(data)
    ? "data:image/jpeg;base64," + data
    : "";
}

export function avatarInitials(title: string | undefined) {
  const words = (title || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const first = (word: string) => Array.from(word)[0];
  return (
    words.length > 1
      ? first(words[0]) + first(words.at(-1)!)
      : Array.from(words[0]).slice(0, 2).join("")
  ).toUpperCase();
}
