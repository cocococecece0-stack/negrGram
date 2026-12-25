import { boundedRaster } from "./raster";
import { fonts, qualityOf, themes, type ThemeName } from "./palette";
export { themes, type ThemeName } from "./palette";
const bounded = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
const color = (value: unknown, fallback: string) =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;

// Custom wallpapers are restricted to local raster data, not remote URLs or SVG.
export const MAX_WALLPAPER_BYTES = 3 * 1024 * 1024;
export function wallpaperUrl(value: unknown) {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > Math.ceil((MAX_WALLPAPER_BYTES * 4) / 3) + 40
  )
    return "";
  const split = value.indexOf(",");
  const header = value.slice(0, split),
    encoded = value.slice(split + 1);
  const mime = {
    "data:image/jpeg;base64": "image/jpeg",
    "data:image/png;base64": "image/png",
    "data:image/webp;base64": "image/webp",
  }[header];
  return mime &&
    encoded.length <= 4 * 1024 * 1024 &&
    boundedRaster(mime, encoded)
    ? value
    : "";
}
export function themeVariables(settings: Record<string, unknown>) {
  const preset = Object.hasOwn(themes, String(settings.theme))
    ? themes[settings.theme as ThemeName]
    : themes.Night;
  const quality = qualityOf(settings.performance);
  const fast = quality === "potato" || quality === "performance";
  const background = color(settings.background, preset.background);
  const alpha = fast ? 1 : bounded(settings.glass, 84, 40, 100) / 100;
  return {
    accent: color(settings.accent, preset.accent),
    bg: background,
    "chat-bg": background,
    panel: color(settings.panelTint, preset.panel),
    incoming: color(settings.incomingColor, preset.incoming),
    outgoing: color(settings.outgoingColor, preset.outgoing),
    text: preset.text,
    muted: preset.muted,
    "icon-weight":
      settings.iconStyle === "fine"
        ? 1.45
        : settings.iconStyle === "bold"
          ? 2.5
          : 2,
    "font-family":
      fonts[
        Object.hasOwn(fonts, String(settings.typeface))
          ? (settings.typeface as keyof typeof fonts)
          : "system"
      ],
    "bubble-space": bounded(settings.messageGap, 8, 4, 16) + "px",
    "row-height": bounded(settings.rowHeight, 64, 54, 76) + "px",
    "avatar-size": bounded(settings.avatarSize, 44, 32, 48) + "px",
    "wall-soften": bounded(settings.wallBlur, 0, 0, 18) + "px",
    "motion-time":
      (quality === "potato" ? 0 : bounded(settings.motion, 100, 0, 130) * 1.6) +
      "ms",
    alpha,
    blur: (fast ? 0 : bounded(settings.blur, 22, 0, 48)) + "px",
    radius: bounded(settings.radius, 15, 8, 24) + "px",
    font: bounded(settings.font, 15, 12, 24) + "px",
    scale: bounded(settings.scale, 100, 85, 130) / 100,
  };
}
export function applyTheme(settings: Record<string, unknown>) {
  const root = document.documentElement;
  root.dataset.mode = String(settings.performance || "Баланс");
  root.dataset.quality = qualityOf(settings.performance);
  root.dataset.motion = settings.motion === 0 ? "off" : "on";
  root.style.colorScheme = themes[
    Object.hasOwn(themes, String(settings.theme))
      ? (settings.theme as ThemeName)
      : "Night"
  ].light
    ? "light"
    : "dark";
  root.dataset.theme = Object.hasOwn(themes, String(settings.theme))
    ? String(settings.theme)
    : "Night";
  for (const [key, value] of Object.entries(themeVariables(settings)))
    root.style.setProperty("--" + key, String(value));
}

// Upgrade only the old bundled visual defaults, not the user's privacy settings
// or a deliberately customised palette. New installations already use Night.
export function migrateTheme(settings: Record<string, unknown>) {
  if (!settings || typeof settings !== "object" || Array.isArray(settings))
    return { theme: "Night" };
  if (Object.hasOwn(themes, String(settings.theme))) return settings;
  const old: Record<string, unknown> = { ...settings, theme: "Night" };
  if (settings.accent === "#258ae0") old.accent = themes.Night.accent;
  if (settings.background === "#413266")
    old.background = themes.Night.background;
  if (settings.scale === 115) old.scale = 100;
  if (settings.font === 17) old.font = 15;
  if (settings.radius === 21) old.radius = 15;
  if (settings.blur === 24) old.blur = 22;
  delete old.refraction;
  return old;
}
