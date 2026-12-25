// Production UI, synthetic TDLib boundary, no network/login or personal data.
const assert = require("node:assert/strict");
module.exports = async (context) => {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  try {
    await page.goto(process.env.UI_URL || "http://127.0.0.1:4296/");
    const first = page
      .locator(".row")
      .filter({ has: page.getByText("Алексей Орлов", { exact: true }) });
    await first.click();
    await page
      .locator("header .header-title")
      .getByText("Алексей Орлов")
      .waitFor();
    await page.evaluate(() => {
      const ipc = window.__TAURI_INTERNALS__,
        prior = ipc.invoke.bind(ipc);
      window.receipts = [];
      ipc.invoke = (op, args, ...rest) => {
        if (op === "request" && args?.q?.["@type"] === "viewMessages")
          window.receipts.push(...args.q.message_ids);
        return prior(op, args, ...rest);
      };
    });
    await page.getByText("Настройки", { exact: true }).first().click();
    const profile = page.getByLabel("Профиль", { exact: true });
    await profile.selectOption("STEALTH");
    await page.getByLabel("Чаты без локальных ограничений").fill("112");
    await page.keyboard.press("Escape");
    assert.ok(!(await first.innerText()).includes("Превью скрыто"));
    await page
      .locator(".row")
      .filter({ hasText: "Превью скрыто" })
      .first()
      .waitFor();
    // Incoming data behind a modal is not evidence of a visible message.
    await page.getByText("Настройки", { exact: true }).first().click();
    await profile.waitFor();
    const mid = 908213;
    await page.evaluate(
      (mid) =>
        window.push({
          "@type": "updateNewMessage",
          message: {
            "@type": "message",
            id: mid,
            chat_id: 112,
            can_be_saved: true,
            sender_id: { "@type": "messageSenderUser", user_id: 112 },
            date: Math.floor(Date.now() / 1000),
            content: {
              "@type": "messageText",
              text: { text: "New visible test message" },
            },
          },
        }),
      mid,
    );
    await page.waitForFunction(() =>
      document.body.textContent.includes("New visible test message"),
    );
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    assert.equal(
      await page.evaluate((mid) => window.receipts.includes(mid), mid),
      false,
    );
    await page.keyboard.press("Escape");
    await page.getByText("New visible test message", { exact: true }).waitFor();
    await page.waitForFunction((mid) => window.receipts.includes(mid), mid);
    // The live event carried one body; the only surviving copy must come from SQLite.
    await page.evaluate(
      (mid) =>
        window.push({
          "@type": "updateDeleteMessages",
          chat_id: 112,
          message_ids: [mid],
          is_permanent: true,
          retained_messages: [
            {
              "@type": "message",
              id: mid,
              chat_id: 112,
              can_be_saved: true,
              sender_id: { "@type": "messageSenderUser", user_id: 112 },
              date: Math.floor(Date.now() / 1000),
              deleted_at: Math.floor(Date.now() / 1000),
              content: {
                "@type": "messageText",
                text: { text: "Actual archived body" },
              },
            },
          ],
        }),
      mid,
    );
    await page.getByText("Actual archived body", { exact: true }).waitFor();
    assert.equal(
      await page.getByText("New visible test message", { exact: true }).count(),
      0,
    );
    console.log(
      "Local privacy profiles, exceptions, covered-read guard and proven archive copies passed.",
    );
  } finally {
    await page.close();
  }
};
