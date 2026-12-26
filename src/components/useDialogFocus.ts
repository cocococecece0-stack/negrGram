import { useEffect, type RefObject } from "react";
export function useDialogFocus(
  ref: RefObject<HTMLElement | null>,
  route: string,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !route) return;
    const previous = document.activeElement;
    const controls = () =>
      Array.from(
        el.querySelectorAll<HTMLElement>(
          'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,a[href],[tabindex="0"]',
        ),
      ).filter((n) => n.getClientRects().length && !n.hidden);
    if (!el.contains(document.activeElement))
      controls()[0]?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const all = controls(),
        first = all[0],
        last = all.at(-1);
      if (!first || !last) return;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !el.contains(active))) {
        e.preventDefault();
        last.focus();
      }
      if (!e.shiftKey && (active === last || !el.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener("keydown", key);
    return () => {
      el.removeEventListener("keydown", key);
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, [ref, route]);
}
