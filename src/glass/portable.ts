// A theme never contains accounts, archive rules, paths, URLs, scripts, or CSS.
// Schema is intentionally explicit; JSON is data, never an executable stylesheet.
import { fonts, performanceLevels, themes } from "./palette";
import { MAX_WALLPAPER_BYTES, wallpaperUrl } from "./theme";

export class ThemeFileError extends Error {
  constructor(public readonly key: "tooLarge" | "schema" | "invalid") {
    super(key);
    this.name = "ThemeFileError";
  }
}
export const numericRules = {
  glass: [40, 100, 84],
  blur: [0, 48, 22],
  radius: [8, 24, 15],
  font: [12, 24, 15],
  scale: [85, 130, 100],
  optics: [0, 100, 45],
  fringe: [0, 100, 0],
  wallBlur: [0, 18, 0],
  rowHeight: [54, 76, 64],
  avatarSize: [32, 48, 44],
  messageGap: [4, 16, 8],
  motion: [0, 130, 100],
} as const;
const colors = [
  "accent",
  "background",
  "panelTint",
  "incomingColor",
  "outgoingColor",
];
const keys = new Set([
  ...Object.keys(numericRules),
  ...colors,
  "theme",
  "performance",
  "typeface",
  "iconStyle",
  "wallPreset",
  "wallpaper",
]);
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const valid = (k: string, v: unknown) => {
  if (Object.hasOwn(numericRules, k)) {
    const [lo, hi] = numericRules[k as keyof typeof numericRules];
    return Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  }
  if (colors.includes(k))
    return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
  if (k === "theme") return typeof v === "string" && Object.hasOwn(themes, v);
  if (k === "wallPreset") return v === "plain" || v === "tide" || v === "dune";
  if (k === "iconStyle") return v === "fine" || v === "regular" || v === "bold";
  if (k === "typeface") return typeof v === "string" && Object.hasOwn(fonts, v);
  if (k === "performance")
    return [...performanceLevels, "BALANCED", "POTATO", "ULTRA"].includes(
      String(v),
    );
  if (k === "wallpaper") {
    if (v === "") return true;
    return Boolean(wallpaperUrl(v));
  }
  return false;
};
export const MAX_THEME_BYTES = Math.ceil((4 * MAX_WALLPAPER_BYTES) / 3) + 16384;
export function importTheme(raw: string): Record<string, unknown> {
  if (raw.length > MAX_THEME_BYTES) throw new ThemeFileError("tooLarge");
  const doc: unknown = JSON.parse(raw);
  if (
    !object(doc) ||
    Object.keys(doc).length !== 3 ||
    doc.format !== "negrGram.theme" ||
    doc.version !== 1 ||
    !object(doc.appearance) ||
    !valid("theme", doc.appearance.theme)
  )
    throw new ThemeFileError("schema");
  for (const [k, v] of Object.entries(doc.appearance))
    if (!keys.has(k) || !valid(k, v)) throw new ThemeFileError("invalid");
  // Clear old optional overrides when loading a theme without them.
  return {
    panelTint: "",
    incomingColor: "",
    outgoingColor: "",
    wallpaper: "",
    typeface: "system",
    iconStyle: "regular",
    wallPreset: "plain",
    performance: "Баланс",
    ...Object.fromEntries(
      Object.entries(numericRules).map(([k, r]) => [k, r[2]]),
    ),
    accent: themes[doc.appearance.theme as keyof typeof themes].accent,
    background: themes[doc.appearance.theme as keyof typeof themes].background,
    ...doc.appearance,
  };
}
export function exportTheme(settings: Record<string, unknown>) {
  const appearance: Record<string, unknown> = { theme: "Night" };
  for (const k of keys) if (valid(k, settings[k])) appearance[k] = settings[k];
  return { format: "negrGram.theme", version: 1, appearance } as const;
}
