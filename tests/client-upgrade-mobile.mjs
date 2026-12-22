// REAL patched client (client/public) on an emulated phone against the REAL 2018-protocol game server: the mobile upgrade buttons (client/src/upgrade-ui.js)
// appear when the server opens the upgrade menu, are big enough to tap, carry the animal names, and a TAP picks the upgrade. Desktop gets no overlay.
// usage: python3 -I client/build.py ; (cd server && npx tsc -p .) ; node tests/client-upgrade-mobile.mjs [--screenshot out.png]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const { GameServer } = await import("../server/dist/server/src/net.js");
const root = path.resolve(new URL("../client/public", import.meta.url).pathname);
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".ico": "image/x-icon" };
const web = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0);
const srv = new GameServer({ port: 7020, host: "127.0.0.1", seed: 5 }); await srv.start();
const shot = process.argv.includes("--screenshot") ? process.argv[process.argv.indexOf("--screenshot") + 1] : null;
const browser = await chromium.launch(); const errors = [];
const me = () => [...srv.game.players.values()].find(p => p.alive);
async function play(ctxOpts) {
  const ctx = await browser.newContext(ctxOpts); const page = await ctx.newPage();
  page.on("pageerror", e => !/no supported source|NotSupportedError|NotAllowedError/.test(e.message) && errors.push(e.message));
  await page.route(u => !["127.0.0.1", "localhost"].includes(new URL(u).hostname), r => r.abort());
  await page.goto(`http://127.0.0.1:${web.address().port}/`);
  await page.waitForFunction(() => getComputedStyle(document.getElementById("onPlayReadyWrap")).display !== "none", null, { timeout: 8000 });
  await page.fill("#nickInput", "Phone"); await page.click("#startButton");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("startMenuWrapper")).display === "none", null, { timeout: 5000 });
  await page.waitForTimeout(800); return { ctx, page };
}
try {
  // desktop: no overlay
  { const { ctx, page } = await play({ viewport: { width: 1280, height: 720 } }); srv.game.award(me(), 1500, true); await page.waitForTimeout(1800);
    assert.ok(me().prog.pendingChoices?.length, "server opened the menu"); assert.equal(await page.locator("#mopeUpgradeUI").count(), 0, "no overlay on desktop"); await ctx.close();
    for (const p of [...srv.game.players.values()]) srv.game.killEntity(p.id, 0); await new Promise(r => setTimeout(r, 500)); }
  // phone
  const { ctx, page } = await play({ viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const before = me().prog.name; srv.game.award(me(), 1500, true);
  await page.waitForSelector("#mopeUpgradeUI .mopeUpgradeBtn", { timeout: 6000 });
  const btns = page.locator("#mopeUpgradeUI .mopeUpgradeBtn"), n = await btns.count(); assert.ok(n >= 2, "2+ buttons");
  const labels = await btns.allInnerTexts(); console.log("buttons:", labels.join(", "));
  assert.deepEqual(labels.filter(t => /^Animal \d+$/.test(t)), [], "every button has a real animal name");
  for (let i = 0; i < n; i++) { const bb = await btns.nth(i).boundingBox(); assert.ok(bb.width >= 90 && bb.height >= 60, `button ${i} is big enough to tap (${bb.width}x${bb.height})`); }
  if (shot) await page.screenshot({ path: shot });
  const want = labels[1], bb = await btns.nth(1).boundingBox(); await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await page.waitForFunction(() => !document.getElementById("mopeUpgradeUI"), null, { timeout: 3000 });
  await page.waitForTimeout(800); const after = me().prog.name; console.log("tapped", want, ":", before, "->", after);
  assert.equal(after.toLowerCase(), want.toLowerCase(), "tapping the 2nd button picked that animal"); await ctx.close();
  assert.deepEqual(errors, []); console.log("PASS: mobile upgrade buttons (name, size, tap-to-pick; none on desktop)");
} finally { await browser.close(); await srv.stop(); web.close(); }
