import { useEffect, useRef, type RefObject } from "react";
import { get, read, useAppStore, type TD } from "../store/useAppStore";

/** Data arriving from TDLib is not proof that the person saw a message.
 * Only check mounted, intersecting virtual rows in the foreground window.
 */
export function useDisplayedRead(
  ref: RefObject<HTMLDivElement | null>,
  chat: number,
  messages: TD[],
) {
  const covered = useAppStore((s) =>
    Boolean(
      s.modal ||
      s.viewer ||
      s.mediaId ||
      s.security.locked ||
      s.switching !== null,
    ),
  );
  const state = useRef({ chat: 0, through: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || !chat || covered) return;
    if (state.current.chat !== chat) state.current = { chat, through: 0 };
    let frame = 0;
    const check = () => {
      frame = 0;
      if (
        document.visibilityState !== "visible" ||
        !document.hasFocus() ||
        get().current !== chat
      )
        return;
      const bounds = el.getBoundingClientRect();
      let candidate: TD | undefined;
      for (const node of el.querySelectorAll<HTMLElement>("[data-index]")) {
        const m = messages[Number(node.dataset.index)];
        if (
          !m ||
          m.chat_id !== chat ||
          m.is_outgoing ||
          m.deleted_at ||
          m.id <= state.current.through ||
          m.id <= (candidate?.id || 0)
        )
          continue;
        const r = node.getBoundingClientRect();
        if (
          Math.min(bounds.bottom, r.bottom) - Math.max(bounds.top, r.top) >=
            Math.min(24, r.height) &&
          r.height > 0 &&
          r.width > 0
        )
          candidate = m;
      }
      if (candidate && read(candidate)) state.current.through = candidate.id;
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    queue();
    document.addEventListener("close", queue, true);
    el.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("focus", queue);
    window.addEventListener("resize", queue);
    document.addEventListener("visibilitychange", queue);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("close", queue, true);
      el.removeEventListener("scroll", queue);
      window.removeEventListener("focus", queue);
      window.removeEventListener("resize", queue);
      document.removeEventListener("visibilitychange", queue);
    };
  }, [ref, chat, messages, covered]);
}
