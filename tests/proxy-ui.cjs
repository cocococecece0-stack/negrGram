const assert = require("node:assert/strict");
const path = require("node:path");

// Install only at the browser test IPC boundary; the production React form,
// event listener, validation, account guard, lists and settings are unmodified.
// Native lifecycle/persistence coverage is separate in proxy-tdjson.py.
async function installTransport(page) {
  await page.evaluate(() => {
    const api = window.__TAURI_INTERNALS__,
      invoke = api.invoke;
    const rows = [];
    const qa = (window.proxyQA = {
      ops: [],
      wrongSessionSent: false,
      failPing: false,
      early: location.search === "?proxyBootstrap",
      staged: null,
      activate() {
        if (!this.staged) throw Error("no staged route");
        window.push({ "@type": "proxyStage", state: "applying" });
        rows.push(this.staged);
        this.staged = null;
        this.early = false;
        window.push({ "@type": "proxyStage", state: "enabled" });
      },
    });
    api.invoke = async (method, args) => {
      const q = args?.q;
      if (method !== "request" || q?.["@type"] !== "proxy")
        return invoke(method, args);
      const s = window.testSession;
      if (
        s.slot !== args.session.slot ||
        s.generation !== args.session.generation
      )
        throw new Error("stale proxy IPC");
      const { op, token } = q;
      // Record only non-secret metadata. Verify shape using synthetic sentinels
      // without keeping a second copy or dumping credentials on failure.
      qa.ops.push(op);
      if (
        op === "add" &&
        q.kind === "socks5" &&
        !(
          q.server === "127.0.0.1" &&
          q.port === 1080 &&
          q.username === "qa-user" &&
          q.password === "qa-password-only"
        )
      )
        throw Error("incorrect SOCKS5 IPC");
      if (
        op === "add" &&
        q.kind === "mtproto" &&
        !(
          q.server === "127.0.0.2" &&
          q.port === 443 &&
          q.secret === "0123456789abcdef".repeat(2)
        )
      )
        throw Error("incorrect MTProto IPC");
      const result = { "@type": "proxyResult", ok: true, op, token };
      if (op === "list") {
        window.pushScoped(
          { slot: s.slot, generation: "retired-test-session" },
          {
            ...result,
            proxies: [
              {
                id: 999,
                kind: "socks5",
                server: "other-slot.invalid",
                port: 1,
                enabled: true,
              },
            ],
          },
        );
        qa.wrongSessionSent = true;
        result.proxies = rows.map((r) => ({ ...r }));
      } else if (op === "add") {
        for (const row of rows) row.enabled = false;
        const row = {
          id: rows.length + 1,
          kind: q.kind,
          server: q.server,
          port: q.port,
          enabled: true,
        };
        if (qa.early) {
          qa.staged = row;
          result.queued = true;
          window.push({ "@type": "proxyStage", state: "queued" });
        } else rows.push(row);
      } else if (op === "cancel") {
        qa.staged = null;
        window.push({ "@type": "proxyStage", state: "idle" });
      } else if (op === "disable" || op === "enable") {
        window.push({
          "@type": "proxyStage",
          state: op === "disable" ? "idle" : "enabled",
        });
        for (const row of rows)
          row.enabled = op === "enable" && row.id === q.id;
      } else if (op === "ping") {
        if (qa.failPing) {
          result.ok = false;
          result.error = "ping_failed";
        } else result.latencyMs = 42;
      } else if (op === "remove") {
        const index = rows.findIndex((r) => r.id === q.id);
        if (index < 0) throw Error("nonexistent row");
        rows.splice(index, 1);
      } else throw Error("unexpected proxy op");
      setTimeout(() => window.push(result), 15);
    };
  });
}

