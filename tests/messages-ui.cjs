// Deterministic TDLib adapter at the IPC boundary. No live account, user session or external write.
const assert = require("node:assert/strict");
module.exports = async (context) => {
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(process.env.UI_URL || "http://127.0.0.1:4296/");
    await page.locator(".row").first().click();
    await page.locator(".bubble").first().waitFor();
    await page.evaluate(() => {
      const internals = window.__TAURI_INTERNALS__,
        base = internals.invoke;
      window.actionProbe = [];
      internals.invoke = async (cmd, args) => {
        const q = args?.q;
        if (!q) return base(cmd, args);
        const k = q["@type"],
          extra = q["@extra"];
        if (extra?.msgAction || k === "sendMessage") {
          window.actionProbe.push(q);
          const result =
            k === "getMessageAvailableReactions"
              ? {
                  "@type": "availableReactions",
                  top_reactions: [
                    { type: { "@type": "reactionTypeEmoji", emoji: "💙" } },
                  ],
                }
              : k === "forwardMessages"
                ? {
                    "@type": "messages",
                    messages: q.message_ids.map((id) => ({
                      id,
                      chat_id: q.chat_id,
                    })),
                  }
                : k === "sendMessage"
                  ? {
                      "@type": "message",
                      id: 1250,
                      date: Math.floor(Date.now() / 1000),
                      chat_id: q.chat_id,
                      content: {
                        "@type": "messageText",
                        text: q.input_message_content.text,
                      },
                    }
                  : { "@type": "ok" };
          window.push({ ...result, "@extra": extra });
          if (k === "addMessageReaction")
            window.push({
              "@type": "updateMessageInteractionInfo",
              chat_id: q.chat_id,
              message_id: q.message_id,
              interaction_info: {
                reactions: {
                  reactions: [
                    { type: q.reaction_type, total_count: 1, is_chosen: true },
                  ],
                },
              },
            });
          return;
        }
        return base(cmd, args);
      };
      window.push({
        "@type": "chat",
        id: 703,
        title: "Команда отправки",
        type: { "@type": "chatTypePrivate", user_id: 703 },
      });
      const baseMsg = {
        chat_id: 112,
        date: Math.floor(Date.now() / 1000),
        sender_id: { "@type": "messageSenderUser", user_id: 112 },
        can_be_saved: true,
      };
      window.push({
        "@type": "updateNewMessage",
        message: {
          ...baseMsg,
          id: 1220,
          content: {
            "@type": "messageText",
            text: {
              text: "День 🦊 тайна",
              entities: [
                {
                  offset: 0,
                  length: 4,
                  type: { "@type": "textEntityTypeBold" },
                },
                {
                  offset: 8,
                  length: 5,
                  type: { "@type": "textEntityTypeSpoiler" },
                },
              ],
            },
          },
        },
      });
      window.push({
        "@type": "updateNewMessage",
        message: {
          ...baseMsg,
          id: 1230,
          content: {
            "@type": "messagePoll",
            poll: {
              question: { text: "Голосуем?" },
              options: [{ text: { text: "Да" } }, { text: { text: "Нет" } }],
              type: {
                "@type": "pollTypeRegular",
              },
              is_anonymous: true,
              allows_multiple_answers: false,
              allows_revoting: false,
              option_order: [1, 0],
              can_see_results: false,
              total_voter_count: 0,
            },
          },
        },
      });
    });
    const msg = page
      .locator(".bubble")
      .filter({ has: page.locator("b", { hasText: "День" }) });
    await msg.getByTitle("Показать спойлер").click();
    await msg.getByText("тайна", { exact: true }).waitFor();
    await msg.getByTitle("Действия с сообщением").click();
    await page.getByRole("button", { name: "Информация о сообщении" }).click();
    await page.getByRole("dialog").getByText("1220").waitFor();
    await page.getByTitle("Закрыть", { exact: true }).click();
    await msg.getByTitle("Действия с сообщением").click();
    await page.getByRole("button", { name: "Реакции", exact: true }).click();
    await page.getByRole("button", { name: "Реакция 💙" }).click();
    await msg.getByTitle("Убрать реакцию 💙").waitFor();
    await page
      .locator(".message-poll")
      .getByRole("button", { name: "Да", exact: true })
      .click();
    await page.waitForFunction(() =>
      window.actionProbe.some(
        (q) => q["@type"] === "setPollAnswer" && q.option_ids[0] === 0,
      ),
    );
    await msg.getByTitle("Действия с сообщением").click();
    await page.getByRole("button", { name: "Цитировать фрагмент" }).click();
    const source = page.locator("#quote-source");
    // Select the exact original text through the browser rather than
    // depending on Home/End behavior in a read-only control across platforms.
    assert.equal(await source.inputValue(), "День 🦊 тайна");
    await source.selectText();
    assert.equal(
      await source.evaluate((el) =>
        el.value.slice(el.selectionStart, el.selectionEnd),
      ),
      "День 🦊 тайна",
    );
    await page.getByRole("button", { name: "Ответить с цитатой" }).click();
    const input = page.locator(".composer textarea");
    await input.fill("Ответ");
    await input.press("Control+a");
    await input.press("Control+b");
    await input.press("End");
    await input.press("Enter");
    await page.waitForFunction(() =>
      window.actionProbe.some(
        (q) =>
          q["@type"] === "sendMessage" &&
          q.reply_to?.quote?.text?.text === "День 🦊 тайна" &&
          q.input_message_content.text.entities?.[0]?.length === 5,
      ),
    );
    await msg.getByTitle("Действия с сообщением").click();
    await page
      .getByRole("button", { name: "Выбрать сообщение", exact: true })
      .click();
    await page
      .locator(".message-line")
      .filter({ has: page.locator(".message-poll") })
      .getByTitle("Выбрать сообщение")
      .click();
    await page.getByTitle("Переслать выбранные").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Команда отправки" })
      .click();
    await page
      .getByRole("button", { name: "Переслать в «Команда отправки»" })
      .click();
    await page.waitForFunction(() =>
      window.actionProbe.some(
        (q) =>
          q["@type"] === "forwardMessages" &&
          q.chat_id === 703 &&
          String(q.message_ids) === "1220,1230",
      ),
    );
    for (const [
      entry,
      category,
      newLang,
      placeholder,
      actions,
      inspect,
      close,
      poll,
    ] of [
      [
        "Настройки",
        "Язык",
        "uk",
        "Повідомлення…",
        "Дії з повідомленням",
        "Інформація про повідомлення",
        "Закрити",
        "Опитування",
      ],
      [
        "Налаштування",
        "Мова",
        "en",
        "Message…",
        "Message actions",
        "Message info",
        "Close",
        "Poll",
      ],
    ]) {
      await page.getByTitle(entry, { exact: true }).click();
      const settings = page.locator(".ws-settings");
      await settings.locator("summary", { hasText: category }).click();
      await settings
        .getByRole("combobox", { name: category })
        .selectOption(newLang);
      await page.locator(".panel.settings .float-right").click();
      await page.getByPlaceholder(placeholder, { exact: true }).waitFor();
      await msg.getByTitle(actions).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: inspect })
        .click();
      await page.getByRole("dialog").getByText("1220").waitFor();
      await page.getByRole("dialog").getByTitle(close).click();
      await page
        .getByLabel(poll, { exact: true })
        .getByText("Голосуем?", { exact: true })
        .waitFor();
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};
