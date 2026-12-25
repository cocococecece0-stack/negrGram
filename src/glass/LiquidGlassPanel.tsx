import { type ReactNode, type HTMLAttributes } from "react";
import { useAppStore as useApp } from "../store/useAppStore";
import { wallpaperUrl } from "./theme";
import "./theme.css";

export function Wallpaper() {
  const wallpaper = useApp((s) => wallpaperUrl(s.settings.wallpaper));
  return (
    <div
      className="wall"
      aria-hidden="true"
      style={
        wallpaper
          ? {
              backgroundImage:
                'linear-gradient(#08121d48,#08121d64),url("' + wallpaper + '")',
            }
          : undefined
      }
    />
  );
}
type Props = HTMLAttributes<HTMLElement> & {
  as?: "header" | "nav" | "aside" | "section" | "div" | "span";
  children?: ReactNode;
  follow?: string;
};

// No per-element canvas, frame loop, observers, or pixel readback. The compositor
// blurs only large UI surfaces, and the FPS mode disables that effect entirely.
export function LiquidGlassPanel({
  as: Tag = "div",
  className = "",
  children,
  follow,
  ...props
}: Props) {
  return (
    <Tag
      {...props}
      className={"liquid " + className}
      data-follow={follow || undefined}
    >
      {children}
    </Tag>
  );
}
