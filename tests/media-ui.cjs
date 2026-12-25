const assert = require("node:assert/strict");

module.exports = async (context) => {
  const p = await context.newPage();
  try {
    await p.goto(process.env.UI_URL || "http://127.0.0.1:4296/");
    const row = (name) =>
      p.locator(".row").filter({ has: p.getByText(name, { exact: true }) });
    const first = row("Алексей Орлов");
    const second = row("Дизайн-студия");
    await first.waitFor();
    for (const chat of [first, second, row("София Миронова")]) {
      await chat.locator(".avatar img").waitFor();
      await chat.locator(".avatar img").evaluate((img) => img.decode());
    }
    // Native auto-download + scoped avatar_data fallback, no duplicate request.
    assert.ok(await p.evaluate(() => window.avatarCalls.includes(502)));
    assert.equal(
      await p.evaluate(() =>
        window.mediaDownloads.some((id) => [501, 502, 503].includes(id)),
      ),
      false,
    );
    const fallbackCount = () =>
      p.evaluate(() => window.avatarCalls.filter((id) => id === 502).length);
    const previousReads = await fallbackCount();
    await p.evaluate(() =>
      window.push({
        "@type": "updateFile",
        file: { id: 502, local: { path: "", is_downloading_completed: false } },
      }),
    );
    await second.locator(".avatar img").waitFor({ state: "detached" });
    await p.evaluate(() =>
      window.push({
        "@type": "file",
        id: 502,
        local: {
          path: "/fixture/avatar-decode-error.png",
          is_downloading_completed: true,
        },
      }),
    );
    await second.locator(".avatar img").waitFor();
    await second.locator(".avatar img").evaluate((img) => img.decode());
    assert.ok(
      (await fallbackCount()) > previousReads,
      "redownload must not reuse invalidated avatar bytes",
    );
    await first.click();
    await p.locator("header .avatar img").waitFor();

    // Stale generation may not invalidate the current account's avatar.
    await p.evaluate(() =>
      window.pushScoped(
        { ...window.testSession, generation: "retired" },
        {
          "@type": "updateFile",
          file: {
            id: 501,
            local: { path: "", is_downloading_completed: false },
          },
        },
      ),
    );
    assert.equal(await first.locator(".avatar img").count(), 1);
    await p.evaluate(() =>
      window.push({
        "@type": "updateFile",
        file: { id: 501, local: { path: "", is_downloading_completed: false } },
      }),
    );
    await first.locator(".avatar img").waitFor({ state: "detached" });
    assert.equal((await first.locator(".avatar").innerText()).trim(), "АО");
    // Direct get/downloadFile response is sufficient; an updateFile is not
    // mandatory for a successful render.
    await p.evaluate(() =>
      window.push({
        "@type": "file",
        id: 501,
        local: {
          path: "/fixture/portrait.png",
          is_downloading_completed: true,
        },
      }),
    );
    await first.locator(".avatar img").waitFor();

    await p.evaluate(() =>
      window.push({
        "@type": "updateNewMessage",
        message: {
          chat_id: 112,
          id: 722,
          date: Math.floor(Date.now() / 1000),
          content: {
            "@type": "messagePhoto",
            photo: {
              minithumbnail: { width: 48, height: 48, data: window.demoMini },
              sizes: [
                {
                  width: 1440,
                  height: 1440,
                  photo: {
                    id: 724,
                    size: 9000000,
                    local: { is_downloading_completed: false },
                  },
                },
                {
                  width: 480,
                  height: 480,
                  photo: {
                    id: 723,
                    size: 120000,
                    local: { is_downloading_completed: false },
                  },
                },
              ],
            },
          },
        },
      }),
    );
    const preview = p.getByTitle("Открыть медиа").first();
    await preview.waitFor();
    await preview.locator("img").evaluate((img) => img.decode());
    assert.match(
      await preview.locator("img").getAttribute("src"),
      /^data:image\/jpeg;base64,/,
    );
    await p.waitForFunction(() => window.mediaDownloads.includes(723));
    assert.equal(
      await p.evaluate(() => window.mediaDownloads.includes(724)),
      false,
    );
    await p.evaluate(() =>
      window.push({
        "@type": "updateFile",
        file: {
          id: 723,
          local: { path: "/fixture/photo.png", is_downloading_completed: true },
        },
      }),
    );
    await p.waitForFunction(() =>
      document.querySelector(".preview img")?.src.startsWith("blob:"),
    );
    await preview.click();
    await p.waitForFunction(() => window.mediaDownloads.includes(724));
    await p.evaluate(() =>
      window.push({
        "@type": "updateFile",
        file: {
          id: 724,
          local: {
            path: "/fixture/full-photo.png",
            is_downloading_completed: true,
          },
        },
      }),
    );
    await p.locator(".stage img").waitFor();
    await p.locator(".stage img").evaluate((img) => img.decode());
    console.log(
      "avatars, asset fallback, file invalidation, photo minithumbnail and full-size gallery passed",
    );
  } finally {
    await p.close();
  }
};
