const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const installFixture = require("./tdlib-fixture.cjs");

const dir = path.join(__dirname, "../test-output/visual");
const reference = path.join(__dirname, "visual-baselines.json");
const cases = [
  {
    name: "minimum",
    viewport: { width: 930, height: 610 },
    deviceScaleFactor: 1,
  },
  {
    name: "laptop",
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1.25,
  },
  {
    name: "retina",
    viewport: { width: 1512, height: 982 },
    deviceScaleFactor: 2,
  },
];

// A tiny spatial colour fingerprint (not a DOM snapshot). Area averaging and
// tolerant comparisons avoid making host font rasterization/GPU choice part
// of the spec. DOM geometry checks below catch small but important clipping.
async function sample(page, png, columns, rows) {
  return await page.evaluate(
    async ({ data, columns, rows }) => {
      const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const img = await createImageBitmap(
        new Blob([raw], { type: "image/png" }),
      );
      const canvas = document.createElement("canvas");
      canvas.width = columns;
      canvas.height = rows;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, columns, rows);
      img.close();
      return Array.from(ctx.getImageData(0, 0, columns, rows).data).filter(
        (_, i) => i % 4 !== 3,
      );
    },
    { data: png.toString("base64"), columns, rows },
  );
}

module.exports = async (browser) => {
  fs.mkdirSync(dir, { recursive: true });
  const recording = process.env.UPDATE_VISUAL_BASELINES === "1";
  const expected = recording
    ? {}
    : JSON.parse(fs.readFileSync(reference, "utf8"));
  for (const { name, ...options } of cases) {
    const context = await browser.newContext({
      ...options,
      locale: "ru-RU",
      timezoneId: "UTC",
      reducedMotion: "reduce",
      colorScheme: "dark",
    });
    try {
      await installFixture(context);
      const page = await context.newPage();
      const exceptions = [];
      page.on("pageerror", (e) => exceptions.push(String(e)));
      // Freeze the date only; timeouts and animation frames remain real.
      await page.clock.setFixedTime(new Date("2025-12-25T12:00:00.000Z"));
      await page.goto(
        new URL("?visual", process.env.UI_URL || "http://127.0.0.1:4296/").href,
      );
      await page.locator(".row").first().click();
      await page.locator(".bubble").last().waitFor();
      await page.locator(".row .avatar img").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.locator(".composer textarea").blur();
      const geometry = await page.evaluate(() => {
        const rect = (s) => {
          const el = document.querySelector(s);
          if (!el) throw Error("Missing region: " + s);
          const { left, right, top, bottom, height, width } =
            el.getBoundingClientRect();
          return { left, right, top, bottom, height, width };
        };
        return {
          rail: rect(".rail"),
          list: rect(".sidebar"),
          header: rect("header"),
          feed: rect(".feed"),
          composer: rect(".composer"),
          row: rect(".row"),
          input: rect(".composer textarea"),
          avatar: rect(".row .avatar"),
          clippedRailLabels: [
            ...document.querySelectorAll(".rail button > span:not(.rail-icon)"),
          ]
            .filter(
              (el) =>
                el.getClientRects().length &&
                el.scrollHeight > el.clientHeight + 1,
            )
            .map((el) => el.textContent),
          fits:
            document.documentElement.scrollWidth <= innerWidth + 1 &&
            document.documentElement.scrollHeight <= innerHeight + 1,
        };
      });
      const { width, height } = options.viewport;
      const { rail, list, header, feed, composer, row, input, avatar } =
        geometry;
      assert.ok(geometry.fits, name + ": document overflow");
      assert.deepEqual(
        geometry.clippedRailLabels,
        [],
        name + ": vertically clipped navigation labels",
      );
      assert.ok(
        rail.right <= list.left + 2 && list.right <= header.left + 8,
        name + ": columns overlap",
      );
      assert.ok(
        row.height >= 48 &&
          row.height <= 78 &&
          avatar.width >= 30 &&
          avatar.width <= 56,
        name + ": chat density / avatar",
      );
      assert.ok(
        header.height >= 44 &&
          header.height <= 72 &&
          feed.top >= header.bottom - 2,
        name + ": header/feed overlap",
      );
      for (const r of [header, composer, input]) {
        assert.ok(
          r.top >= -1 &&
            r.left >= -1 &&
            r.bottom <= height + 1 &&
            r.right <= width + 1,
          name + ": controls outside viewport",
        );
      }
      assert.ok(
        input.width >= 90 && feed.height >= 200,
        name + ": no reading or writing space",
      );
      const shot = await page.screenshot({
        path: path.join(dir, name + "-chat.png"),
        scale: "css",
        animations: "disabled",
        caret: "hide",
      });
      const compare = async (key, shot) => {
        const signature = Buffer.from(await sample(page, shot, 20, 14));
        if (recording) expected[key] = signature.toString("base64");
        else {
          assert.ok(expected[key], key + ": baseline missing");
          const baseline = Buffer.from(expected[key], "base64");
          assert.equal(signature.length, baseline.length);
          const diffs = [...signature]
            .map((v, i) => Math.abs(v - baseline[i]))
            .sort((a, b) => a - b);
          const mean = diffs.reduce((s, v) => s + v, 0) / diffs.length,
            p95 = diffs[Math.floor(diffs.length * 0.95)];
          assert.ok(
            mean <= 8 && p95 <= 24,
            key +
              ": visual diff mean=" +
              mean.toFixed(1) +
              ", p95=" +
              p95 +
              " (see " +
              dir +
              ")",
          );
        }
      };
      await compare(name, shot);
      await page.getByText("Настройки", { exact: true }).first().click();
      const modal = page.locator(".panel.settings");
      await modal.waitFor();
      await modal.getByPlaceholder("Поиск по настройкам").waitFor();
      const box = await modal.boundingBox();
      assert.ok(
        box.x >= -1 &&
          box.y >= -1 &&
          box.x + box.width <= width + 1 &&
          box.y + box.height <= height + 1,
        name + ": settings clipped",
      );
      const settingsShot = await page.screenshot({
        path: path.join(dir, name + "-settings.png"),
        scale: "css",
        animations: "disabled",
        caret: "hide",
      });
      await compare(name + "-settings", settingsShot);
      await page.keyboard.press("Escape");
      await modal.waitFor({ state: "detached" });
      if (name === "minimum") {
        for (const [key, expectedScale] of [
          ["End", "1.3"],
          ["Home", "0.85"],
        ]) {
          await page.locator(".custom").click();
          await page.getByRole("tab", { name: "Размеры" }).click();
          await page
            .getByRole("slider", { name: "Масштаб", exact: true })
            .press(key);
          await page
            .getByRole("slider", { name: "Текст сообщений", exact: true })
            .press(key);
          await page.waitForFunction(
            (scale) =>
              document.documentElement.style.getPropertyValue("--scale") ===
              scale,
            expectedScale,
          );
          await page.keyboard.press("Escape");
          await page.locator(".style").waitFor({ state: "detached" });
          const input = await page.locator(".composer textarea").boundingBox();
          assert.ok(
            input.x >= 0 &&
              input.y >= 0 &&
              input.x + input.width <= width + 1 &&
              input.y + input.height <= height + 1 &&
              input.width >= 80,
            "composer at UI scale " + expectedScale,
          );
          await page
            .locator(".composer textarea")
            .fill("Масштаб " + expectedScale);
          assert.equal(
            await page.locator(".composer textarea").inputValue(),
            "Масштаб " + expectedScale,
          );
        }
      }
      assert.deepEqual(exceptions, []);
      console.log(
        "visual+geometry:",
        name,
        width + "x" + height,
        options.deviceScaleFactor + "x DPR",
      );
    } finally {
      await context.close();
    }
  }
  if (recording)
    fs.writeFileSync(reference, JSON.stringify(expected, null, 2) + "\n");
};
