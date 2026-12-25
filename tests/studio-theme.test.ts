import { it, expect } from "vitest";
import { studioPresets, qualityOf } from "../src/glass/palette";
import {
  exportTheme,
  importTheme,
  MAX_THEME_BYTES,
} from "../src/glass/portable";
import { themeVariables } from "../src/glass/theme";
it("ships ten distinguishable presets and contrast-aware light palettes", () => {
  expect(Object.keys(studioPresets)).toHaveLength(10);
  expect(
    new Set(Object.values(studioPresets).map((p) => p.background)).size,
  ).toBe(10);
  expect(themeVariables({ theme: "Minimal White" })).toMatchObject({
    text: "#142635",
    bg: "#ebedf0",
  });
});
it("exports appearance only and resets missing visual overrides on import", () => {
  const data = exportTheme({
    theme: "Aurora",
    ghost: true,
    phone: "+1",
    optics: 20,
    background: "url(x)",
    typeface: "humanist",
    accent: "#34ff44",
  });
  expect(data.appearance).toEqual({
    theme: "Aurora",
    optics: 20,
    typeface: "humanist",
    accent: "#34ff44",
  });
  expect(importTheme(JSON.stringify(data))).toMatchObject({
    ...data.appearance,
    panelTint: "",
    wallpaper: "",
    rowHeight: 64,
  });
});
it("rejects executable, private, unbounded, and unsupported fields atomically", () => {
  const doc = (patch: Record<string, unknown>) =>
    JSON.stringify({
      format: "negrGram.theme",
      version: 1,
      appearance: { theme: "Night", ...patch },
    });
  for (const p of [
    { typeface: "url(https://x)" },
    { ghost: false },
    { theme: "constructor" },
    { blur: 500 },
    { opacity: 5 },
    { radius: "14" },
    { wallpaper: "https://x" },
    { wallpaper: "data:image/png;base64,PHN2Zz4=" },
    JSON.parse('{"__proto__":{"x":2}}'),
  ])
    expect(() => importTheme(doc(p))).toThrow();
  expect(() => importTheme("x".repeat(MAX_THEME_BYTES + 1))).toThrow();
  expect(() =>
    importTheme(
      doc({
        wallpaper:
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      }),
    ),
  ).not.toThrow();
});
it("modes preserve old settings and cheap profiles remove GPU blur", () => {
  expect(
    ["Ультра", "Баланс", "PERFORMANCE", "Максимум FPS"].map(qualityOf),
  ).toEqual(["ultra", "balanced", "performance", "potato"]);
  for (const performance of ["PERFORMANCE", "POTATO"])
    expect(themeVariables({ performance })).toMatchObject({
      blur: "0px",
      alpha: 1,
    });
});
it("adapts optical resolution using GPU samples without crossing budget bounds", async () => {
  const { budgetAfter } = await import("../src/glass/gpuBudget");
  expect(budgetAfter(1, 10, 5)).toBeLessThan(1);
  expect(budgetAfter(0.6, 10, 5)).toBe(0.6);
  expect(budgetAfter(1, 1, 5)).toBe(1);
  expect(budgetAfter(0.8, NaN, 5)).toBe(0.8);
  expect(budgetAfter(0.8, 4.8, 5)).toBe(0.8);
});
it("rejects oversized decompressed wallpapers and animated PNG headers", async () => {
  const { boundedRaster } = await import("../src/glass/raster");
  const pixel =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
  const png = atob(pixel);
  expect(boundedRaster("image/png", pixel)).toBe(true);
  expect(
    boundedRaster(
      "image/png",
      btoa(png.slice(0, 16) + "\xff\xff\xff\xff" + png.slice(20)),
    ),
  ).toBe(false);
  expect(boundedRaster("image/png", btoa(png.replace("IDAT", "acTL")))).toBe(
    false,
  );
});
it("covers every Studio control, accessibility label and message in all three languages", async () => {
  const { studioStrings, studioText } = await import("../src/glass/strings");
  for (const key of Object.keys(studioStrings) as Array<
    keyof typeof studioStrings
  >)
    for (const language of ["ru", "uk", "en"])
      expect(studioText(language, key).trim()).not.toBe("");
  expect(studioText("en", "tabList")).toBe("Appearance sections");
  expect(studioText("uk", "invalid")).toBe("Некоректний параметр оформлення.");
  expect(studioText("unsupported", "custom")).toBe("Настроить интерфейс");
});
