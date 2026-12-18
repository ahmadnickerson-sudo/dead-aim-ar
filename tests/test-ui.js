const assert = require("assert");
const path = require("path");
const { chromium } = require("playwright-core");
const { server } = require("../server");

async function run() {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[UI TEST] Server listening on ${baseUrl}`);

  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--deny-permission-prompts"],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();

    // Block external CDN in headless test so offline/fallback path is instant & deterministic
    await page.route("**://cdn.jsdelivr.net/**", (route) => route.abort());

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#btn-solo", { state: "visible" });

    // Screenshot 1: Mobile landscape lobby
    await page.screenshot({ path: path.join(__dirname, "..", "shots", "01-lobby.png") });
    console.log("[UI TEST] Lobby rendered & screenshot saved");

    // Enter Solo Practice mode
    await page.click("#btn-solo");
    await page.waitForSelector("#hud:not(.hidden)");
    await page.waitForTimeout(450);

    let st = await page.evaluate(() => window.__DEADAIM__.getState());
    assert.strictEqual(st.screen, "playing");
    assert.strictEqual(st.isSolo, true);
    assert.strictEqual(st.weapon, "pistol");
    assert.strictEqual(st.ammo.mag, 12);
    assert.ok(st.practiceTargetCount >= 3, "Should spawn practice targets");

    // Wait briefly so high-res weapon sprites decode cleanly
    await page.waitForTimeout(350);
    // Fire pistol twice
    await page.dispatchEvent("#btn-fire", "pointerdown");
    await page.dispatchEvent("#btn-fire", "pointerup");
    await page.waitForTimeout(220);
    await page.dispatchEvent("#btn-fire", "pointerdown");
    await page.dispatchEvent("#btn-fire", "pointerup");

    await page.screenshot({ path: path.join(__dirname, "..", "shots", "04-pistol.png") });
    st = await page.evaluate(() => window.__DEADAIM__.getState());
    assert.strictEqual(st.ammo.mag, 10, "Pistol ammo should drop from 12 to 10");

    // Switch to M4 Carbine & hold-fire
    await page.click('.weapon-bar .w-btn[data-weapon="rifle"]');
    await page.waitForTimeout(80);
    await page.dispatchEvent("#btn-fire", "pointerdown");
    await page.waitForTimeout(320);
    await page.dispatchEvent("#btn-fire", "pointerup");

    st = await page.evaluate(() => window.__DEADAIM__.getState());
    assert.strictEqual(st.weapon, "rifle");
    assert.ok(st.ammo.mag < 30, `M4 ammo should decrease on hold-fire (got ${st.ammo.mag})`);

    // Screenshot 2: M4 Carbine in action
    await page.screenshot({ path: path.join(__dirname, "..", "shots", "02-gameplay-rifle.png") });

    // Reload M4
    await page.click("#btn-reload");
    await page.waitForTimeout(1800);
    st = await page.evaluate(() => window.__DEADAIM__.getState());
    assert.strictEqual(st.ammo.mag, 30, "M4 mag should be refilled to 30 after reload");

    // Switch to 12-Gauge Shotgun & fire
    await page.click('.weapon-bar .w-btn[data-weapon="shotgun"]');
    await page.waitForTimeout(80);
    await page.dispatchEvent("#btn-fire", "pointerdown");
    await page.dispatchEvent("#btn-fire", "pointerup");
    st = await page.evaluate(() => window.__DEADAIM__.getState());
    assert.strictEqual(st.weapon, "shotgun");
    assert.strictEqual(st.ammo.mag, 5, "Shotgun shells should drop from 6 to 5");

    // Throw Frag Grenade
    await page.click("#btn-grenade");
    await page.waitForTimeout(600);
    st = await page.evaluate(() => window.__DEADAIM__.getState());
    assert.strictEqual(st.grenades, 1, "Grenades should drop from 2 to 1");

    // Screenshot 3: Shotgun + flying frag grenade in AR arena
    await page.screenshot({ path: path.join(__dirname, "..", "shots", "03-shotgun-grenade.png") });

    // Wait for detonation (1.5s fuse)
    await page.waitForTimeout(1150);

    // Verify zero console/page errors
    assert.strictEqual(consoleErrors.length, 0, "Console errors: " + consoleErrors.join("; "));
    assert.strictEqual(pageErrors.length, 0, "Page errors: " + pageErrors.join("; "));
    console.log("ALL PLAYWRIGHT MOBILE UI TESTS PASSED! (0 console errors, 0 page errors)");
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error("UI TEST FAILED:", err);
  process.exit(1);
});
