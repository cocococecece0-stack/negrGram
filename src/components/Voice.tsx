import { useMessageText } from "../features/messages/useMessageText";
import { useRef, useState, useEffect } from "react";
import { Mic, Pause, Play, Send, Square, X } from "lucide-react";
import Recorder from "opus-recorder";
import encoderPath from "opus-recorder/dist/encoderWorker.min.js?url";
import { useClientLabels } from "./clientLabels";
import { sameSession, sessionOf } from "../store/session";
import { td, set, get } from "../store/useAppStore";
const clock = (t: number) =>
  Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
export function Player({
  url,
  circle = false,
  seconds,
  onPlay,
}: {
  url: string;
  circle?: boolean;
  seconds: number;
  onPlay?: () => void;
}) {
  const mt = useMessageText();
  const ref = useRef<HTMLMediaElement | null>(null);
  const label = useClientLabels();
  const Media = circle ? "video" : "audio";
  const [pos, seek] = useState(0),
    [playing, play] = useState(false),
    [speed, rate] = useState(1);
  const [fallback, converted] = useState(""),
    [failed, fail] = useState(false),
    [busy, loading] = useState(false);
  const job = useRef<AbortController | null>(null),
    object = useRef("");
  useEffect(() => {
    converted("");
    fail(false);
    loading(false);
    seek(0);
    play(false);
    return () => {
      job.current?.abort();
      job.current = null;
      if (object.current) {
        URL.revokeObjectURL(object.current);
        object.current = "";
      }
    };
  }, [url]);
  // Let React commit the new src *before* calling play(). An imperative src
  // assignment followed by a render can reload the resource mid-play in WebView2.
  useEffect(() => {
    if (!fallback || !ref.current || fallback !== object.current) return;
    let live = true;
    ref.current.play().catch((e: unknown) => {
      if (
        live &&
        !(
          e instanceof DOMException &&
          ["NotAllowedError", "AbortError"].includes(e.name)
        )
      )
        fail(true);
    });
    return () => {
      live = false;
    };
  }, [fallback]);
  async function start() {
    const a = ref.current;
    if (!a || job.current) return;
    if (playing) {
      a.pause();
      return;
    }
    fail(false);
    try {
      await a.play();
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      if (
        circle ||
        fallback ||
        (e instanceof DOMException && e.name === "NotAllowedError")
      ) {
        fail(true);
        return;
      }
    }
    const controller = new AbortController();
    job.current = controller;
    loading(true);
    try {
      const { decodeVoice } = await import("./opusFallback");
      const bytes = await decodeVoice(url, controller.signal);
      if (controller.signal.aborted) return;
      object.current = URL.createObjectURL(bytes);
      converted(object.current);
    } catch {
      if (!controller.signal.aborted) fail(true);
    } finally {
      if (job.current === controller) {
        job.current = null;
        loading(false);
      }
    }
  }
  return (
    <div className="player">
      <Media
        playsInline
        className={circle ? "circle" : ""}
        ref={(el) => {
          ref.current = el;
        }}
        preload="metadata"
        src={fallback || url}
        onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
        onPlaying={() => {
          play(true);
          onPlay?.();
        }}
        onEnded={() => {
          play(false);
          seek(0);
        }}
        onPause={() => play(false)}
      />
      <button
        title={playing ? mt("Пауза") : mt("Воспроизвести")}
        aria-busy={busy}
        disabled={busy}
        onClick={start}
      >
        {playing ? <Pause /> : <Play />}
      </button>
      <input
        aria-label={mt("Позиция")}
        type="range"
        min={0}
        max={seconds || 1}
        step={0.05}
        value={pos}
        onChange={(e) => {
          if (!ref.current || !Number.isFinite(ref.current.duration)) return;
          ref.current.currentTime = +e.target.value;
          seek(+e.target.value);
        }}
      />
      <small>
        {clock(pos)} / {clock(seconds || 0)}
      </small>
      {busy && <small role="status">{label("loading")}</small>}
      {failed && (
        <small className="player-error" role="status">
          {label("playback")}
        </small>
      )}
      <button
        onClick={() => {
          let next = speed === 2 ? 1 : speed + 0.5;
          ref.current!.playbackRate = next;
          rate(next);
        }}
      >
        {speed}×
      </button>
    </div>
  );
}
export function Voice({ chat }: { chat: number }) {
  const mt = useMessageText();
  const rec = useRef<Recorder | null>(null),
    timer = useRef(0),
    begin = useRef(0),
    held = useRef(0);
  const mounted = useRef(true),
    sending = useRef(false);
  const [stage, change] = useState("idle"),
    [time, elapsed] = useState(0),
    [clip, preview] = useState<Blob>(),
    [url, show] = useState("");
  function dispose() {
    window.clearInterval(timer.current);
    const r = rec.current;
    rec.current = null;
    if (r) {
      r.close();
      td("sendChatAction", {
        chat_id: chat,
        action: { "@type": "chatActionCancel" },
      });
    }
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      dispose();
    };
  }, []);
  useEffect(() => {
    if (clip) {
      const u = URL.createObjectURL(clip);
      show(u);
      return () => URL.revokeObjectURL(u);
    }
  }, [clip]);
  function reset() {
    dispose();
    preview(undefined);
    show("");
    change("idle");
    elapsed(0);
  }
  function fail(e: unknown) {
    reset();
    set({ error: mt("Микрофон ·") + " " + String(e) });
  }
  function stop() {
    if (!rec.current) return;
    clearInterval(timer.current);
    change("encoding");
    elapsed(Math.max(1, Math.round((Date.now() - begin.current) / 1000)));
    rec.current.stop().catch(fail);
  }
  async function record() {
    try {
      change("waiting");
      const r = new Recorder({
        encoderPath,
        numberOfChannels: 1,
        encoderSampleRate: 48000,
        encoderBitRate: 32000,
      });
      rec.current = r;
      r.ondataavailable = (data) => {
        if (rec.current !== r) return;
        preview(
          new Blob([new Uint8Array(data)], { type: "audio/ogg; codecs=opus" }),
        );
        change("preview");
        dispose();
      };
      await r.start();
      if (rec.current !== r) {
        r.close();
        return;
      }
      begin.current = Date.now();
      change("recording");
      const action = () =>
        td("sendChatAction", {
          chat_id: chat,
          action: { "@type": "chatActionRecordingVoiceNote" },
        });
      action();
      timer.current = window.setInterval(() => {
        const n = Math.floor((Date.now() - begin.current) / 1000);
        elapsed(n);
        if (n >= 600) stop();
        else if (n % 4 === 0) action();
      }, 1000);
    } catch (e) {
      fail(e);
    }
  }
  async function send() {
    if (!clip || sending.current || get().current !== chat) return;
    const source = sessionOf(get().security);
    if (!source) return;
    sending.current = true;
    change("sending");
    try {
      const data = new Uint8Array(await clip.arrayBuffer());
      if (
        !mounted.current ||
        !sameSession(source, sessionOf(get().security)) ||
        get().current !== chat ||
        get().switching !== null ||
        get().security.locked
      )
        return;
      let raw = "";
      for (let i = 0; i < data.length; i += 8192)
        raw += String.fromCharCode(...data.subarray(i, i + 8192));
      let rejected = false;
      await td(
        "voice",
        { audio: btoa(raw), duration: time, chat_id: chat },
        (error) => {
          rejected = true;
          set({ error: String(error) });
        },
      );
      if (mounted.current) {
        if (rejected) change("preview");
        else reset();
      }
    } catch (e) {
      if (mounted.current) {
        change("preview");
        set({ error: String(e) });
      }
    } finally {
      sending.current = false;
    }
  }
  return (
    <>
      <button
        title={mt("Голосовое сообщение")}
        disabled={stage !== "idle"}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          held.current = Date.now();
          record();
        }}
        onPointerUp={() => {
          if (stage === "recording" && Date.now() - held.current > 500) stop();
        }}
        onClick={(e) => {
          if (!e.detail) record();
        }}
      >
        <Mic />
      </button>
      {stage !== "idle" && (
        <div className="voice">
          <button title={mt("Отменить")} onClick={reset}>
            <X />
          </button>
          {url ? (
            <>
              <Player url={url} seconds={time} />
              <button
                className="primary"
                disabled={stage === "sending"}
                title={mt("Отправить голосовое")}
                onClick={send}
              >
                <Send />
              </button>
            </>
          ) : stage === "recording" ? (
            <button title={mt("Остановить")} onClick={stop}>
              <Square color="#ff878d" />
              {mt("Запись ·")} {clock(time)}
            </button>
          ) : (
            <span>{mt("Подготовка…")}</span>
          )}
        </div>
      )}
    </>
  );
}
