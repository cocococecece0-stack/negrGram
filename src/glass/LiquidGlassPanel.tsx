import {
  useLayoutEffect,
  useRef,
  type ReactNode,
  type HTMLAttributes,
} from "react";
import { useAppStore as useApp } from "../store/useAppStore";
import { refract } from "./optics";
import { paint } from "./wallpaper";
let texture: ImageData | undefined;
const panels = new Set<() => void>();
export function Wallpaper() {
  const ref = useRef<HTMLCanvasElement>(null);
  const accent = useApp((s) => s.settings.accent),
    base = useApp((s) => s.settings.background),
    fast = useApp((s) => s.settings.performance === "Максимум FPS");
  useLayoutEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        texture = undefined;
        if (ref.current && !fast)
          try {
            texture = paint(ref.current, accent, base);
          } catch {
            ref.current.width = 0;
          }
        panels.forEach((draw) => draw());
      });
    };
    update();
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
      texture = undefined;
    };
  }, [accent, base, fast]);
  return fast ? null : (
    <>
      <canvas ref={ref} className="wall" aria-hidden />
      <div className="aurora" aria-hidden />
    </>
  );
}
type Props = HTMLAttributes<HTMLElement> & {
  as?: "header" | "nav" | "aside" | "section" | "div" | "span";
  children?: ReactNode;
  follow?: string;
};
export function LiquidGlassPanel({
  as: Tag = "div",
  className = "",
  children,
  follow,
  ...props
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fast = useApp((s) => s.settings.performance === "Максимум FPS");
  const radius = useApp((s) => s.settings.radius),
    strength = useApp((s) => s.settings.refraction),
    scale = useApp((s) => s.settings.scale);
  useLayoutEffect(() => {
    const canvas = ref.current,
      host = canvas?.parentElement;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    const tabs = follow ? host.parentElement : null;
    let raf = 0,
      shine = 0;
    function draw() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!canvas || !host) return;
        if (tabs) {
          const tab = tabs.querySelector<HTMLElement>("button.active");
          if (tab) {
            host.style.left = tab.offsetLeft + "px";
            host.style.width = tab.offsetWidth + "px";
          }
        }
        if (!texture || !ctx || !strength) {
          canvas.width = 0;
          return;
        }
        const rect = host.getBoundingClientRect();
        const w = host.clientWidth,
          h = host.clientHeight;
        if (!w || !h || w * h > 16000000) return;
        const r =
          parseFloat(getComputedStyle(host).borderTopLeftRadius) || radius;
        try {
          canvas.width = w;
          canvas.height = h;
          const pixels = ctx.createImageData(w, h);
          refract(
            pixels,
            texture,
            rect.left + 1,
            rect.top + 1,
            r,
            strength / 45,
          );
          ctx.putImageData(pixels, 0, 0);
        } catch {
          canvas.width = 0;
        }
      });
    }
    function point(e: PointerEvent) {
      if (shine) return;
      shine = requestAnimationFrame(() => {
        shine = 0;
        if (!host) return;
        const rect = host.getBoundingClientRect();
        host.style.setProperty("--spot-x", e.clientX - rect.left + "px");
        host.style.setProperty("--spot-y", e.clientY - rect.top + "px");
      });
    }
    function settled(e: Event) {
      if (e.target === host) draw();
    }
    panels.add(draw);
    const obs = new ResizeObserver(draw);
    obs.observe(host);
    if (tabs) {
      obs.observe(tabs);
      tabs.addEventListener("scrollend", draw);
    }
    host.addEventListener("pointermove", point);
    host.addEventListener("animationend", settled);
    host.addEventListener("transitionend", settled);
    draw();
    return () => {
      obs.disconnect();
      panels.delete(draw);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(shine);
      host.removeEventListener("pointermove", point);
      host.removeEventListener("animationend", settled);
      host.removeEventListener("transitionend", settled);
      tabs?.removeEventListener("scrollend", draw);
    };
  }, [fast, radius, strength, scale, follow]);
  return (
    <Tag {...props} className={"liquid " + className}>
      {!fast && <canvas aria-hidden className="lens" ref={ref} />}
      {children}
    </Tag>
  );
}
