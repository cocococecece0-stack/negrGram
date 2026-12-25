const assert = require("node:assert/strict");
module.exports = async function workspaceUI(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  try {
    await page.goto(process.env.UI_URL || "http://127.0.0.1:4296/");
    await page.locator(".row").first().waitFor();
    await page.evaluate(() => {
      const core = window.__TAURI_INTERNALS__,
        orig = core.invoke,
        entries = new Map();
      core.invoke = async (k, a) => {
        if (k === "request" && a.q["@type"] === "workspaceVault") {
          const { op, key, entry } = a.q;
          if (op === "put") entries.set(key, { ...entry, key });
          if (op === "remove") entries.delete(key);
          window.push({
            "@type": "workspaceSnapshot",
            entries: [...entries.values()],
          });
          return;
        }
        return orig(k, a);
      };
    });
    const pick = async (name) => {
      await page.keyboard.press("Control+k");
      const box = page.getByRole("combobox", {
        name: "Чат, контакт или команда…",
      });
      await box.fill(name);
      await box.press("Enter");
    };
    await pick("Алексей Орлов");
    await page
      .locator("header .header-title")
      .getByText("Алексей Орлов")
      .waitFor();
    await pick("Фокус");
    await page.getByLabel("Алексей Орлов", { exact: true }).check();
    await page.getByRole("switch", { name: "Фокус", exact: true }).check();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".row").count(), 1);
    await page.getByRole("button", { name: /Фокус · 1/ }).click();
    await page.getByRole("switch", { name: "Фокус", exact: true }).uncheck();
    await page.keyboard.press("Escape");
    await pick("Рабочее пространство");
    await page.getByRole("button", { name: "Закрепить во вкладках" }).click();
    await page.getByRole("button", { name: "Шаблон", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Текст" })
      .fill("Draft from local template");
    await page.getByRole("button", { name: "Добавить", exact: true }).click();
    await page.getByTitle("В черновик").click();
    assert.equal(
      await page.locator(".composer textarea").inputValue(),
      "Draft from local template",
    );
    assert.equal(
      await page.locator(".workspace-tabs button").first().textContent(),
      "Алексей Орлов",
    );
    await pick("Рабочее пространство");
    await page.getByRole("button", { name: "Метка", exact: true }).click();
    await page.getByRole("textbox", { name: "Текст" }).fill("QA");
    await page.getByRole("button", { name: "Добавить", exact: true }).click();
    await page
      .locator(".entry-text")
      .getByText("QA", { exact: true })
      .waitFor()
      .catch(() =>
        page.getByRole("button", { name: "QA", exact: true }).waitFor(),
      );
    await page.keyboard.press("Escape");
    await pick("#QA");
    await page
      .locator("header .header-title")
      .getByText("Алексей Орлов")
      .waitFor();
    await page.evaluate(() => {
      window.push({
        "@type": "chat",
        id: 112,
        title: "Алексей Орлов",
        type: { "@type": "chatTypePrivate", user_id: 112 },
        has_protected_content: false,
        message_auto_delete_time: 0,
      });
      for (const [id, name, secret] of [
        [999123, "proof.pdf", false],
        [999124, "hidden.pdf", true],
      ])
        window.push({
          "@type": "updateNewMessage",
          message: {
            chat_id: 112,
            id,
            date: 1798167000,
            can_be_saved: true,
            is_content_secret: secret,
            sender_id: { user_id: 112 },
            content: {
              "@type": "messageDocument",
              document: {
                file_name: name,
                document: {
                  id: 6000 + id,
                  size: 4096,
                  local: {
                    can_be_downloaded: true,
                    is_downloading_completed: false,
                  },
                },
              },
            },
          },
        });
    });
    await pick("Медиа в этом чате");
    await page.locator(".media-filter input").fill("pdf");
    await page.getByText("proof.pdf", { exact: true }).waitFor();
    assert.equal(
      await page.getByText("hidden.pdf", { exact: true }).count(),
      0,
    );
    await page.getByRole("button", { name: "Скачать", exact: true }).click();
    await page.evaluate(() =>
      window.push({
        "@type": "updateFile",
        file: {
          id: 1005123,
          size: 4096,
          local: {
            is_downloading_active: true,
            downloaded_size: 2048,
            can_be_downloaded: true,
          },
        },
      }),
    );
    await page.getByRole("progressbar").waitFor();
    await page.getByRole("button", { name: "Отмена", exact: true }).click();
    await page.waitForFunction(() =>
      window.logs.some(([q]) => q === "cancelDownloadFile"),
    );
    await page.evaluate(() =>
      window.push({
        "@type": "storageStatisticsFast",
        "@extra": "cacheStats",
        files_size: 4096,
        file_count: 4,
      }),
    );
    await page.getByText(/Кеш файлов аккаунта: 4 KiB/).waitFor();
    await page.keyboard.press("Escape");
    const rows = page.locator(".sidebar .row");
    await rows.nth(1).click({ modifiers: ["Control"] });
    await rows.nth(2).click();
    await page.getByText("Выбрано: 2", { exact: true }).waitFor();
    await page.getByTitle("Во вкладки", { exact: true }).click();
    const tabs = page.locator(".workspace-tabs>div");
    assert.equal(await tabs.count(), 3);
    const dragged = await tabs.nth(0).locator("button").first().innerText();
    await tabs.nth(0).dragTo(tabs.nth(2));
    assert.equal(
      await tabs.nth(2).locator("button").first().innerText(),
      dragged,
    );
    await rows.nth(1).click({ button: "right" });
    await page
      .getByRole("group", { name: "Команды" })
      .getByRole("button", { name: "Закрепить локально" })
      .click();
    await page.evaluate(() => {
      window.push({
        "@type": "chat",
        id: 159,
        title: "Дизайн-студия",
        type: { "@type": "chatTypeSupergroup", supergroup_id: 159 },
        has_protected_content: false,
        message_auto_delete_time: 0,
      });
      const core = window.__TAURI_INTERNALS__,
        orig = core.invoke;
      window.secondaryReads = [];
      core.invoke = async (k, a) => {
        if (k === "request" && a.q["@extra"]?.action === "split") {
          window.secondaryPage = a.q;
          return;
        }
        if (
          k === "request" &&
          a.q["@type"] === "viewMessages" &&
          a.q.chat_id === 159
        )
          window.secondaryReads.push(...a.q.message_ids);
        return orig(k, a);
      };
    });
    await page.bringToFront();
    await pick("Два чата рядом");
    await page
      .locator(".split-choices")
      .getByRole("button", { name: "Дизайн-студия" })
      .click();
    await page.waitForFunction(() => !!window.secondaryPage);
    await page.evaluate(() => {
      const extra = window.secondaryPage["@extra"];
      window.push({
        "@type": "messages",
        "@extra": { ...extra, actionToken: "stale" },
        messages: [
          {
            id: 101,
            chat_id: 159,
            content: {
              "@type": "messageText",
              text: { text: "STALE SECONDARY" },
            },
          },
        ],
      });
      window.push({
        "@type": "messages",
        "@extra": extra,
        messages: Array.from({ length: 40 }, (_, i) => ({
          id: 90000 + i,
          chat_id: 159,
          date: 1798167000 + i,
          sender_id: { user_id: 112 },
          content: {
            "@type": "messageText",
            text: { text: "Secondary " + (i + 1) },
          },
        })),
      });
    });
    await page.locator(".split-pane").getByText("Только чтение").waitFor();
    await page.waitForFunction(() => window.secondaryReads.length > 0);
    assert.ok((await page.locator(".split-pane article").count()) < 40);
    assert.equal(
      await page.getByText("STALE SECONDARY", { exact: true }).count(),
      0,
    );
    assert.ok(
      await page.evaluate(() => new Set(window.secondaryReads).size < 40),
    );
    assert.equal(
      await page.locator(".chat>header .header-title b").textContent(),
      "Алексей Орлов",
    );
    await page.keyboard.press("Control+k");
    const originalReads = await page.evaluate(
      () => window.secondaryReads.length,
    );
    await page.evaluate(() =>
      window.push({
        "@type": "updateNewMessage",
        message: {
          id: 91000,
          chat_id: 159,
          date: 1798167999,
          sender_id: { user_id: 112 },
          content: { "@type": "messageText", text: { text: "Under modal" } },
        },
      }),
    );
    await page.waitForTimeout(120);
    assert.equal(
      await page.evaluate(() => window.secondaryReads.length),
      originalReads,
    );
    await page.keyboard.press("Escape");
    await page.locator(".split-pane").getByTitle("Отмена").click();
    await pick("настройки");
    await page.getByPlaceholder("Поиск по настройкам").fill("язык");
    await page.getByLabel("Язык", { exact: true }).selectOption("uk");
    await page.keyboard.press("Escape");
    await page.getByPlaceholder("Пошук чатів і повідомлень").waitFor();
    await page.keyboard.press("Control+k");
    await page
      .getByRole("combobox", { name: "Чат, контакт або команда…" })
      .waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), "uk");
    console.log(
      "workspace: command keyboard, Focus allowlist, encrypted-store boundary, tabs, tag lookup, template-to-draft and Ukrainian shell passed",
    );
  } finally {
    await page.close();
  }
};
