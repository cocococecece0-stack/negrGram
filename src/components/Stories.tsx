import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { set, td, useAppStore as useApp, TD } from "../store/useAppStore";
import { useMedia } from "../store/media";
export function Stories() {
  const chat = useApp((s) => s.viewer),
    items = useApp((s) => s.stories[chat]),
    current = useApp((s) => s.story);
  const [index, move] = useState(0),
    [loaded, ready] = useState(false);
  const id = items?.[index]?.story_id;
  const story =
    current?.id === id && current?.poster_chat_id === chat
      ? current
      : undefined;
  const c = story?.content,
    video = c?.alternative_video || c?.video;
  const url = useMedia(video?.video || c?.photo?.sizes?.at(-1)?.photo);
  const close = () => set({ viewer: 0, story: undefined });
  function next() {
    if (index + 1 < items.length) move(index + 1);
    else close();
  }
  useEffect(() => {
    ready(false);
    if (!id) {
      close();
      return;
    }
    td("getStory", { story_poster_chat_id: chat, story_id: id });
  }, [chat, id]);
  useEffect(() => {
    if (!loaded || !url || !id) return;
    const q = { story_poster_chat_id: chat, story_id: id };
    td("openStory", q);
    const timer = video ? 0 : window.setTimeout(next, 6000);
    return () => {
      clearTimeout(timer);
      td("closeStory", q);
    };
  }, [loaded, url, id]);
  return (
    <div className="overlay story">
      <button onClick={close} className="absolute right-4 top-4">
        <X />
      </button>
      <button disabled={!index} onClick={() => move(index - 1)}>
        <ChevronLeft />
      </button>
      <div>
        <small>
          {index + 1} / {items?.length}
        </small>
        {!url ? (
          <p>Загрузка истории…</p>
        ) : video ? (
          <video
            key={url}
            src={url}
            autoPlay
            controls
            playsInline
            onPlaying={() => ready(true)}
            onEnded={next}
          />
        ) : (
          <img key={url} src={url} onLoad={() => ready(true)} />
        )}
        <p>{story?.caption?.text}</p>
      </div>
      <button onClick={next}>
        <ChevronRight />
      </button>
    </div>
  );
}
