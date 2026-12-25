import {
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
  type HTMLAttributes,
} from "react";
import { useAppStore as useApp } from "../store/useAppStore";
import { themeVariables, wallpaperUrl } from "./theme";
import { builtinWall } from "./wallpapers";
import { qualityOf } from "./palette";
import { attachSurface, openGlass, type Optics } from "./engine";
import "./theme.css";
const clamp = (x: unknown, lo: number, hi: number, fallback: number) =>
  typeof x === "number" && Number.isFinite(x)
    ? Math.min(hi, Math.max(lo, x))
    : fallback;
function Lens({ config }: { config: Optics }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    current = useRef(config),
    api = useRef<ReturnType<typeof openGlass>>(null);
  current.current = config;
  useEffect(() => {
    const c = canvas.current!;
    function start() {
      api.current?.close();
      api.current = openGlass(c, current.current);
      if (!api.current) {
        c.hidden = true;
        document.documentElement.dataset.glassRenderer = "frosted";
      }
    }
    start();
    c.addEventListener("webglcontextrestored", start);
    return () => {
      c.removeEventListener("webglcontextrestored", start);
      api.current?.close();
      api.current = null;
      // Release the device surface immediately when switching to a CPU profile.
      if (!c.isConnected)
        c.getContext("webgl")
          ?.getExtension("WEBGL_lose_context")
          ?.loseContext();
    };
  }, []);
  useEffect(() => {
    api.current?.update(config);
  }, [config]);
  return <canvas aria-hidden="true" ref={canvas} className="optical-rims" />;
}
export function Wallpaper() {
  const s = useApp((x) => x.settings),
    locked = useApp((x) => x.security.locked),
    switching = useApp((x) => x.switching !== null);
  const wall = useMemo(
    () =>
      locked || switching
        ? ""
        : wallpaperUrl(s.wallpaper) || builtinWall(s.wallPreset),
    [s.wallpaper, s.wallPreset, locked, switching],
  );
  const quality = qualityOf(s.performance),
    vars = themeVariables(s);
  const haveLens =
    !locked &&
    !switching &&
    (quality === "ultra" || quality === "balanced") &&
    s.optics !== 0;
  return (
    <>
      <div
        className="wall"
        aria-hidden="true"
        style={
          wall
            ? {
                backgroundImage:
                  'linear-gradient(#08121d48,#08121d64),url("' + wall + '")',
              }
            : undefined
        }
      />
      {haveLens && (
        <Lens
          config={{
            quality,
            wallpaper: wall,
            bg: vars.bg,
            accent: vars.accent,
            incoming: vars.incoming,
            strength: clamp(s.optics, 0, 100, 45),
            fringe: clamp(s.fringe, 0, 100, 0),
            wallBlur: clamp(s.wallBlur, 0, 18, 0),
            flat: s.theme === "OLED" || s.theme === "OLED Black",
            motion: s.motion !== 0,
          }}
        />
      )}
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
  const node = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (node.current && !className.split(" ").includes("pill"))
      return attachSurface(node.current);
  }, [Tag, className]);
  return (
    <Tag
      {...props}
      ref={(el) => {
        node.current = el;
      }}
      className={"liquid " + className}
      data-follow={follow || undefined}
    >
      {children}
    </Tag>
  );
}