module.exports = async function proxyUi(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(5500);
  const external = [],
    failures = [];
  page.on("pageerror", (e) => failures.push(e.name));
  const base = process.env.UI_URL || "http://127.0.0.1:4296/";
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      ["https:", "http:"].includes(url.protocol) &&
      url.origin !== new URL(base).origin
    )
      external.push(url.origin);
  });
  const pick = (id) => page.getByTestId("proxy-" + id);
  const operations = () => page.evaluate(() => window.proxyQA.ops);
  try {
    await page.goto(new URL("?proxyBootstrap", base).href);
    await pick("settings").waitFor();
    await installTransport(page);
    // First render, no TDLib authorization event and no list response.
    await pick("settings").click();
    await pick("editor").waitFor();
    assert.deepEqual(await operations(), []);
    await page.screenshot({
      path: path.join(
        process.env.SCREENSHOT_DIR || "docs/screenshots",
        "16-proxy-first-screen.png",
      ),
    });
    await pick("link").fill(
      "tg://socks?server=127.0.0.1&port=1080&user=qa-user&pass=qa-password-only",
    );
    await pick("import").click();
    const state = (step) =>
      page.evaluate(
        (s) =>
          window.push({
            "@type": "updateAuthorizationState",
            authorization_state: { "@type": "authorizationState" + s },
          }),
        step,
      );
    // A late WaitTdlibParameters must not tear down the open form/draft.
    await state("WaitTdlibParameters");
    assert.equal(await pick("port").inputValue(), "1080");
    await pick("save").click();
    await pick("cancel-stage").waitFor();
    assert.deepEqual(await operations(), ["add"]);
    assert.equal(
      await pick("row-1").count(),
      0,
      "queued route displayed as enabled",
    );
    await pick("cancel-stage").click();
    await pick("editor").waitFor();
    assert.deepEqual(await operations(), ["add", "cancel"]);
    await pick("server").fill("127.0.0.1");
    await pick("port").fill("70000");
    if (await pick("save").isEnabled()) await pick("save").click();
    assert.ok(
      (await operations()).filter((x) => x === "add").length === 1,
      "invalid port reached IPC",
    );
    await pick("port").fill("1080");
    await pick("username").fill("qa-user");
    await pick("password").fill("qa-password-only");
    assert.equal(await pick("password").getAttribute("type"), "password");
    await pick("save").click();
    await pick("cancel-stage").waitFor();
    await pick("dialog")
      .getByRole("button", { name: "Вернуться ко входу" })
      .click();
    assert.equal(await page.locator("form.auth [name=id]").isEnabled(), true);
    assert.equal(
      await page.locator("form.auth button[type=submit]").isEnabled(),
      true,
    );
    await state("WaitPhoneNumber");
    assert.equal(
      await page.locator("form.auth button[type=submit]").isDisabled(),
      true,
    );
    await page.evaluate(() => window.proxyQA.activate());
    await page
      .locator(".auth-route")
      .getByText(/Прокси включён/)
      .waitFor();
    assert.equal(
      await page.locator("form.auth button[type=submit]").isEnabled(),
      true,
    );
    await pick("settings").click();
    const first = pick("row-1"),
      second = pick("row-2");
    await first.getByText(/127\.0\.0\.1/).waitFor();
    await first.getByTestId("proxy-toggle").click();
    await page.waitForFunction(() => window.proxyQA.ops.includes("disable"));
    await first.getByTestId("proxy-toggle").click();
    await page.waitForFunction(() => window.proxyQA.ops.includes("enable"));
    await first.getByTestId("proxy-test").click();
    await pick("dialog")
      .getByText(/42\s*(мс|ms)/i)
      .waitFor();
    await page.evaluate(() => {
      window.proxyQA.failPing = true;
    });
    await first.getByTestId("proxy-test").click();
    await pick("dialog").getByRole("alert").waitFor();
    await pick("add").click();
    const link =
      "https://t.me/proxy?server=127.0.0.2&port=443&secret=" +
      "0123456789abcdef".repeat(2);
    await pick("link").fill(link);
    await pick("import").click();
    assert.equal(await pick("type").inputValue(), "mtproto");
    assert.equal(await pick("secret").getAttribute("type"), "password");
    assert.equal(
      (await operations()).filter((op) => op === "add").length,
      2,
      "import applied without consent",
    );
    await pick("save").click();
    await second.getByText(/127\.0\.0\.2/).waitFor();
    const leak = await page.evaluate(() => {
      const saved = JSON.stringify([
        localStorage,
        sessionStorage,
        document.body.innerText,
      ]);
      return [
        "0123456789abcdef".repeat(2),
        "qa-password-only",
        "qa-user",
        "other-slot.invalid",
      ].some((s) => saved.includes(s));
    });
    assert.equal(leak, false, "secrets or stale generation rendered/persisted");
    assert.equal(
      await page.evaluate(() => window.proxyQA.wrongSessionSent),
      true,
    );
    await page.screenshot({
      path: path.join(
        process.env.SCREENSHOT_DIR || "docs/screenshots",
        "15-proxy-login-demo.png",
      ),
    });
    await first.getByTestId("proxy-remove").click();
    assert.equal((await operations()).includes("remove"), false);
    await pick("confirm-remove").click();
    await first.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => window.authCalls.length),
      0,
      "proxy touched account auth",
    );

    await pick("dialog").getByRole("button", { name: "Закрыть" }).click();
    // A native route failure must not become permission for a direct number request.
    const beforeFailure = await operations();
    await page.evaluate(() =>
      window.push({ "@type": "proxyStage", state: "failed" }),
    );
    assert.equal(
      await page.locator("form.auth button[type=submit]").isDisabled(),
      true,
    );
    await pick("settings").click();
    await pick("dialog").getByRole("alert").waitFor();
    assert.equal(
      (await operations()).filter((x) => x === "disable").length,
      beforeFailure.filter((x) => x === "disable").length,
    );
    await pick("dialog")
      .getByRole("button", { name: "Подключаться напрямую" })
      .click();
    await pick("dialog").getByRole("alert").waitFor({ state: "detached" });
    await pick("dialog").getByRole("button", { name: "Закрыть" }).click();
    assert.equal(
      await page.locator("form.auth button[type=submit]").isEnabled(),
      true,
    );
    await page.locator("form.auth [name=value]").fill("+12025550123");
    await page.locator("form.auth button[type=submit]").click();
    await page.waitForFunction(() => window.authCalls.length === 1);
    assert.equal(
      await page.evaluate(() => window.authCalls[0].command),
      "setAuthenticationPhoneNumber",
    );

    // A fresh, authorized fixture account opens the same production component
    // through Settings. An independent native test exercises a real profile switch.
    await page.goto(base);
    await page.locator(".row").first().waitFor();
    await installTransport(page);
    await page.getByText("Настройки", { exact: true }).click();
    await page.locator(".ws-settings input").first().fill("прокси");
    await pick("settings").click();
    await pick("editor").waitFor();
    assert.equal(
      await page.getByText(/127\.0\.0\.[12]/).count(),
      0,
      "other profile proxy rendered",
    );
    assert.deepEqual(external, [], "proxy form made external web request");
    assert.deepEqual(failures, [], "page threw during proxy flow");
    console.log(
      "Proxy UI (synthetic IPC): pre-login + settings, SOCKS5 + MTProto import, validation, toggle/ping/error/remove, stale generation and no stored secrets passed.",
    );
  } finally {
    await page.close();
  }
};
