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
    const context = await b.newContext({
      viewport: { width: 1280, height: 830 },
      locale: "ru-RU",
    });
    const p = await context.newPage();
    p.setDefaultTimeout(15000);
    p.on("console", (m) => {
      if (m.type() === "error") {
        console.error(m.text());
        process.exitCode = 1;
      }
    });
    p.on("requestfailed", (r) => console.log(r.url()));
    p.on("pageerror", (e) => {
      console.error(e);
      process.exitCode = 1;
    });
    await context.addInitScript(() => {
      let emit,
        lock,
        pin = "",
        slot =
          location.search === "?authProbe"
            ? 2
            : Number(sessionStorage.slot || 1);
      const session = { slot, generation: crypto.randomUUID() };
      let locked = false;

      window.probeAuth = location.search === "?authProbe";
      window.authCalls = [];
      window.logs = [];
      window.avatarCalls = [];
      window.mediaDownloads = [];
      const portrait = document.createElement("canvas");
      portrait.width = portrait.height = 48;
      const paint = portrait.getContext("2d");
      if (paint) {
        paint.fillStyle = "#c5a57b";
        paint.fillRect(0, 0, 48, 48);
        paint.fillStyle = "#355d78";
        paint.beginPath();
        paint.arc(24, 42, 18, 0, Math.PI * 2);
        paint.fill();
        paint.fillStyle = "#65523f";
        paint.beginPath();
        paint.arc(24, 18, 11, 0, Math.PI * 2);
        paint.fill();
      }
      const portraitURL = paint ? portrait.toDataURL("image/png") : "";
      window.demoMini = paint
        ? portrait.toDataURL("image/jpeg").split(",")[1]
        : "";
      const illustrations = [
        ["#48678f", "#c1d9ec", "#395f8c"],
        ["#80566a", "#ecc8a6", "#754b50"],
        ["#3d7e77", "#d9e9d4", "#305954"],
        ["#6373a1", "#eabca5", "#4c4971"],
        ["#9c795d", "#f1d7b4", "#7c5346"],
      ].map(([bg, skin, shirt], i) => {
        paint.fillStyle = bg;
        paint.fillRect(0, 0, 48, 48);
        paint.fillStyle = shirt;
        paint.beginPath();
        paint.ellipse(24, 47, 23, 18, 0, 0, Math.PI * 2);
        paint.fill();
        paint.fillStyle = skin;
        paint.beginPath();
        paint.ellipse(24, 20, 11, 14, 0, 0, Math.PI * 2);
        paint.fill();
        paint.fillStyle = [
          "#24394a",
          "#553244",
          "#3b302b",
          "#473851",
          "#584539",
        ][i];
        paint.beginPath();
        paint.ellipse(24, 12, 13, 9, 0, Math.PI, Math.PI * 2);
        paint.fill();
        paint.fillStyle = "#293544";
        paint.fillRect(20, 20, 2, 2);
        paint.fillRect(27, 20, 2, 2);
        return portrait.toDataURL("image/png");
      });
      const imageFile = (id, path) => ({
        id,
        size: 3200,
        local: {
          is_downloading_completed: !!path,
          can_be_downloaded: true,
          path: path || "",
        },
      });
      window.push = (x) => emit(x);
      const t = Math.floor(Date.now() / 1000) - 1200;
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
        msg("И не забудь прислать ссылку на новый макет.", 7),
        msg("Вечером посмотрю с телефона ✨", 8),
      ];
      window.__TAURI_INTERNALS__ = {
        convertFileSrc: (x) =>
          x === "/fixture/avatar-decode-error.png"
            ? "data:image/png;base64,AAAA"
            : x.startsWith("/fixture/") && portraitURL
              ? x === "/fixture/big.png"
                ? illustrations[1]
                : x.startsWith("/fixture/other-")
                  ? illustrations[
                      Number(x.match(/other-(\d+)/)?.[1] || 0) %
                        illustrations.length
                    ]
                  : portraitURL
              : x.startsWith("blob:")
                ? x
                : "/logo.png",
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { label: "main" },
        },
        transformCallback: (f) => f,
        invoke: async (k, a) => {
          if (k === "plugin:event|listen" && a.event === "td") {
            emit = (v) => a.handler({ payload: { session, payload: v } });
            window.pushScoped = (source, payload) =>
              a.handler({ payload: { session: source, payload } });
            window.testSession = session;
          }
          if (k === "plugin:event|listen" && a.event === "locked")
            lock = () => {
              locked = true;
              a.handler({});
            };
          if (k === "security") {
            if (a.op === "change") pin = a.newPin;
            if (a.op === "lock") locked = true;
            if (a.op === "unlock") {
              if (a.pin !== pin) throw "Неверный PIN";
              locked = false;
            }
            window.idle = lock;
            return { locked, enabled: !!pin, ...session, minutes: 5 };
          }
          if (
            (k === "request" || k === "start" || k === "avatar_data") &&
            (a.session?.slot !== slot ||
              a.session?.generation !== session.generation)
          )
            throw Error("Stale session request");
          if (k === "avatar_data") {
            window.avatarCalls.push(a.fileId);
            return a.fileId === 502 ? illustrations[0] : null;
          }
          if (k === "transfer") {
            window.saved = a;
            return a.op === "import" ? { accent: "#258ae0" } : true;
          }
          if (a?.q?.["@type"] === "switch") {
            sessionStorage.slot = a.q.slot;
            location.reload();
            return;
          }
          const command = a?.q?.["@type"];
          if (
            window.probeAuth &&
            [
              "params",
              "setAuthenticationPhoneNumber",
              "checkAuthenticationCode",
              "checkAuthenticationPassword",
            ].includes(command)
          ) {
            window.authCalls.push({ command, auth: a.q["@extra"].auth });
            return; // IPC accepted; the test controls the later TDLib events.
          }
          if (a?.q?.["@type"] === "params") {
            emit({
              "@type": "updateAuthorizationState",
              authorization_state: {
                "@type": "authorizationStateWaitPhoneNumber",
              },
            });
            return;
          }
          if (a?.q?.["@type"] === "timeline") {
            const items = [
              { ...list[2], event: "deleted", at: t },
              { ...list[4], event: "edited", at: t - 120 },
            ];
            emit({
              ...a.q,
              items: items.filter(
                (m) =>
                  (!a.q.event || m.event === a.q.event) &&
                  (!a.q.chat_id || m.chat_id === a.q.chat_id) &&
                  m.content.text.text.includes(a.q.query),
              ),
            });
          }
          if (a?.q) {
            if (a.q["@type"] === "downloadFile")
              window.mediaDownloads.push(a.q.file_id);
            if (!window.stress)
              window.logs.push([a.q["@type"], a.q.type?.["@type"]]);
            if (a.q.audio) window.voice = atob(a.q.audio).slice(0, 60);
          }
          if (k === "start") {
            setTimeout(() => {
              if (slot === 2) {
                emit({
                  "@type": "updateAuthorizationState",
                  authorization_state: {
                    "@type": "authorizationStateWaitTdlibParameters",
                  },
                });
                return;
              }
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
                profile_photo: { small: imageFile(501, "") },
                status: {
                  "@type": "userStatusOnline",
                  expires: Date.now() / 1000 + 1800,
                },
                verification_status: { is_verified: true },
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
                    user_id: i % 2 ? undefined : 112 + i * 47,
                    is_channel: i === 5,
                    supergroup_id: i % 2 ? 112 + i * 47 : undefined,
                  },
                  ...(i === 1
                    ? {
                        photo: {
                          small: imageFile(
                            502,
                            "/fixture/avatar-decode-error.png",
                          ),
                        },
                      }
                    : i === 2
                      ? { photo: { big: imageFile(503, "/fixture/big.png") } }
                      : i > 2 && i < 6
                        ? {
                            photo: {
                              small: imageFile(
                                504 + i,
                                "/fixture/other-" + i + ".png",
                              ),
                            },
                          }
                        : {}),
                  unread_count: [0, 3, 0, 16, 0, 8, 0, 1][i],
                  notification_settings: {
                    use_default_mute_for: false,
                    mute_for: i === 5 ? 3600 : 0,
                  },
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
              setTimeout(
                () =>
                  emit({
                    "@type": "updateFile",
                    file: imageFile(501, "/fixture/portrait.png"),
                  }),
                60,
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
                ? Array.from({ length: 1250 }, (_, i) => ({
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
    await require("./auth-ui.cjs")(context);
    if (process.env.AUTH_ONLY === "1") return;
    await require("./media-ui.cjs")(context);
    await require("./layout-ui.cjs")(context);
    await p.goto("http://127.0.0.1:4296/");
    const snap = async (name) => {
      await p.waitForTimeout(380);
      await p.screenshot({ path: "docs/screenshots/" + name + ".png" });
    };

    await p.locator(".row").first().click();
    await p.locator(".deleted").waitFor();
    await p.locator(".bubble.group-prev").first().waitFor();
    await p.locator(".row .avatar img").first().waitFor();
    await p.waitForFunction(() =>
      getComputedStyle(
        document.querySelector("header"),
      ).backdropFilter.includes("blur"),
    );
    if (await p.locator("canvas.lens,canvas.wall").count())
      throw Error("canvas refraction still present");
    if (
      await p.evaluate(() =>
        [...document.querySelectorAll(".bubble,.row")].some(
          (el) => getComputedStyle(el).backdropFilter !== "none",
        ),
      )
    )
      throw Error("per-row blur");
    console.log("native glass and panel scope passed");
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
    await p.locator(".feed").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await snap("03-chat-demo");
    await p.getByText("изм.", { exact: true }).click();
    await snap("04-history-demo");
    await p.mouse.click(100, 150);
    await p.getByText("Настроить интерфейс").click();
    await p.getByText("Tinted", { exact: true }).click();
    if (
      (await p.evaluate(() =>
        document.documentElement.style.getPropertyValue("--accent"),
      )) !== "#91a9e8"
    )
      throw Error("theme");
    await snap("05-style-demo");
    if (
      !(await p
        .locator(".style")
        .evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
    )
      throw Error("style clipped");
    const raster = await p.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 32;
      canvas.height = 32;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#254965";
      ctx.fillRect(0, 0, 32, 32);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    await p.locator(".style input[type=file]").setInputFiles({
      name: "wallpaper.png",
      mimeType: "image/png",
      buffer: Buffer.from(raster, "base64"),
    });
    await p.waitForFunction(() =>
      document
        .querySelector(".wall")
        .style.backgroundImage.includes("data:image/png"),
    );
    await p.getByTitle("Убрать обои").click();
    await p.waitForFunction(
      () =>
        !document
          .querySelector(".wall")
          .style.backgroundImage.includes("data:image/png"),
    );
    await p.locator(".style select").selectOption("Максимум FPS");
    await p.waitForFunction(
      () =>
        getComputedStyle(document.querySelector(".style")).backdropFilter ===
        "none",
    );
    await p.locator(".style select").selectOption("Баланс");
    await p.waitForFunction(() =>
      getComputedStyle(
        document.querySelector(".style"),
      ).backdropFilter.includes("blur"),
    );
    console.log("glass performance mode passed");
    await p.getByText("Night", { exact: true }).click();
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

    await p.getByText("Архив", { exact: true }).click();
    await p.locator(".record").nth(1).waitFor();
    await snap("09-archive");
    await p.getByLabel("Чат", { exact: true }).selectOption("112");
    await p.getByLabel("Событие").selectOption("deleted");
    await p.getByPlaceholder("Поиск в архиве").fill("старую");
    await p.locator(".record").click();
    await p.locator(".timeline").waitFor({ state: "detached" });
    await p.getByTitle("Экспорт переписки").click();
    await p.getByText("Markdown", { exact: true }).click();
    await p.waitForFunction(
      () => window.saved?.op === "md" && window.saved.data.length === 8,
    );
    await p.locator(".error").click();
    await p.keyboard.press("Escape");
    await p.evaluate(() => {
      for (let id of [20, 21])
        window.push({
          "@type": "updateNewMessage",
          message: {
            id,
            chat_id: 112,
            date: Math.floor(Date.now() / 1000) + id,
            content: {
              photo: {
                sizes: [
                  {
                    photo: {
                      id,
                      local: {
                        path: "/logo.png",
                        is_downloading_completed: true,
                      },
                    },
                  },
                ],
              },
            },
          },
        });
    });
    await p.getByTitle("Открыть медиа").first().click();
    await p.getByTitle("Увеличить").click();
    await p.getByText("125%", { exact: true }).waitFor();
    await p.keyboard.press("ArrowRight");
    await p.getByText("2 / 2").waitFor();
    await p.keyboard.press("ArrowLeft");
    await p.getByText("1 / 2").waitFor();
    await p.waitForFunction(
      () => document.querySelector(".stage img")?.naturalWidth > 0,
    );
    await snap("10-gallery");
    await p.getByText("Сохранить", { exact: true }).click();
    await p.waitForFunction(() => window.saved.op === "jpg");
    await p.keyboard.press("Escape");
    await p.locator(".error").click();
    await p.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 100;
      const context = canvas.getContext("2d");
      const stream = canvas.captureStream(10);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const clip = new Promise(
        (resolve) => (recorder.ondataavailable = (e) => resolve(e.data)),
      );
      recorder.start();
      for (let i = 0; i < 12; i++) {
        context.fillStyle = i % 2 ? "navy" : "purple";
        context.fillRect(0, 0, 100, 100);
        await new Promise((r) => setTimeout(r, 100));
      }
      recorder.stop();
      const path = URL.createObjectURL(await clip);
      stream.getTracks().forEach((t) => t.stop());
      window.push({
        "@type": "updateNewMessage",
        message: {
          chat_id: 112,
          id: 22,
          date: Math.floor(Date.now() / 1000) + 22,
          content: {
            "@type": "messageVideoNote",
            video_note: {
              duration: 1,
              video: {
                id: 22,
                local: { path, is_downloading_completed: true },
              },
            },
          },
        },
      });
    });
    await p.locator(".circle").waitFor();
    await p.locator(".player").getByText("1×", { exact: true }).click();
    await p.locator(".player").getByText("1.5×", { exact: true }).click();
    await p.locator(".player").getByText("2×", { exact: true }).waitFor();
    await p.getByTitle("Воспроизвести").click();
    await p.waitForFunction(
      () => document.querySelector(".circle").currentTime > 0,
    );
    if (
      await p.evaluate(() =>
        window.logs.some(([k]) => k === "openMessageContent"),
      )
    )
      throw Error("Ghost playback");
    console.log("video note, speed and ghost playback passed");
    await p.getByText("Настройки", { exact: true }).click();
    await p.getByText("Экспорт JSON", { exact: true }).click();
    await p.waitForFunction(
      () => window.saved.op === "settings" && window.saved.data.ghost,
    );
    await p.locator(".error").click();
    await p.getByText("Импорт JSON", { exact: true }).click();
    await p.locator(".error").click();
    await p.locator('[name="newPin"]').fill("123456");
    await p.getByText("Сохранить PIN").click();
    await p.keyboard.press("Escape");
    await p.getByTitle("Заблокировать").click();
    await p.getByPlaceholder("PIN", { exact: true }).waitFor();
    await snap("11-lock");
    for (const code of ["000000", "123456"]) {
      await p.locator('[name="pin"]').fill(code);
      await p.getByText("Разблокировать").click();
      if (code === "000000") await p.getByText("Неверный PIN").waitFor();
    }
    await p.locator(".row").first().waitFor();
    await p.evaluate(() => window.idle());
    await p.locator('[name="pin"]').fill("123456");
    await p.getByText("Разблокировать").click();
    const firstSession = await p.evaluate(() => window.testSession);
    await p.getByTitle("Аккаунт 2").click();
    await p.getByPlaceholder("api_id").waitFor();
    await p.evaluate(
      (old) =>
        window.pushScoped(old, {
          "@type": "updateAuthorizationState",
          authorization_state: { "@type": "authorizationStateReady" },
        }),
      firstSession,
    );
    if (!(await p.getByPlaceholder("api_id").isVisible()))
      throw Error("Slot 1 ready event affected slot 2");
    await snap("01-login");
    await p.getByPlaceholder("api_id").fill("12345");
    await p.getByPlaceholder("api_hash").fill("a".repeat(32));
    await p.getByText("Продолжить").click();
    await p.getByText("Номер телефона").waitFor();
    await p.getByTitle("Аккаунт 3").click();
    await p.locator(".row").first().waitFor();
    await p.getByTitle("Аккаунт 1").click();
    await p.locator(".row").first().waitFor();
    await p.evaluate(
      (old) =>
        window.pushScoped(old, {
          "@type": "updateAuthorizationState",
          authorization_state: { "@type": "authorizationStateWaitCode" },
        }),
      firstSession,
    );
    if (!(await p.locator(".row").first().isVisible()))
      throw Error("Previous generation of slot 1 affected the reopened slot");
    for (const width of [930, 1280]) {
      await p.setViewportSize({ width, height: 760 });
      await p.locator(".row").first().click();
      if (
        await p.evaluate(() =>
          [
            ...document.querySelectorAll(
              ".composer, .row em, nav button, header button, .custom, .bubble footer, .search",
            ),
          ].some((el) => el.scrollWidth > el.clientWidth + 2),
        )
      )
        throw Error("control overflow " + width);
      for (const tab of await p.locator(".tabs button").all()) {
        await tab.evaluate((el) =>
          el.scrollIntoView({ inline: "nearest", behavior: "instant" }),
        );
        if (
          !(await tab.evaluate((el) => {
            const b = el.getBoundingClientRect(),
              a = el.parentElement.getBoundingClientRect();
            return (
              b.left >= a.left - 1 &&
              b.right <= a.right + 1 &&
              el.scrollWidth <= el.clientWidth + 1
            );
          }))
        )
          throw Error("tab clipped");
      }
    }
    console.log(
      "archive, export, viewer, settings, pin, idle, switch, auth and tabs passed",
    );
    const fallback = await p.context().newPage();
    fallback.on("pageerror", (e) => {
      console.error(e);
      process.exitCode = 1;
    });
    await fallback.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null;
    });
    await fallback.goto("http://127.0.0.1:4296/");
    await fallback.locator(".row").first().click();
    await fallback.locator(".deleted").waitFor();
    await fallback.close();
    console.log("no-canvas fallback passed");
    const cdp = await p.context().newCDPSession(p);
    await p.evaluate(() => (window.stress = true));
    await p.locator(".row").nth(1).click();
    await p.waitForFunction(
      () => document.querySelector(".feed")?.scrollTop > 60000,
    );
    await p.evaluate(() => {
      const feed = document.querySelector(".feed");
      feed.scrollTop = feed.scrollHeight / 2;
    });
    await p.locator(".down b").getByText("3", { exact: true }).waitFor();
    await p.locator(".row").first().click();
    await p.locator(".row").nth(1).click();
    await p.waitForFunction(() => {
      const feed = document.querySelector(".feed");
      return (
        feed &&
        feed.scrollTop / feed.scrollHeight > 0.4 &&
        feed.scrollTop / feed.scrollHeight < 0.6
      );
    });
    await p.locator(".down").click();
    await p.waitForFunction(() => {
      const feed = document.querySelector(".feed");
      return feed.scrollTop / feed.scrollHeight > 0.95;
    });
    console.log("scroll restoration and unread badge passed");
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
      if (
        !(await p.evaluate(
          () =>
            document.querySelector(".feed").scrollHeight > 60000 &&
            document.querySelectorAll(".bubble").length < 80,
        ))
      )
        throw Error("virtualization failed");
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
