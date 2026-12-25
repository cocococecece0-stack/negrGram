import { expect, it } from "vitest";
import {
  themeVariables,
  themes,
  wallpaperUrl,
  MAX_WALLPAPER_BYTES,
} from "../src/glass/theme";
it("uses Telegram-style palette and compact defaults", () => {
  expect(Object.keys(themes)).toEqual(
    expect.arrayContaining(["Night", "Tinted", "OLED", "Classic Blue"]),
  );
  expect(themeVariables({ theme: "OLED" })).toMatchObject({
    bg: "#080808",
    blur: "22px",
    alpha: 0.84,
    font: "15px",
    scale: 1,
  });
});
it("disables compositing and clamps invalid settings in performance mode", () => {
  expect(
    themeVariables({
      performance: "Максимум FPS",
      blur: 200,
      glass: 5,
      scale: 900,
    }),
  ).toMatchObject({ blur: "0px", alpha: 1, scale: 1.3 });
  expect(
    themeVariables({ blur: -5, accent: "url(https://example.com)" }),
  ).toMatchObject({ blur: "0px", accent: themes.Night.accent });
});
it("accepts bounded local raster data only", () => {
  const pixel =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
  expect(wallpaperUrl(pixel)).toBe(pixel);
  expect(wallpaperUrl("data:image/png;base64,aGVsbG8=")).toBe("");
  expect(wallpaperUrl("https://example.com/image.png")).toBe("");
  expect(wallpaperUrl("data:image/svg+xml;base64,aGVsbG8=")).toBe("");
  expect(
    wallpaperUrl(
      "data:image/png;base64," + "A".repeat(MAX_WALLPAPER_BYTES * 2),
    ),
  ).toBe("");
});
it("migrates only legacy visual defaults and preserves privacy", async () => {
  const { migrateTheme } = await import("../src/glass/theme");
  expect(
    migrateTheme({
      accent: "#258ae0",
      background: "#413266",
      scale: 115,
      ghost: true,
      archive: true,
      refraction: 78,
    }),
  ).toMatchObject({
    theme: "Night",
    accent: themes.Night.accent,
    background: themes.Night.background,
    scale: 100,
    ghost: true,
    archive: true,
  });
  expect(migrateTheme({ accent: "#ff0000", scale: 125 })).toMatchObject({
    accent: "#ff0000",
    scale: 125,
  });
});
