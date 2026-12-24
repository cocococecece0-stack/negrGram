const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  });
  try {
    const p = await b.newPage({
      viewport: { width: 1280, height: 830 },
      locale: "ru-RU",
    });
    p.setDefaultTimeout(15000);
    p.on("console", (m) => console.log(m.text().slice(0, 200)));
    p.on("requestfailed", (r) => console.log(r.url()));
    p.on("pageerror", (e) => {
      console.error(e);
      process.exitCode = 1;
    });
    await p.addInitScript(() => {
      let emit;
      window.logs = [];
      window.push = (x) => emit(x);
      const t = Date.UTC(2026, 0, 12, 11, 24) / 1000;
      const msg = (text, id, out = false) => ({
        chat_id: 112,
        id,
        date: t - 60 * (7 - id),
        sender_id: { user_id: out ? 1 : 112 },
        is_outgoing: out,
        content: { "@type": "messageText", text: { text } },
      });
      const list = [
        msg("Привет! Уже посмотрел новый макет?", 1),
        msg("Да, особенно понравилась панель чатов.", 2, true),
        {
          ...msg("Отправлю старую версию чуть позже.", 3),
          deleted_at: t - 140,
        },
        msg("Давай сравним две темы на большом экране.", 4),
        { ...msg("Хорошо, в 15:30 удобно?", 5, true), edit_date: t - 60 },
        msg("Да, до встречи!", 6),
      ];
      window.__TAURI_INTERNALS__ = {
        convertFileSrc: (x) => "/logo.png",
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { label: "main" },
        },
        transformCallback: (f) => f,
        invoke: async (k, a) => {
          if (k === "plugin:event|listen" && a.event === "td")
            emit = (v) => a.handler({ payload: v });
          if (a?.q) {
            if (!window.stress)
              window.logs.push([a.q["@type"], a.q.type?.["@type"]]);
            if (a.q.audio) window.voice = atob(a.q.audio).slice(0, 60);
          }
          if (k === "start") {
            setTimeout(() => {
              emit({ "@type": "vault", ready: true });
              emit({
                "@type": "updateChatActiveStories",
                active_stories: {
                  chat_id: 112,
                  stories: [{ story_id: 32 }, { story_id: 33 }],
                },
              });
              emit({
                "@type": "updateAuthorizationState",
                authorization_state: { "@type": "authorizationStateReady" },
              });
              emit({
                "@type": "updateChatFolders",
                chat_folders: [{ name: { text: { text: "Работа" } }, id: 2 }],
              });
              emit({
                "@type": "user",
                id: 112,
                first_name: "Алексей",
                last_name: "Орлов",
              });
              [
                "Алексей Орлов",
                "Дизайн-студия",
                "София Миронова",
                "Рабочая группа",
                "Илья Волков",
                "Городские новости",
                "Мария Белова",
                "Книжный клуб",
              ].forEach((title, i) =>
                emit({
                  "@type": "chat",
                  id: 112 + i * 47,
                  title,
                  type: {
                    "@type": i % 2 ? "chatTypeSupergroup" : "chatTypePrivate",
                  },
                  unread_count: [0, 3, 0, 16, 0, 8, 0, 1][i],
                  last_message: {
                    ...msg(
                      [
                        "Да, до встречи!",
                        "Обновили библиотеку иконок",
                        "Спасибо за ссылку!",
                        "Готовим презентацию",
                        "Фотографии с выставки",
                        "Афиша на выходные",
                        "Записала в календарь",
                        "Выбираем книгу",
                      ][i],
                      7,
                    ),
                    date: t - i * 820,
                  },
                }),
              );
            }, 20);
            return {};
          }
          if (a?.q?.["@type"] === "searchChatMessages")
            emit({
              "@type": "foundChatMessages",
              messages: list.filter((m) =>
                m.content.text.text.includes(a.q.query),
              ),
              "@extra": a.q["@extra"],
            });
          if (a?.q?.["@type"] === "sendMessage")
            emit({
              "@type": "error",
              code: 400,
              message: "TEST_SEND_ERROR",
              "@extra": a.q["@extra"],
            });
          if (a?.q?.["@type"] === "getStory")
            emit({
              "@type": "story",
              poster_chat_id: 112,
              id: a.q.story_id,
              content: {
                photo: {
                  sizes: [
                    {
                      photo: {
                        id: 900,
                        local: {
                          is_downloading_completed: true,
                          path: "/logo.png",
                        },
                      },
                    },
                  ],
                },
              },
            });
          if (a?.q?.["@type"] === "getChatHistory")
            emit({
              "@type": "messages",
              messages: window.stress
                ? Array.from({ length: 500 }, (_, i) => ({
                    ...msg("Тест " + i, i + 1),
                    chat_id: a.q.chat_id,
                  }))
                : list,
              "@extra": a.q["@extra"],
            });
          if (a?.q?.["@type"] === "history")
            emit({
              "@type": "history",
              items: [
                {
                  at: t - 90,
                  content: msg("Хорошо, в 15:00 удобно?", 5).content,
                },
              ],
            });
        },
      };
    });
    await p.goto("http://127.0.0.1:4296/");
    const snap = async (name) => {
      await p.waitForTimeout(380);
      await p.screenshot({ path: "test-output/screenshots/" + name + ".png" });
    };

    await p.locator(".row").first().click();
    await p.locator(".deleted").waitFor();
    const field = p.locator(".composer textarea");
    await field.fill("Черновик");
    await p.locator(".row").nth(1).click();
    if (await field.inputValue()) throw Error("draft leaked to another chat");
    await p.getByTitle("Закрепить чат").click();
    await p
      .locator(".row")
      .first()
      .filter({ hasText: "Дизайн-студия" })
      .waitFor();
    await p.getByTitle("Открепить чат").click();
    await p.locator(".row").first().click();
    if ((await field.inputValue()) !== "Черновик") throw Error("draft lost");
    await field.press("Enter");
    await p.getByText("TEST_SEND_ERROR").click();
    if ((await field.inputValue()) !== "Черновик")
      throw Error("failed send lost");
    await field.fill("");
    await p.keyboard.press("Control+f");
    await p.locator(".finder input").fill("макет");
    await p.locator(".hits button").first().waitFor();
    await snap("08-search-demo");
    await p.locator(".hits button").first().click();
    await p.locator(".finder").waitFor({ state: "detached" });
    await p.locator(".highlight").waitFor();
    await p.locator(".highlight").waitFor({ state: "detached" });
    await p.evaluate(() =>
      window.push({
        "@type": "updateChatReadOutbox",
        chat_id: 112,
        last_read_outbox_message_id: 5,
      }),
    );
    await p.locator('[aria-label="Прочитано"]').first().waitFor();
    await p.keyboard.press("Control+Slash");
    await p.locator(".shortcut").first().waitFor();
    await p.keyboard.press("Escape");
    console.log(
      "draft isolation, error recovery, pinning, search, read receipts and shortcuts passed",
    );
    await snap("03-chat-demo");
    await p.getByText("изм.", { exact: true }).click();
    await snap("04-history-demo");
    await p.mouse.click(100, 150);
    await p.getByText("Настроить интерфейс").click();
    await snap("05-style-demo");
    await p.mouse.click(100, 150);
    await p.getByTitle("Режим призрака").click();
    await p.getByText("Настройки", { exact: true }).click();
    await snap("06-settings-demo");
    await p.mouse.click(100, 150);
    await p.locator(".row .ringStory").click();
    await p.locator(".story img").waitFor();

    await p.waitForFunction(
      () => window.logs.filter(([k]) => k === "getStory").length === 2,
    );
    await p.waitForFunction(
      () => document.querySelector(".story img")?.naturalWidth > 0,
    );
    await p.locator(".story button").first().click();
    if (
      await p.evaluate(() =>
        window.logs.some(([k]) => k === "openStory" || k === "closeStory"),
      )
    )
      throw Error("Ghost story");
    console.log("stories passed");
    await p.getByTitle("Голосовое сообщение").click();

    await p.getByTitle("Остановить").waitFor();
    await p.waitForTimeout(1950);
    await p.getByTitle("Остановить").click();
    await p.getByTitle("Воспроизвести").click();
    await p.getByTitle("Пауза").waitFor();
    await p.getByText("1×", { exact: true }).click();
    await snap("07-voice");
    await p.getByTitle("Отправить голосовое").click();
    await p.waitForFunction(
      () =>
        window.voice?.startsWith("OggS") && window.voice.includes("OpusHead"),
    );
    console.log("opus passed");
    await p.context().setOffline(true);
    await p.waitForFunction(() =>
      window.logs.some(([k, v]) => v === "networkTypeNone"),
    );
    await p.evaluate(() =>
      window.push({
        "@type": "updateConnectionState",
        state: { "@type": "connectionStateWaitingForNetwork" },
      }),
    );
    await p.getByText("Нет сети").waitFor();
    await p.context().setOffline(false);
    await p.waitForFunction(() =>
      window.logs.some(([k, v]) => v === "networkTypeOther"),
    );
    await p.evaluate(() =>
      window.push({
        "@type": "updateConnectionState",
        state: { "@type": "connectionStateReady" },
      }),
    );
    await p.locator(".network").waitFor({ state: "detached" });
    console.log("network passed");
    const cdp = await p.context().newCDPSession(p);
    await p.evaluate(() => (window.stress = true));
    for (let n = 0; n < 6; n++) {
      await p.evaluate(async () => {
        const tick = () => new Promise((r) => requestAnimationFrame(r));
        for (let i = 0; i < 20; i++) {
          document.querySelectorAll(".row")[i % 2].click();
          await tick();
          const el = document.querySelector(".feed");
          for (let j = 0; j < 6; j++) {
            el.scrollTop = (el.scrollHeight * j) / 6;
            await tick();
          }
        }
      });
      await cdp.send("HeapProfiler.collectGarbage");
      console.log(
        "heap",
        (await cdp.send("Runtime.getHeapUsage")).usedSize,
        await cdp.send("Memory.getDOMCounters"),
      );
    }
  } finally {
    await b.close();
  }
})();
