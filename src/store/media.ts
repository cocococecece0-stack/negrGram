import { useEffect, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { td, TD, get, useAppStore as useApp } from "./useAppStore";
import { displayPath, privateMediaPath, mediaMime } from "./mediaFormat";
import { completedPath } from "./mediaFiles";
import { sessionOf, sameSession, type Session } from "./session";

const cache = new Map<string, Blob>();
const pending = new Map<string, Promise<Blob>>();
const budget = 32 * 1024 * 1024;
let used = 0;
function activeSession(session: Session | null) {
  const state = get();
  return (
    sameSession(session, sessionOf(state.security)) &&
    !state.security.locked &&
    state.switching === null
  );
}
function source(path: string) {
  if (!path) return "";
  try {
    // Tauri chooses asset:// or http(s)://asset.localhost according to the
    // platform. Never construct these URLs by hand or expose a file:// URL.
    const native=displayPath(path);
    return native ? convertFileSrc(native) : "";
  } catch {
    return "";
  }
}
async function media(url: string, cacheKey: string, session: Session, fileId:number, secure:boolean, hint:string) {
  const hit = cache.get(cacheKey);
  if (hit) {
    cache.delete(cacheKey);
    cache.set(cacheKey, hit);
    return hit;
  }
  let job = pending.get(cacheKey);
  if (!job) {
    job = (async()=>{
        let raw:Blob;
        try {
          if (secure) throw Error("TDLib secure cache");
          const response=await fetch(url);
          if(!response.ok) throw Error(response.statusText);
          raw=await response.blob();
          if(!raw.size)throw Error("Пустой ответ");
        } catch(e) {
          if(!activeSession(session))throw e;
          const bytes=await invoke<ArrayBuffer>("playback_bytes",{session,fileId});
          if(!bytes?.byteLength)throw e;
          raw=new Blob([bytes]);
        }
        const head=new Uint8Array(await raw.slice(0,32).arrayBuffer());
        const mime=mediaMime(head,hint || raw.type);
        const blob=raw.slice(0,raw.size,mime);
        if (blob.size <= budget && activeSession(session)) {
          cache.set(cacheKey, blob);
          used += blob.size;
          while (used > budget || cache.size > 256) {
            const key = cache.keys().next().value!;
            used -= cache.get(key)!.size;
            cache.delete(key);
          }
        }
        return blob;
      })()
      .finally(() => pending.delete(cacheKey));
    pending.set(cacheKey, job);
  }
  return job;
}
function useSource(f?: TD) {
  const path = useApp((s) => completedPath(f, s.files));
  const generation = useApp((s) =>
    !s.security.locked && s.switching === null
      ? (s.security.generation as string | undefined)
      : undefined,
  );
  const slot = useApp((s) => s.security.slot as number);
  const session = sessionOf({ slot, generation });
  const revision = useApp((s) => s.files.get(f?.id)?.revision || 0);
  const key =
    generation && f?.id
      ? JSON.stringify([slot, generation, f.id, path, revision])
      : "";
  return { path, key, session };
}
export function useMedia(f?: TD, auto = true, hint = "") {
  const { path, key, session } = useSource(f);
  const [entry, setEntry] = useState({ url: "", key: "" });
  const requestDownload = !path && auto;
  useEffect(() => {
    if (!key || !session) return;
    if (!path) {
      if (f?.id && requestDownload)
        td("downloadFile", { file_id: f.id, priority: 10 });
      return;
    }
    let active = true,
      object = "";
    const url = source(path);
    if (!url) return;
    const secure=privateMediaPath(path);
    if (!secure && Math.max(f?.size || 0, f?.expected_size || 0) > (hint ? 16 : 5) * 1024 * 1024) {
      setEntry({ url, key });
      return;
    }
    media(url, key, session, f!.id, secure, hint)
      .then((blob) => {
        if (active && activeSession(session)) {
          object = URL.createObjectURL(blob);
          setEntry({ key, url: object });
        }
      })
      .catch(() => {
        if (active && activeSession(session)) setEntry({ key, url });
      });
    return () => {
      active = false;
      if (object) {
        // WebViews may still be completing the old element’s image request.
        if (activeSession(session))
          setTimeout(() => URL.revokeObjectURL(object), 750);
        else URL.revokeObjectURL(object);
      }
    };
  }, [key, requestDownload, hint]);
  return key && entry.key === key ? entry.url : "";
}

// File paths can be perfectly valid but unreachable via a platform WebView's
// asset protocol. The avatar-only fallback asks native code for the validated
// bytes of a known profile-photo file ID, never an arbitrary filesystem path.
const avatarPending = new Map<string, Promise<string>>();
const avatarCache = new Map<string, string>();
let avatarChars = 0;
const avatarBudget = 8 * 1024 * 1024;
const avatarData = (session: Session, fileId: number, key: string) => {
  const hit = avatarCache.get(key);
  if (hit) {
    avatarCache.delete(key);
    avatarCache.set(key, hit);
    return Promise.resolve(hit);
  }
  let job = avatarPending.get(key);
  if (!job) {
    job = invoke<string | null>("avatar_data", { session, fileId })
      .then((data) => {
        if (
          !activeSession(session) ||
          typeof data !== "string" ||
          data.length > avatarBudget ||
          !/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(data)
        )
          return "";
        avatarCache.set(key, data);
        avatarChars += data.length;
        while (avatarChars > avatarBudget || avatarCache.size > 256) {
          const first = avatarCache.keys().next().value!;
          avatarChars -= avatarCache.get(first)!.length;
          avatarCache.delete(first);
        }
        return data;
      })
      .catch(() => "")
      .finally(() => avatarPending.delete(key));
    avatarPending.set(key, job);
  }
  return job;
};
export function useAvatar(f?: TD) {
  const { path, key, session } = useSource(f);
  const knownIncomplete = useApp(
    (s) => !!f?.id && s.files.get(f.id)?.path === "",
  );
  const [failedAsset, failAsset] = useState("");
  const [failedData, failData] = useState("");
  const [fallback, setFallback] = useState({ key: "", url: "" });
  const primary = key && path && !privateMediaPath(path) && failedAsset !== key ? source(path) : "";
  useEffect(() => {
    if (!key || !session || primary || knownIncomplete || !f?.id) return;
    let active = true;
    // Also recover a photo whose completed path was evicted from the bounded
    // JS file cache: native code still knows the avatar ID.
    avatarData(session, f.id, key).then((url) => {
      if (active && activeSession(session)) setFallback({ key, url });
    });
    return () => {
      active = false;
    };
  }, [key, primary, knownIncomplete]);
  const url =
    primary ||
    (!knownIncomplete && failedData !== key && fallback.key === key
      ? fallback.url
      : "");
  return {
    url,
    onError: () => {
      if (primary) failAsset(key);
      else failData(key);
    },
  };
}

// Drop bytes as soon as a process retires an account (or the local PIN locks).
// In-flight promises also check current generation before caching their result.
useApp.subscribe((next, prev) => {
  if (
    next.security.generation !== prev.security.generation ||
    next.security.slot !== prev.security.slot ||
    (next.security.locked && !prev.security.locked)
  ) {
    cache.clear();
    avatarCache.clear();
    used = 0;
    avatarChars = 0;
  }
});
