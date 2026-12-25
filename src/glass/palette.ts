export type Palette = {
  accent: string;
  background: string;
  panel: string;
  incoming: string;
  outgoing: string;
  text: string;
  muted: string;
  light: boolean;
};
const palette = (
  accent: string,
  background: string,
  panel: string,
  incoming: string,
  outgoing: string,
  light = false,
): Palette => ({
  accent,
  background,
  panel,
  incoming,
  outgoing,
  light,
  text: light ? "#142635" : "#f2f5fa",
  muted: light ? "#4d6070" : "#a9b9c7",
});
export const studioPresets = {
  "Liquid Midnight": palette(
    "#72bbeb",
    "#101e31",
    "#192a40",
    "#26394c",
    "#275572",
  ),
  "Arctic Glass": palette(
    "#227499",
    "#dce9ed",
    "#f3fafb",
    "#f5fbfc",
    "#bce1ed",
    true,
  ),
  Obsidian: palette("#afb5c3", "#111216", "#1e2026", "#2a2d34", "#3f454f"),
  Aurora: palette("#78c7b0", "#0e232a", "#173039", "#253e44", "#275849"),
  "OLED Black": palette("#6ebdf2", "#000000", "#090909", "#202020", "#123549"),
  "Classic Telegram": palette(
    "#2677a5",
    "#c5d9d5",
    "#f0f6f7",
    "#ffffff",
    "#d9efd0",
    true,
  ),
  "macOS Native": palette(
    "#7faef9",
    "#242831",
    "#313540",
    "#3b414b",
    "#2c5084",
  ),
  "Cyber Glass": palette("#88bdd6", "#101e24", "#1a2b35", "#233843", "#304d64"),
  "Minimal White": palette(
    "#295e7c",
    "#ebedf0",
    "#fafbfc",
    "#ffffff",
    "#dce9f0",
    true,
  ),
  "Frosted Titanium": palette(
    "#8cb6c9",
    "#222b31",
    "#303940",
    "#3a454b",
    "#3c5661",
  ),
} as const;
export const legacyPresets = {
  Night: palette("#40a7e3", "#101b26", "#172433", "#203142", "#275371"),
  Tinted: palette("#91a9e8", "#181b2a", "#24283a", "#30354b", "#414f79"),
  OLED: palette("#52b4ef", "#080808", "#141414", "#222222", "#173c53"),
  "Classic Blue": palette(
    "#58b4ed",
    "#0e2237",
    "#18324a",
    "#24435c",
    "#245e80",
  ),
} as const;
export const themes = { ...legacyPresets, ...studioPresets };
export type ThemeName = keyof typeof themes;
export const performanceLevels = [
  "Ультра",
  "Баланс",
  "PERFORMANCE",
  "Максимум FPS",
] as const;
export function qualityOf(
  value: unknown,
): "ultra" | "balanced" | "performance" | "potato" {
  if (value === "Ультра" || value === "ULTRA") return "ultra";
  if (value === "PERFORMANCE") return "performance";
  if (value === "Максимум FPS" || value === "POTATO") return "potato";
  return "balanced";
}
export const fonts = {
  system: 'system-ui,-apple-system,"Segoe UI",sans-serif',
  humanist: 'Optima,Candara,"Segoe UI",sans-serif',
  mono: "ui-monospace,Menlo,Consolas,monospace",
};
