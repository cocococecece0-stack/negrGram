export const themes = {
  Night: {
    accent: "#40a7e3",
    background: "#101b26",
    panel: "#172433",
    incoming: "#203142",
    outgoing: "#275371",
  },
  Tinted: {
    accent: "#91a9e8",
    background: "#181b2a",
    panel: "#24283a",
    incoming: "#30354b",
    outgoing: "#414f79",
  },
  OLED: {
    accent: "#52b4ef",
    background: "#080808",
    panel: "#141414",
    incoming: "#222222",
    outgoing: "#173c53",
  },
  "Classic Blue": {
    accent: "#58b4ed",
    background: "#0e2237",
    panel: "#18324a",
    incoming: "#24435c",
    outgoing: "#245e80",
  },
} as const;
export type ThemeName = keyof typeof themes;
const bounded = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
const color = (value: unknown, fallback: string) =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;

// Custom wallpapers are restricted to local raster data, not remote URLs or SVG.
export const MAX_WALLPAPER_BYTES = 3 * 1024 * 1024;
export function wallpaperUrl(value: unknown) {
  return typeof value === "string" &&
    value.length <= Math.ceil((MAX_WALLPAPER_BYTES * 4) / 3) + 100 &&
    /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value)
    ? value
    : "";
}
export function themeVariables(settings: Record<string, unknown>) {
  const preset = Object.hasOwn(themes, String(settings.theme))
    ? themes[settings.theme as ThemeName]
    : themes.Night;
  const fast = settings.performance === "Максимум FPS";
  const background = color(settings.background, preset.background);
  const alpha = fast ? 1 : bounded(settings.glass, 84, 40, 100) / 100;
  return {
    accent: color(settings.accent, preset.accent),
    bg: background,
    "chat-bg": background,
    panel: preset.panel,
    incoming: preset.incoming,
    outgoing: preset.outgoing,
    text: "#f2f5fa",
    muted: "#a6b5c5",
    alpha,
    blur: (fast ? 0 : bounded(settings.blur, 22, 0, 48)) + "px",
    radius: bounded(settings.radius, 15, 10, 20) + "px",
    font: bounded(settings.font, 15, 12, 24) + "px",
    scale: bounded(settings.scale, 100, 85, 130) / 100,
  };
}
export function applyTheme(settings: Record<string, unknown>) {
  const root = document.documentElement;
  root.dataset.mode = String(settings.performance || "Баланс");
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
