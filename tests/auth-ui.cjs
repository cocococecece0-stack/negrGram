const assert = require("node:assert/strict");

// Exercise the real form against a synthetic IPC transport, without Telegram.
module.exports = async (context) => {
  const page = await context.newPage();
  try {
    await page.goto(
      new URL("?authProbe", process.env.UI_URL || "http://127.0.0.1:4296/")
        .href,
    );
    const form = page.locator("form.auth");
    const submit = form.getByRole("button");
    const state = (step) =>
      page.evaluate(
        (s) =>
          window.push({
            "@type": "updateAuthorizationState",
            authorization_state: { "@type": "authorizationState" + s },
          }),
        step,
      );
    const fail = (step, token) =>
      page.evaluate(
        ([authStep, auth]) =>
          window.push({
            "@type": "error",
            message: "Тестовый отказ",
            code: 400,
            "@extra": { authStep, auth },
          }),
        [step, token],
      );
    const calls = () => page.evaluate(() => window.authCalls);
    const inputs = [
      ["WaitTdlibParameters", "params"],
      ["WaitPhoneNumber", "setAuthenticationPhoneNumber", "+12025550123"],
      ["WaitCode", "checkAuthenticationCode", "10000"],
      ["WaitPassword", "checkAuthenticationPassword", "placeholder"],
    ];
    let stale;
    for (const [step, command, value] of inputs) {
      if (value) {
        await state(step);
        await form.locator("[name=value]").fill(value);
      } else {
        await form.locator("[name=id]").fill("1");
        await form.locator("[name=hash]").fill("0".repeat(32));
      }
      const before = (await calls()).length;
      // Dispatch two submissions in the same task, before React can rerender.
      await form.evaluate((el) => {
        el.requestSubmit();
        el.requestSubmit();
      });
      await page.waitForFunction(
        () => document.querySelector("form.auth button")?.disabled,
      );
      const requests = await calls();
      assert.equal(requests.length, before + 1);
      const first = requests.at(-1);
      assert.equal(first.command, command);
      assert.ok(first.auth);
      await state(step); // duplicate state is not a completed request
      if (stale) await fail(step, stale);
      assert.equal(await submit.isDisabled(), true);
      await fail(step, first.auth);
      await page.getByText("Тестовый отказ").waitFor();
      await submit.click(); // same input can be corrected/retried
      const retry = (await calls()).at(-1);
      assert.notEqual(retry.auth, first.auth);
      await fail(step, first.auth);
      assert.equal(await submit.isDisabled(), true);
      assert.equal((await calls()).length, before + 2);
      stale = retry.auth;
    }
    await state("Ready");
    await form.waitFor({ state: "detached" });
    console.log(
      "auth double-submit, correlated retry, and stale result checks passed",
    );
  } finally {
    await page.close();
  }
};
