const assert = require("node:assert/strict");
const fs = require("node:fs");
module.exports = async function (context) {
  const p = await context.newPage();
  const out = process.env.SCREENSHOT_DIR || "docs/screenshots";
  fs.mkdirSync(out, { recursive: true });
  const errors = [];
  if (process.env.DEBUG_FIXTURE) {
    p.on("console", (m) => console.log(m.type(), m.text()));
    p.on("worker", (w) => console.log("worker", w.url()));
    p.on("requestfailed", (r) => console.log("requestfailed", r.url()));
  }
  p.on("pageerror", (e) => errors.push(String(e)));
  try {
    await p.goto(process.env.UI_URL || "http://127.0.0.1:4296/");
    await p.locator(".row").first().click();
    await p.locator(".bubble").first().waitFor();
    await p.evaluate(
      ({ ogg }) => {
        window.probes = [];
        const api = window.__TAURI_INTERNALS__,
          old = api.invoke,
          convert = api.convertFileSrc;
        const gif = URL.createObjectURL(
          new Blob(
            [
              Uint8Array.from(
                atob(
                  "R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==",
                ),
                (c) => c.charCodeAt(0),
              ),
            ],
            { type: "image/gif" },
          ),
        );
        const voice = URL.createObjectURL(
          new Blob([Uint8Array.from(atob(ogg), (c) => c.charCodeAt(0))], {
            type: "audio/ogg",
          }),
        );
        api.convertFileSrc = (path, ...args) =>
          path === "/fixture/probe.gif"
            ? gif
            : path === "/fixture/probe.ogg"
              ? voice
              : convert(path, ...args);
        api.invoke = async (name, args) => {
          const q = args?.q;
          if (name === "request" && q?.["@extra"]?.lookup) {
            window.probes.push({
              type: q["@type"],
              chat: q.chat_id,
              kind: q.kind,
              id: q.file_id,
              name: q.name,
              photo: q.photo,
            });
            const replies = {
              getChat: {
                "@type": "chat",
                id: q.chat_id,
                title: "Алексей Орлов",
                type: { "@type": "chatTypePrivate", user_id: 112 },
              },
              getMe: {
                "@type": "user",
                id: 5000,
                first_name: "Тестовый",
                last_name: "Профиль",
                usernames: { active_usernames: ["fixture_self"] },
              },
              getUser: {
                "@type": "user",
                id: 112,
                first_name: "Алексей",
                last_name: "Орлов",
                usernames: { active_usernames: ["fixture_alex"] },
              },
              getUserFullInfo: {
                "@type": "userFullInfo",
                bio: { text: "Данные тестового профиля" },
              },
              getRecentStickers: {
                "@type": "stickers",
                stickers: [
                  {
                    emoji: "🦊",
                    format: { "@type": "stickerFormatWebp" },
                    sticker: {
                      id: 987,
                      local: { is_downloading_completed: false },
                    },
                  },
                ],
              },
              getSavedAnimations: { "@type": "animations", animations: [] },
              pasteAttachment: { "@type": "message", id: 90 },
              sendShelfItem: { "@type": "message", id: 91 },
            };
            const result = replies[q["@type"]];
            if (!result) throw Error("Unexpected request " + q["@type"]);
            queueMicrotask(() =>
              window.push({ ...result, "@extra": q["@extra"] }),
            );
            return;
          }
          return old(name, args);
        };
      },
      {
        ogg: fs
          .readFileSync("tests/fixtures/voice-silence.ogg")
          .toString("base64"),
      },
    );
    const profile = p.locator(".panel.profile");
    await p.locator(".own-profile").click();
    await profile.getByText("@fixture_self").waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".header-profile").click();
    await profile.getByText("@fixture_alex").waitFor();
    await profile.getByText("Данные тестового профиля").waitFor();
    await p.screenshot({
      path: out + "/profile-fixture.png",
      animations: "disabled",
    });
    await p.keyboard.press("Escape");
    const prevented = await p
      .locator(".rail")
      .evaluate(
        (el) =>
          !el.dispatchEvent(
            new MouseEvent("contextmenu", { cancelable: true, bubbles: true }),
          ),
      );
    assert.equal(
      prevented,
      true,
      "browser context menu is suppressed on navigation",
    );
    const paste = async (kind) =>
      p.locator(".composer textarea").evaluate((el, type) => {
        const transfer = new DataTransfer();
        // A valid one-pixel PNG, created by this test.
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 2;
        const bytes = Uint8Array.from(
          atob(canvas.toDataURL().split(",")[1]),
          (c) => c.charCodeAt(0),
        );
        transfer.items.add(
          new File(
            [bytes],
            type === "paste" ? "clipboard.png" : "dropped.bin",
            {
              type: type === "paste" ? "image/png" : "application/octet-stream",
            },
          ),
        );
        el.dispatchEvent(
          type === "paste"
            ? new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: transfer,
              })
            : new DragEvent("drop", {
                bubbles: true,
                cancelable: true,
                dataTransfer: transfer,
              }),
        );
      }, kind);
    await paste("paste");
    await p.locator(".attachment-draft img").waitFor();
    assert.equal(
      await p.evaluate(() =>
        window.probes.some((q) => q.type === "pasteAttachment"),
      ),
      false,
    );
    await p.screenshot({
      path: out + "/clipboard-fixture.png",
      animations: "disabled",
    });
    await p.locator(".attachment-draft").getByText("Отправить").click();
    await p.locator(".attachment-draft").waitFor({ state: "detached" });
    await paste("drop");
    await p.locator(".attachment-draft").getByText("dropped.bin").waitFor();
    await p.locator(".attachment-draft").getByTitle("Отмена").click();
    const captures = await p.evaluate(() =>
      window.probes.filter((q) => q.type === "pasteAttachment"),
    );
    assert.equal(captures.length, 1);
    assert.equal(captures[0].chat, 112);
    assert.equal(captures[0].photo, true);
    await p.getByTitle("Эмодзи", { exact: true }).click();
    await p.getByRole("tab", { name: "GIF", exact: true }).click();
    await p
      .getByText("Здесь появятся ваши сохранённые GIF из Telegram.")
      .waitFor();
    await p.getByRole("tab", { name: "Стикеры", exact: true }).click();
    await p.locator(".shelf-tile").click();
    await p.waitForFunction(() =>
      window.probes.some(
        (q) =>
          q.type === "sendShelfItem" &&
          q.kind === "sticker" &&
          q.id === 987 &&
          q.chat === 112,
      ),
    );
    await p.evaluate(() => {
      const push = (id, content) =>
        window.push({
          "@type": "updateNewMessage",
          message: {
            id,
            chat_id: 112,
            date: Math.floor(Date.now() / 1000),
            content,
            sender_id: { "@type": "messageSenderUser", user_id: 112 },
          },
        });
      const file = (id, path) => ({
        id,
        size: 300,
        local: { path, is_downloading_completed: true },
      });
      push(950, {
        "@type": "messageAnimation",
        animation: {
          mime_type: "image/gif",
          animation: file(222, "/fixture/probe.gif"),
        },
      });
      push(951, {
        "@type": "messageVoiceNote",
        voice_note: { duration: 1, voice: file(223, "/fixture/probe.ogg") },
      });
      // Simulate a WebView that rejects Ogg, not user permission or initial click.
      const play = HTMLMediaElement.prototype.play;
      let first = true;
      HTMLMediaElement.prototype.play = function () {
        if (this.tagName === "AUDIO" && first) {
          first = false;
          return Promise.reject(
            new DOMException("Unsupported", "NotSupportedError"),
          );
        }
        return play.call(this);
      };
    });
    await p.locator("img.message-animation").evaluate((img) => img.decode());
    await p.locator(".player audio").waitFor({ state: "attached" });
    await p.locator(".player button").first().click();
    await p.waitForFunction(
      () => window.logs.some((row) => row[0] === "openMessageContent"),
      null,
      { timeout: 12000 },
    );
    assert.equal(await p.locator(".player-error").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "hotfix: profiles, paste confirmation, drop cancellation, media picker, real GIF decode, local WASM voice fallback and WebView context menu passed (synthetic TDLib fixture).",
    );
  } catch (e) {
    if (process.env.DEBUG_FIXTURE)
      console.error(
        await p.evaluate(() => ({
          errors: document.querySelector(".player-error")?.textContent,
          player: document.querySelector(".player")?.textContent,
          src: document.querySelector(".player audio")?.currentSrc,
          logs: window.logs?.slice(-10),
        })),
      );
    throw e;
  } finally {
    await p.close();
  }
};
