const assert = require("node:assert/strict");
module.exports = async function updatesUI(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  try {
    await page.goto(process.env.UI_URL || "http://127.0.0.1:4296/");
    await page.locator(".row").first().waitFor();
    await page.evaluate(() => {
      const core = window.__TAURI_INTERNALS__,
        original = core.invoke;
      window.updateCalls = [];
      core.invoke = async (name, args) => {
        if (name === "check_update" || name === "download_update") {
          window.updateCalls.push({ name, args });
          if (name === "check_update")
            return {
              tag: "v9.9.9",
              filename: "fixture.AppImage",
              size: 1048576,
            };
          return {
            filename: "fixture.AppImage",
            sha256: "b".repeat(64),
            matches: true,
          };
        }
        if (name === "open_releases" || name === "verify_installer") {
          window.updateCalls.push({ name, args });
          if (name === "verify_installer")
            return new Promise((resolve) => {
              window.finishChecksum = resolve;
            });
          return; // Never opens any website, file picker or app.
        }
        if (/install|update|open.*url|process.*start/i.test(name))
          throw Error("Unexpected native operation: " + name);
        return original(name, args);
      };
    });
    await page.keyboard.press("Control+k");
    const input = page.getByRole("combobox");
    await input.fill("О приложении и обновления");
    await input.press("Enter");
    const panel = page.locator(".updates-panel");
    await panel.waitFor();
    await panel.getByText(/не заменяет.*цифровую подпись/).waitFor();
    assert.equal(await page.evaluate(() => window.updateCalls.length), 0);
    await panel.getByRole("button", { name: "Официальные релизы" }).click();
    for (const matches of [true, false]) {
      await panel.getByRole("button", { name: "Проверить SHA-256" }).click();
      assert.ok(
        await panel.getByRole("button", { name: "Проверка…" }).isDisabled(),
      );
      assert.ok(
        await panel
          .getByRole("button", { name: "Официальные релизы" })
          .isDisabled(),
      );
      await page.evaluate(
        (ok) =>
          window.finishChecksum({
            filename: "fixture-installer.AppImage",
            sha256: "a".repeat(64),
            matches: ok,
          }),
        matches,
      );
      const result = panel.getByRole("status");
      await result.getByText("fixture-installer.AppImage").waitFor();
      await result.getByText("a".repeat(64)).waitFor();
      await result
        .getByText(
          matches
            ? "Контрольная сумма совпадает"
            : /не совпадает.*не запускайте/,
        )
        .waitFor();
    }
    const { calls, session } = await page.evaluate(() => ({
      calls: window.updateCalls,
      session: window.testSession,
    }));
    assert.deepEqual(
      calls,
      ["open_releases", "verify_installer", "verify_installer"].map((name) => ({
        name,
        args: { session },
      })),
    );
    await panel
      .getByRole("button", { name: "Проверить обновление", exact: true })
      .click();
    await panel.getByText("Доступно обновление v9.9.9").waitFor();
    assert.equal(
      await page.evaluate(
        () =>
          window.updateCalls.filter((x) => x.name === "download_update").length,
      ),
      0,
    );
    await panel.getByRole("button", { name: /Обновить.*v9.9.9/ }).click();
    await panel
      .getByText("Проверенный файл обновления готов. Следуйте инструкциям ОС.")
      .waitFor();
    assert.deepEqual(await page.evaluate(() => window.updateCalls.slice(-2)), [
      { name: "check_update", args: { session } },
      { name: "download_update", args: { session, tag: "v9.9.9" } },
    ]);
    console.log(
      "Updates: fixed native actions, session-only IPC, positive/negative checksum states and no auto-install passed",
    );
  } finally {
    await page.close();
  }
};
