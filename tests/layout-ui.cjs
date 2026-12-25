const assert = require("node:assert/strict");

// Use the same synthetic TDLib transport as the full desktop smoke tests.
module.exports = async (context) => {
  const page = await context.newPage();
  try {
    await page.goto(process.env.UI_URL || "http://127.0.0.1:4296/");
    const row = page.locator(".row").first();
    await row.waitFor();
    await row.click();
    await page.locator(".bubble").first().waitFor();

    const sidebar = page.locator(".sidebar");
    const separator = page.getByRole("separator", {
      name: "Ширина списка чатов",
    });
    const width = (await sidebar.boundingBox()).width;
    const handle = await separator.boundingBox();
    await page.mouse.move(
      handle.x + handle.width / 2,
      handle.y + handle.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(handle.x + 51, handle.y + handle.height / 2, {
      steps: 5,
    });
    await page.mouse.up();
    assert.ok((await sidebar.boundingBox()).width > width + 35);
    await separator.focus();
    await separator.press("ArrowLeft");
    assert.ok((await sidebar.boundingBox()).width < width + 51);
    await separator.dblclick();

    await page.evaluate(() => {
      window.push({
        "@type": "chat",
        id: 112,
        type: { "@type": "chatTypePrivate", user_id: 112 },
        notification_settings: { use_default_mute_for: false, mute_for: 60 },
      });
      window.push({
        "@type": "user",
        id: 112,
        first_name: "Алексей",
        last_name: "Орлов",
        status: {
          "@type": "userStatusOnline",
          expires: Date.now() / 1000 + 300,
        },
        verification_status: { is_verified: true },
      });
      for (const id of [900, 901])
        window.push({
          "@type": "updateNewMessage",
          message: {
            id,
            chat_id: 112,
            date: Math.floor(Date.now() / 1000) + id,
            sender_id: { user_id: 112 },
            is_outgoing: false,
            content: { "@type": "messageText", text: { text: "Группа " + id } },
          },
        });
    });
    await page.locator(".row .online-dot").waitFor();
    await page.locator("header .chat-status").getByText("в сети").waitFor();
    await page.locator(".row .verified").waitFor();
    await row.locator(".muted-icon").waitFor();
    await page.evaluate(() =>
      window.push({
        "@type": "chat",
        id: 112,
        type: {
          "@type": "chatTypeSupergroup",
          supergroup_id: 112,
          is_channel: false,
        },
      }),
    );
    await page
      .locator(".bubble.group-prev", { hasText: "Группа 901" })
      .waitFor();
    assert.equal(
      await page
        .locator(".bubble.group-prev", { hasText: "Группа 901" })
        .locator("strong")
        .count(),
      0,
    );

    assert.equal(
      await page
        .locator(".message-line", { hasText: "Группа 900" })
        .locator(".message-avatar .avatar")
        .count(),
      0,
    );
    await page
      .locator(".message-line", { hasText: "Группа 901" })
      .locator(".message-avatar .avatar")
      .waitFor();
    const input = page.locator(".composer textarea");
    await input.fill("Тест");
    await page.getByTitle("Эмодзи").click();
    await page.getByRole("button", { name: "👍", exact: true }).click();
    assert.equal(await input.inputValue(), "Тест👍");
    // Emoji focus/caret restoration must not overwrite subsequent selection.
    assert.equal(
      await input.evaluate(
        (el) =>
          el === document.activeElement &&
          el.selectionStart === "Тест👍".length &&
          el.selectionEnd === el.selectionStart,
      ),
      true,
    );
    await input.selectText();
    await page.keyboard.insertText("Сохранённый черновик");
    assert.equal(await input.inputValue(), "Сохранённый черновик");
    await page.getByTitle("Ответить").first().click();
    await page.getByText("Ответ на сообщение", { exact: true }).waitFor();
    await page.getByTitle("Отменить ответ").click();
    await page.getByTitle("Редактировать сообщение").first().click();
    await page.getByText("Редактирование", { exact: true }).waitFor();
    await input.fill("Исправленный текст");
    await page.evaluate(() => {
      const invoke = window.__TAURI_INTERNALS__.invoke;
      window.__TAURI_INTERNALS__.invoke = async (command, args) => {
        if (args?.q?.["@type"] === "editMessageText") {
          const q = args.q;
          window.push({
            "@type": "message",
            id: q.message_id,
            chat_id: q.chat_id,
            is_outgoing: true,
            date: Math.floor(Date.now() / 1000),
            sender_id: { user_id: 1 },
            content: {
              "@type": "messageText",
              text: q.input_message_content.text,
            },
            "@extra": q["@extra"],
          });
          return;
        }
        return invoke(command, args);
      };
    });
    await page.getByTitle("Сохранить правку").click();
    await page.locator(".bubble", { hasText: "Исправленный текст" }).waitFor();
    assert.equal(await input.inputValue(), "Сохранённый черновик");
    console.log(
      "sidebar resize, folder row badges, live status, message grouping, reply and edit passed",
    );
  } finally {
    await page.close();
  }
};
