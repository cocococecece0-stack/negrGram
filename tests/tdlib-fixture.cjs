// Synthetic Tauri/TDLib boundary for browser tests only. All rendered UI is production build code.
module.exports = async (context) =>
  context.addInitScript(() => {
    let emit,
      lock,
      pin = "",
      slot = ["?authProbe", "?proxyBootstrap"].includes(location.search)
        ? 2
        : Number(sessionStorage.slot || 1);
    const session = { slot, generation: crypto.randomUUID() };
    let locked = false;

    window.probeAuth = ["?authProbe", "?proxyBootstrap"].includes(
      location.search,
    );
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
    const illustrations = !paint
      ? []
      : [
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
    const t =
      Math.floor(
        (location.search === "?visual"
          ? Date.parse("2025-12-25T12:00:00Z")
          : Date.now()) / 1000,
      ) - 1200;
    const msg = (text, id, out = false) => ({
      chat_id: 112,
      id,
      date: t - 60 * (7 - id),
      sender_id: { user_id: out ? 1 : 112 },
      is_outgoing: out,
      can_be_saved: true,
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
              if (location.search === "?proxyBootstrap") return;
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
                has_protected_content: false,
                message_auto_delete_time: 0,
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
