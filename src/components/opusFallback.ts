// Local decoder shipped with the recorder. Only used when the native WebView
// cannot play Ogg/Opus. No upload, remote codec service or filesystem access.
import decoder from "opus-recorder/dist/decoderWorker.min.js?url";
import binary from "opus-recorder/dist/decoderWorker.min.wasm?url";
const limit = 8 * 1024 * 1024,
  sampleRate = 16000,
  maxSamples = sampleRate * 600;
function localSource(value: string) {
  const u = new URL(value, location.href);
  return (
    (u.protocol === "blob:" && u.origin === location.origin) ||
    u.protocol === "asset:" ||
    (["http:", "https:"].includes(u.protocol) &&
      u.hostname === "asset.localhost")
  );
}
function wav(parts: Int16Array[], samples: number) {
  const a = new ArrayBuffer(44 + samples * 2),
    d = new DataView(a);
  const str = (off: number, v: string) => {
    for (let i = 0; i < v.length; i++) d.setUint8(off + i, v.charCodeAt(i));
  };
  str(0, "RIFF");
  d.setUint32(4, 36 + samples * 2, true);
  str(8, "WAVEfmt ");
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true);
  d.setUint16(22, 1, true);
  d.setUint32(24, sampleRate, true);
  d.setUint32(28, sampleRate * 2, true);
  d.setUint16(32, 2, true);
  d.setUint16(34, 16, true);
  str(36, "data");
  d.setUint32(40, samples * 2, true);
  let at = 44;
  for (const part of parts)
    for (const val of part) {
      d.setInt16(at, val, true);
      at += 2;
    }
  return new Blob([a], { type: "audio/wav" });
}
export async function decodeVoice(
  src: string,
  signal: AbortSignal,
): Promise<Blob> {
  if (!localSource(src)) throw Error("Not a local recording");
  const response = await fetch(src, { signal });
  if (
    !response.ok ||
    Number(response.headers.get("content-length")) > limit ||
    !response.body
  )
    throw Error("Audio unavailable");
  const reader = response.body.getReader();
  let n = 0;
  const parts: Uint8Array[] = [];
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    n += r.value.length;
    if (n > limit) {
      await reader.cancel();
      throw Error("Audio too large");
    }
    parts.push(r.value);
  }
  const pages = new Uint8Array(n);
  let offset = 0;
  for (const p of parts) {
    pages.set(p, offset);
    offset += p.length;
  }
  // Verify the Ogg identification packet; do not feed unrelated downloads to the decoder.
  const h = 27 + (pages[26] || 0);
  if (
    n < h + 19 ||
    String.fromCharCode(...pages.subarray(0, 4)) !== "OggS" ||
    String.fromCharCode(...pages.subarray(h, h + 8)) !== "OpusHead" ||
    ![1, 2].includes(pages[h + 9])
  )
    throw Error("Not an Opus recording");
  signal.throwIfAborted();
  // Vite fingerprints both files independently. Pass the pinned wasm URL to
  // Emscripten rather than relying on the unhashed filename in its worker.
  const script =
    "self.Module={locateFile:()=>" +
    JSON.stringify(new URL(binary, document.baseURI).href) +
    "};importScripts(" +
    JSON.stringify(new URL(decoder, document.baseURI).href) +
    ");";
  const boot = URL.createObjectURL(
    new Blob([script], { type: "text/javascript" }),
  );
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(boot);
    } catch (e) {
      URL.revokeObjectURL(boot);
      reject(e);
      return;
    }
    const chunks: Int16Array[] = [];
    let samples = 0,
      ended = false;
    const cancel = () => finish(new DOMException("Cancelled", "AbortError"));
    const timer = window.setTimeout(
      () => finish(Error("Decoder timed out")),
      20000,
    );
    function finish(error?: unknown) {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      URL.revokeObjectURL(boot);
      if (error || !samples) reject(error || Error("No audio frames"));
      else resolve(wav(chunks, samples));
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = () => finish(Error("Decoder unavailable"));
    worker.onmessage = (e) => {
      if (e.data === null) {
        finish();
        return;
      }
      const mono = e.data?.[0];
      if (
        !(mono instanceof Float32Array) ||
        samples + mono.length > maxSamples + 4096
      ) {
        finish(Error("Audio too long"));
        return;
      }
      const pcm = new Int16Array(mono.length),
        other = e.data[1];
      for (let i = 0; i < mono.length; i++) {
        const v = other ? (mono[i] + other[i]) * 0.5 : mono[i];
        pcm[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
      }
      samples += mono.length;
      chunks.push(pcm);
    };
    worker.postMessage({
      command: "init",
      decoderSampleRate: 48000,
      outputBufferSampleRate: sampleRate,
      bufferLength: 4096,
    });
    worker.postMessage({ command: "decode", pages }, [pages.buffer]);
    worker.postMessage({ command: "done" });
  });
}
