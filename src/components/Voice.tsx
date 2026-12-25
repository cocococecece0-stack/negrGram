import { useMessageText } from "../features/messages/useMessageText";
import { useRef, useState, useEffect } from "react";
import { Mic, Pause, Play, Send, Square, X } from "lucide-react";
import Recorder from "opus-recorder";
import encoderPath from "opus-recorder/dist/encoderWorker.min.js?url";
import { td, set } from "../store/useAppStore";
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
  const Media = circle ? "video" : "audio";
  const [pos, seek] = useState(0),
    [playing, play] = useState(false),
    [speed, rate] = useState(1);
  return (
    <div className="player">
      <Media
        playsInline
        className={circle ? "circle" : ""}
        ref={(el) => {
          ref.current = el;
        }}
        src={url}
        onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
        onPlaying={() => {
          play(true);
          onPlay?.();
        }}
        onPause={() => play(false)}
      />
      <button
        title={playing ? mt("Пауза") : mt("Воспроизвести")}
        onClick={() => {
          let a = ref.current!;
          if (playing) a.pause();
          else
            a.play().catch(() =>
              set({ error: mt("Не удалось воспроизвести запись") }),
            );
        }}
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
          ref.current!.currentTime = +e.target.value;
          seek(+e.target.value);
        }}
      />
      <small>{clock(pos || seconds)}</small>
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
  useEffect(() => dispose, []);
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
    if (!clip) return;
    const data = new Uint8Array(await clip.arrayBuffer());
    let raw = "";
    for (let i = 0; i < data.length; i += 8192)
      raw += String.fromCharCode(...data.subarray(i, i + 8192));
    await td("voice", { audio: btoa(raw), duration: time, chat_id: chat });
    reset();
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
