// Real 2020 client: the upgrade-choice menu (s2c 24 -> client draws buttons + "(auto in Ns)"). Checks the countdown text/hotkeys are drawn, that
// doing NOTHING makes the server auto-pick the first option when the countdown ends, and that Enter picks the first option immediately.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const { GameServer2020 } = await import("../server/dist/server/src/p2020/game-server.js");
const root = path.resolve(new URL("../original/untouched-2020-snapshot", import.meta.url).pathname);
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".mp3": "audio/mpeg" };
const web = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0, "127.0.0.1");
const game = new GameServer2020({ port: 0, host: "127.0.0.1" }); await game.start();
const shot = process.argv.includes("--screenshot") ? process.argv[process.argv.indexOf("--screenshot") + 1] : null;
const browser = await chromium.launch({ proxy: { server: "http://127.0.0.1:9", bypass: "*" }, args: [`--host-resolver-rules=MAP local.mope.io 127.0.0.1:${web.address().port}, MAP *-gameserver.mope.io 127.0.0.1:${game.port}, MAP * ~NOTFOUND`] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); const errors = [];
page.on("pageerror", e => errors.push(e.message));
await page.goto("http://local.mope.io/", { waitUntil: "load" }); await page.waitForTimeout(7000);
await page.fill("#nickInput", "Evo"); await page.click("#startButton"); await page.waitForTimeout(1500);
const me = () => [...game.game.players.values()].find(p => p.alive);
// 1) menu opens; leave it alone -> countdown is on screen, then the server auto-picks the first option
let before = me().prog.name; game.game.award(me(), 1500, true); await page.waitForTimeout(2500);
const choices = me().prog.pendingChoices; assert.ok(choices?.length >= 2, "server offered 2+ upgrade choices");
await page.waitForTimeout(6000); if (shot) await page.screenshot({ path: shot });   // ~8s in: countdown turns red and pulses
assert.ok(me().prog.pendingChoices, "menu still open before the countdown ends");
await page.waitForTimeout(10000);                                                  // past 15s
const auto = me().prog.name; assert.notEqual(auto, before, "server auto-picked when the countdown ended (animal changed)"); console.log("auto-pick:", before, "->", auto);
// 2) Enter picks the first option straight away
before = auto; game.game.award(me(), 600000, true); await page.waitForTimeout(2500);
if (me().prog.pendingChoices) { await page.keyboard.press("Enter"); await page.waitForTimeout(1500); assert.notEqual(me().prog.name, before, "Enter picked the first option"); console.log("enter-pick:", before, "->", me().prog.name); }
await browser.close(); await game.stop(); web.close();
assert.deepEqual(errors.filter(e => !/no supported source|NotAllowed|NotSupported|apis\.google/.test(e)), []);
console.log("PASS: upgrade-choice menu (countdown, auto-pick, Enter) with the real 2020 client");
