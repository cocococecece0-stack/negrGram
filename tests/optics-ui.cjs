// Real production components, synthetic TDLib boundary only. Set REQUIRE_WEBGL=1
// to require a device/SwiftShader context instead of validating graceful fallback.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1080, height: 720 },
    });
    await require("./tdlib-fixture.cjs")(context);
    await context.addInitScript(() => {
      window.glErrors = [];
      document.addEventListener(
        "webglcontextcreationerror",
        (e) => window.glErrors.push(e.statusMessage),
        true,
      );
      const link = WebGLRenderingContext.prototype.linkProgram,
        compile = WebGLRenderingContext.prototype.compileShader;
      WebGLRenderingContext.prototype.linkProgram = function (p) {
        link.call(this, p);
        if (!this.getProgramParameter(p, this.LINK_STATUS))
          window.glErrors.push(this.getProgramInfoLog(p));
      };
      WebGLRenderingContext.prototype.compileShader = function (s) {
        compile.call(this, s);
        if (!this.getShaderParameter(s, this.COMPILE_STATUS))
          window.glErrors.push(this.getShaderInfoLog(s));
      };
      const draw = WebGLRenderingContext.prototype.drawArrays;
      window.rimDraws = 0;
      WebGLRenderingContext.prototype.drawArrays = function (...args) {
        if (this.canvas.className === "optical-rims") window.rimDraws++;
        return draw.apply(this, args);
      };
    });
    const p = await context.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const url = process.env.UI_URL || "http://127.0.0.1:4296/";
    await p.goto(url);
    await p.locator(".row").first().click();
    await p.getByText("Настроить интерфейс", { exact: true }).click();
    const style = p.locator(".style");
    await style
      .getByRole("button", { name: "Arctic Glass", exact: true })
      .click();
    await p.waitForFunction(
      () => document.documentElement.style.colorScheme === "light",
    );
    await style
      .getByRole("button", { name: "Liquid Midnight", exact: true })
      .click();
    await style.locator("select").selectOption("Ультра");
    await style.getByRole("button", { name: "Прилив", exact: true }).click();
    await p.waitForFunction(() =>
      document.querySelector(".wall").style.backgroundImage.includes("url("),
    );
    if (process.env.SCREENSHOT_DIR) {
      const fs = require("node:fs"),
        path = require("node:path");
      fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true });
      const snap = async (name) => {
        await p.waitForTimeout(350);
        await p.screenshot({
          path: path.join(process.env.SCREENSHOT_DIR, name + ".png"),
        });
      };
      await snap("12-studio-ultimate-demo");
      await style.getByRole("tab", { name: "Стекло" }).click();
      await snap("13-optics-ultimate-demo");
      await p.keyboard.press("Escape");
      await snap("14-tide-ultimate-demo");
      await p.getByText("Настроить интерфейс", { exact: true }).click();
    }
    const gpu =
      (await p.locator(".optical-rims").isVisible()) &&
      (await p.locator("html").getAttribute("data-glass-renderer")) === "webgl";
    if (process.env.REQUIRE_WEBGL === "1")
      assert.ok(
        gpu,
        "WebGL shader failed to initialize: " +
          JSON.stringify(await p.evaluate(() => window.glErrors)),
      );
    if (gpu) {
      await p.waitForFunction(() => window.rimDraws > 0);
      const range = await style.boundingBox();
      await p.mouse.move(3, 2);
      await p.waitForTimeout(400);
      const before = await p.screenshot({
        clip: {
          x: Math.floor(range.x + 26),
          y: Math.floor(range.y),
          width: Math.floor(range.width - 52),
          height: 9,
        },
      });
      const draws = await p.evaluate(() => window.rimDraws);
      await p.waitForTimeout(300);
      assert.equal(
        await p.evaluate(() => window.rimDraws),
        draws,
        "idle render loop",
      );
      await p.mouse.move(range.x + range.width / 2, range.y + 1);
      await p.waitForTimeout(120);
      const after = await p.screenshot({
        clip: {
          x: Math.floor(range.x + 26),
          y: Math.floor(range.y),
          width: Math.floor(range.width - 52),
          height: 9,
        },
      });
      assert.notDeepEqual(
        before,
        after,
        "shader must change visible rim pixels when cursor moves",
      );
      await p.emulateMedia({ reducedMotion: "reduce" });
      await p.waitForTimeout(250);
      const staticDraws = await p.evaluate(() => window.rimDraws);
      await p.mouse.move(range.x + range.width / 3, range.y + 1);
      await p.waitForTimeout(180);
      assert.equal(
        await p.evaluate(() => window.rimDraws),
        staticDraws,
        "reduced motion must not redraw on cursor move",
      );
    }
    if (gpu) {
      const base64 = await p.evaluate(() => {
        const cv = document.createElement("canvas");
        cv.width = cv.height = 32;
        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#28496a";
        ctx.fillRect(0, 0, 32, 32);
        return cv.toDataURL().split(",")[1];
      });
      await style.locator('input[type="file"]').setInputFiles({
        name: "avatar-free-test-wall.png",
        mimeType: "image/png",
        buffer: Buffer.from(base64, "base64"),
      });
      await p.waitForFunction(
        () =>
          document.documentElement.style.getPropertyValue("--wall-tint") ===
          "rgb(40 73 106)",
      );
      const canLose = await p.evaluate(() => {
        window.lose = document
          .querySelector(".optical-rims")
          .getContext("webgl")
          .getExtension("WEBGL_lose_context");
        if (window.lose) window.lose.loseContext();
        return Boolean(window.lose);
      });
      if (canLose) {
        await p.waitForFunction(
          () => document.documentElement.dataset.glassRenderer === "frosted",
        );
        await p.waitForTimeout(160);
        await p.evaluate(() => window.lose.restoreContext());
        await p.waitForFunction(
          () => document.documentElement.dataset.glassRenderer === "webgl",
        );
      }
      await style.getByTitle("Убрать обои").click();
      await p.waitForFunction(
        () =>
          !document
            .querySelector(".wall")
            .style.backgroundImage.includes("data:image/png"),
      );
    }
    await style.locator("select").selectOption("Максимум FPS");
    await p.waitForFunction(
      () =>
        !document.querySelector(".optical-rims") &&
        getComputedStyle(document.querySelector(".style")).backdropFilter ===
          "none",
    );
    await style.getByRole("tab", { name: "Файлы" }).click();
    await style.getByRole("button", { name: "Сохранить как…" }).click();
    const saved = await p.evaluate(() => window.saved);
    assert.ok(
      saved.session?.generation &&
        saved.op === "themeExport" &&
        saved.data.format === "negrGram.theme",
    );
    assert.ok(
      !("ghost" in saved.data.appearance),
      "theme export must exclude privacy",
    );
    const upload = (appearance) =>
      style.locator("input[type=file]").setInputFiles({
        name: "theme.json",
        mimeType: "application/json",
        buffer: Buffer.from(
          JSON.stringify({
            format: "negrGram.theme",
            version: 1,
            appearance,
          }),
        ),
      });
    await upload({ theme: "Aurora", ghost: true });
    await style.getByText("Некорректный параметр оформления.").waitFor();
    await upload({ theme: "Minimal White", rowHeight: 60 });
    await p.waitForFunction(
      () => document.documentElement.dataset.theme === "Minimal White",
    );
    await style.getByRole("tab", { name: "Размеры" }).click();
    assert.equal(
      await style.getByRole("slider", { name: "Высота строки" }).inputValue(),
      "60",
    );
    await style.getByRole("tab", { name: "Палитра" }).click();
    // Switch the actual account language in Settings, then exercise localized
    // controls and import validation in the production Studio component.
    let settingsTitle = "Настройки",
      languageLabel = "Язык";
    for (const [
      locale,
      newSettings,
      newLanguage,
      title,
      tabName,
      fileTab,
      error,
    ] of [
      [
        "en",
        "Settings",
        "Language",
        "Customize appearance",
        "Glass",
        "Files",
        "Invalid appearance setting.",
      ],
      [
        "uk",
        "Налаштування",
        "Мова",
        "Налаштувати інтерфейс",
        "Скло",
        "Файли",
        "Некоректний параметр оформлення.",
      ],
    ]) {
      await p.keyboard.press("Escape");
      await p
        .locator(".rail")
        .getByTitle(settingsTitle, { exact: true })
        .click();
      await p
        .locator(".ws-settings summary")
        .filter({ hasText: languageLabel })
        .click();
      await p
        .getByRole("combobox", { name: languageLabel, exact: true })
        .selectOption(locale);
      await p.keyboard.press("Escape");
      await p.getByRole("button", { name: title, exact: true }).click();
      await style.getByRole("heading", { name: title, exact: true }).waitFor();
      await style.getByRole("tab", { name: tabName, exact: true }).click();
      await style.getByRole("tab", { name: fileTab, exact: true }).click();
      await upload({ theme: "Aurora", ghost: true });
      await style.getByText(error, { exact: true }).waitFor();
      settingsTitle = newSettings;
      languageLabel = newLanguage;
    }
    console.log(
      "Live account language switching localizes Studio RU → EN → UK and import errors",
    );
    assert.deepEqual(errors, []);
    console.log(
      "Studio presets / size controls / safe JSON import / performance fallback passed. Real WebGL rim image, idle and reduced-motion checks:",
      gpu ? "passed" : "unavailable",
    );
    // Simulate a disabled GPU, without disabling Canvas2D for the fixture images.
    const noGPU = await browser.newContext();
    await require("./tdlib-fixture.cjs")(noGPU);
    await noGPU.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.startsWith("webgl")
          ? null
          : original.call(this, type, ...args);
      };
    });
    const q = await noGPU.newPage();
    await q.goto(url);
    await q.locator(".row").first().click();
    await q.waitForFunction(
      () => document.documentElement.dataset.glassRenderer === "frosted",
    );
    await q.locator(".composer textarea").fill("без GPU");
    assert.equal(await q.locator(".composer textarea").inputValue(), "без GPU");
    console.log("GPU-disabled real app / composer passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
