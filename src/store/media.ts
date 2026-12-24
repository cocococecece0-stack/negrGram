import { useEffect, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { td, TD, useAppStore as useApp } from "./useAppStore";
const cache = new Map<string, Blob>();
const pending = new Map<string, Promise<Blob>>();
const budget = 32 * 1024 * 1024;
let used = 0;
async function media(url: string) {
  const hit = cache.get(url);
  if (hit) {
    cache.delete(url);
    cache.set(url, hit);
    return hit;
  }
  let job = pending.get(url);
  if (!job) {
    job = fetch(url)
      .then(async (response) => {
        if (!response.ok) throw Error(response.statusText);
        const blob = await response.blob();
        if (blob.size <= budget) {
          cache.set(url, blob);
          used += blob.size;
          while (used > budget || cache.size > 256) {
            const key = cache.keys().next().value!;
            used -= cache.get(key)!.size;
            cache.delete(key);
          }
        }
        return blob;
      })
      .finally(() => pending.delete(url));
    pending.set(url, job);
  }
  return job;
}
export function useMedia(f?: TD, auto = true) {
  const path =
    useApp((s) => s.files.get(f?.id)) ||
    (f?.local?.is_downloading_completed && f.local.path);
  const [entry, setEntry] = useState({ url: "", path: "" });
  useEffect(() => {
    if (!path) {
      setEntry((old) => (old.url ? { url: "", path: "" } : old));
      if (f?.id && auto) td("downloadFile", { file_id: f.id, priority: 10 });
      return;
    }
    let active = true,
      object = "";
    const url = convertFileSrc(path);
    if (f?.size > 5 * 1024 * 1024) {
      setEntry({ url, path });
      return;
    }
    media(url)
      .then((blob) => {
        if (active) {
          object = URL.createObjectURL(blob);
          setEntry({ path, url: object });
        }
      })
      .catch(() => {
        if (active) setEntry({ path, url });
      });
    return () => {
      active = false;
      if (object) URL.revokeObjectURL(object);
    };
  }, [f?.id, path, auto]);
  return entry.path === path ? entry.url : "";
}
