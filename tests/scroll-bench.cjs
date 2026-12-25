// Run in isolation. This measures frame callbacks in this browser/environment,
// not native macOS / WebKitGTK compositor FPS or remote TDLib latency.
const assert = require("node:assert/strict");
const fs = require("node:fs");
module.exports = async (context) => {
  const p = await context.newPage();
  try {
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.goto(process.env.UI_URL || "http://127.0.0.1:4296/");
    await p.locator(".row").first().waitFor();
    await p.evaluate(() => (window.stress = true));
    await p.locator(".row").nth(1).click();
    await p.waitForFunction(
      () => document.querySelector(".feed")?.scrollHeight > 60_000,
    );
    const data = await p.evaluate(async () => {
      const feed = document.querySelector(".feed");
      const max = feed.scrollHeight - feed.clientHeight;
      const tick = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      for (let i = 0; i < 20; i++) await tick();
      const intervals = [];
      let last = await tick(),
        maxMounted = 0,
        traveled = 0;
      for (let i = 0; i < 180; i++) {
        feed.scrollTop = Math.floor(
          (max * (1 - Math.cos((i * Math.PI) / 90))) / 2,
        );
        const next = await tick();
        intervals.push(next - last);
        last = next;
        traveled = Math.max(traveled, feed.scrollTop);
        maxMounted = Math.max(
          maxMounted,
          document.querySelectorAll(".bubble").length,
        );
      }
      intervals.sort((a, b) => a - b);
      return {
        frames: intervals.length,
        p50Ms: intervals[90],
        p95Ms: intervals[171],
        p99Ms: intervals[178],
        above33ms: intervals.filter((x) => x > 33.4).length,
        maxMounted,
        traveled,
        scrollHeight: feed.scrollHeight,
        dpr: devicePixelRatio,
      };
    });
    assert.deepEqual(errors, []);
    assert.ok(
      data.maxMounted > 0 && data.maxMounted < 80 && data.traveled > 60_000,
      "scroll window bound or distance",
    );
    const result = {
      scope:
        "headless Chromium; synthetic history, 1,250 messages; callback intervals (not native FPS)",
      browser: context.browser().version(),
      ...data,
    };
    fs.mkdirSync("test-output", { recursive: true });
    fs.writeFileSync(
      "test-output/scroll-benchmark.json",
      JSON.stringify(result, null, 2) + "\n",
    );
    console.log(JSON.stringify(result));
  } finally {
    await p.close();
  }
};
