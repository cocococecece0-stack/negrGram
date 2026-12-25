// Independent, offline integration test of the web app + HTTP adapter + bundled TDLib.
// No synthetic IPC, test account, app credentials, phone number, or login submission.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const readline = require("node:readline");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function withDeadline(task, ms, reason) {
  let timer;
  try {
    return await Promise.race([
      task,
      new Promise((_, fail) => {
        timer = setTimeout(() => fail(new Error(reason)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function check(condition, label) {
  // Never put token, raw network objects, or bootstrap URLs into test failure logs.
  assert.ok(condition, label);
}
function fetchLocal(origin, route, method, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      new URL(route, origin),
      { method, headers, timeout: 4000 },
      (res) => {
        let buf = "";
        res.setEncoding("utf8");
        res.on("data", (s) => {
          buf += s;
        });
        res.on("end", () =>
          resolve({ code: res.statusCode, headers: res.headers, body: buf }),
        );
      },
    );
    req.on("error", () => reject(new Error("Loopback request failed")));
    req.on("timeout", () => req.destroy());
    req.end(body);
  });
}
async function run() {
  const root = path.join(__dirname, "..");
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ng-native-qa-"));
  const env = {
    ...process.env,
    TMPDIR: tmp,
    HOME: tmp,
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONUNBUFFERED: "1",
  };
  delete env.NEGRGRAM_WEB_API_ID;
  delete env.NEGRGRAM_WEB_API_HASH;
  const server = spawn(
    process.env.PYTHON || "python3",
    ["-m", "webtest.server", "--port", "0"],
    {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const lines = readline.createInterface({ input: server.stdout });
  let browser,
    errorOutput = "",
    extraOutput = "",
    token;
  const stopped = once(server, "exit");
  server.stderr.on("data", (x) => {
    errorOutput += x;
  });
  try {
    const first = await withDeadline(
      Promise.race([
        once(lines, "line").then(([line]) => line),
        stopped.then(() => {
          throw new Error("Bridge failed to start");
        }),
      ]),
      12000,
      "Bridge did not print a bootstrap URL",
    );
    lines.on("line", (line) => {
      extraOutput += line;
    });
    const launch = new URL(first);
    check(
      launch.hostname === "127.0.0.1" && launch.protocol === "http:",
      "loopback-only bootstrap",
    );
    token = new URLSearchParams(launch.hash.slice(1)).get("token");
    check(
      typeof token === "string" && token.length >= 32,
      "strong launcher token present",
    );
    const privateEntries = await fs.readdir(tmp, { withFileTypes: true });
    check(
      privateEntries.length === 1 && privateEntries[0].isDirectory(),
      "one fresh TDLib profile",
    );
    const profile = await fs.stat(path.join(tmp, privateEntries[0].name));
    check((profile.mode & 0o777) === 0o700, "operator-only native profile");
    const origin = launch.origin;
    const bearer = { Authorization: "Bearer " + token };
    const same = {
      ...bearer,
      Origin: origin,
      "Content-Type": "application/json",
    };
    const req = (route, method = "GET", headers = {}, body) =>
      fetchLocal(origin, route, method, headers, body);
    const good = (res) => res.code >= 200 && res.code < 300;
    const denied = (res) => res.code >= 400 && res.code < 500;
    const call = (command, args, headers = same) =>
      req("/api/invoke", "POST", headers, JSON.stringify({ command, args }));
    const home = await req("/");
    check(good(home), "web build is served");
    check(
      home.headers["referrer-policy"] === "no-referrer",
      "no-referrer on HTML",
    );
    check(
      home.headers["content-security-policy"]?.includes(
        "frame-ancestors 'none'",
      ),
      "page cannot be framed",
    );
    check(!home.body.includes(token), "no token in served HTML");
    check(denied(await req("/api/status")), "API requires bearer");
    check(
      denied(
        await req("/api/status", "GET", {
          Authorization: "Bearer fixture-not-a-session",
        }),
      ),
      "wrong bearer rejected",
    );
    check(
      denied(
        await req("/api/status", "GET", { ...bearer, Host: "invalid.test" }),
      ),
      "unexpected Host rejected",
    );
    const cross = await req("/api/status", "GET", {
      ...bearer,
      Origin: "https://invalid.test",
    });
    check(
      denied(cross) && !cross.headers["access-control-allow-origin"],
      "foreign origin rejected without CORS",
    );
    check(
      denied(
        await call(
          "security",
          { op: "state" },
          { ...bearer, "Content-Type": "application/json" },
        ),
      ),
      "missing POST origin rejected",
    );
    check(
      denied(
        await call(
          "security",
          { op: "state" },
          { ...same, "Content-Type": "text/plain" },
        ),
      ),
      "non-JSON POST rejected",
    );
    check(denied(await req("/README.md")), "working tree is not served");
    const status = async () => {
      const res = await req("/api/status", "GET", bearer);
      check(good(res), "authenticated status");
      check(
        /no-store/i.test(res.headers["cache-control"] || ""),
        "no API caching",
      );
      return JSON.parse(res.body);
    };
    let pre;
    for (let i = 0; i < 100; i++) {
      pre = await status();
      if (pre.authState === "WaitTdlibParameters") break;
      await delay(50);
    }
    check(
      pre.authState === "WaitTdlibParameters" &&
        pre.ready === false &&
        pre.readsEnabled === false,
      "bundled TDLib reports real no-credentials state",
    );
    console.log(
      "PASS: loopback API access controls, static boundary, and native TDLib pre-auth state",
    );
    const out = await call("security", { op: "state" });
    check(good(out), "session command");
    const state = JSON.parse(out.body);
    const sessionState = state.result || state.value || state;
    check(
      sessionState.slot === 1 && typeof sessionState.generation === "string",
      "isolated session handle",
    );
    const session = {
      slot: sessionState.slot,
      generation: sessionState.generation,
    };
    for (const [cmd, args] of [
      ["web_enable_read", { session }],
      ["web_read_self_summary", { session }],
      ["request", { session, q: { "@type": "getChats" } }],
      ["request", { session, q: { "@type": "sendMessage" } }],
    ]) {
      check(
        denied(await call(cmd, args)),
        "unexpected success for forbidden account access",
      );
    }
    browser = await chromium.launch(
      process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {},
    );
    const context = await browser.newContext({
      viewport: { width: 1100, height: 740 },
      locale: "ru-RU",
      serviceWorkers: "block",
    });
    const bootstrap = [];
    let observedNativeStatus = false;
    let unsafe = false,
      pageError = false,
      forbiddenCalls = 0;
    await context.route("**/*", async (route) => {
      const request = route.request(),
        u = new URL(request.url());
      if (
        u.origin !== origin ||
        u.search.includes(token) ||
        u.pathname.includes(token) ||
        (request.headers().referer || "").includes(token)
      ) {
        unsafe = true;
        return route.abort();
      }
      if (
        u.pathname === "/api/invoke" &&
        !["security", "start"].includes(request.postDataJSON()?.command)
      ) {
        forbiddenCalls++;
        return route.abort(); // never let an unexpected account operation reach TDLib
      }
      if (u.pathname === "/api/invoke")
        bootstrap.push(request.postDataJSON().command);
      return route.continue();
    });
    const tab = await context.newPage();
    tab.on("pageerror", () => {
      pageError = true;
    });
    tab.on("console", (m) => {
      if (m.text().includes(token)) unsafe = true;
    });
    const statusResponse = tab.waitForResponse(
      (r) => r.url() === origin + "/api/status" && r.ok(),
      { timeout: 10000 },
    );
    try {
      await Promise.all([
        tab.goto(launch.href),
        statusResponse.then(async (response) => {
          const state = await response.json();
          observedNativeStatus =
            state.authState === "WaitTdlibParameters" &&
            state.ready === false &&
            state.readsEnabled === false;
        }),
      ]);
    } catch {
      throw new Error("Unable to load private entry point");
    }
    await tab.locator("#api-id").waitFor({ timeout: 10000 });
    await tab.getByTestId("webtest-banner").waitFor();
    check(
      bootstrap.join(",") === "security,start" && observedNativeStatus,
      "render follows real same-origin TDLib response, not a static form",
    );
    check(
      (await tab.locator("#api-id").inputValue()) === "" &&
        (await tab.locator("input[name=hash]").inputValue()) === "",
      "credentials blank",
    );
    check(
      new URL(tab.url()).hash === "",
      "bootstrap fragment removed from current entry",
    );
    check(!(await tab.content()).includes(token), "no bearer in DOM");
    check(
      await tab.evaluate(
        () => localStorage.length === 0 && sessionStorage.length === 0,
      ),
      "no persistent auth storage",
    );
    check((await context.cookies()).length === 0, "no auth cookies");
    if (process.env.WEBTEST_SCREENSHOT) {
      await fs.mkdir(path.dirname(process.env.WEBTEST_SCREENSHOT), {
        recursive: true,
      });
      await tab.screenshot({ path: process.env.WEBTEST_SCREENSHOT });
    }
    await tab.setViewportSize({ width: 390, height: 844 });
    check(
      await tab.locator("button[type=submit]").isVisible(),
      "phone-size auth action visible",
    );
    check(
      await tab.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "no horizontal overflow at phone width",
    );
    if (process.env.WEBTEST_MOBILE_SCREENSHOT) {
      await fs.mkdir(path.dirname(process.env.WEBTEST_MOBILE_SCREENSHOT), {
        recursive: true,
      });
      await tab.screenshot({ path: process.env.WEBTEST_MOBILE_SCREENSHOT });
    }
    await tab.reload();
    await tab.getByTestId("webtest-unavailable").waitFor({ timeout: 5000 });
    check(
      !unsafe && !forbiddenCalls && !pageError,
      "no outbound asset, sensitive URL/log, account access or UI error",
    );
    check(
      (await status()).authState === "WaitTdlibParameters",
      "no auth submission made",
    );
    console.log(
      "PASS: real Chromium renders private login, clears bearer, never reads chats, and fails closed on reload",
    );
  } finally {
    if (browser) await browser.close();
    lines.close();
    if (server.exitCode === null && !server.signalCode) server.kill("SIGTERM");
    try {
      await withDeadline(stopped, 6000, "Bridge did not exit gracefully");
    } finally {
      if (server.exitCode === null && !server.signalCode)
        server.kill("SIGKILL");
      const left = await fs.readdir(tmp);
      await fs.rm(tmp, { recursive: true, force: true });
      check(!left.length, "temporary profile removed on shutdown");
      if (token)
        check(
          !errorOutput.includes(token) && !extraOutput.includes(token),
          "bearer repeated in logs",
        );
    }
  }
  console.log(
    "PASS: clean shutdown removed temporary profile; no launcher token repeated in logs",
  );
}
run().catch((err) => {
  console.error(String(err.message).replace(/#token=\S+/g, "#[redacted]"));
  process.exitCode = 1;
});
