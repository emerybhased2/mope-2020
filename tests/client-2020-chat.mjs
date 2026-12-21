// Real 2020 client: press Enter, type a chat line, press Enter -> c2s 19; the server answers with s2c 19 (u32 id + str) which the client shows above the animal. Also taps the extra ability keys (S/E/D/W/space) with no desync.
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
const sent = []; for (const c of game.conns.values()) { const o = c.ws.send.bind(c.ws); c.ws.send = (d, ...r) => { if (d[0] === 19) sent.push(Buffer.from(d)); return o(d, ...r); }; }
await page.click("#gCanvas").catch(() => {}); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
await page.keyboard.type("hello <b>2020"); await page.keyboard.press("Enter"); await page.waitForTimeout(1200);
for (const k of ["s", "e", "d", "w", "Space"]) { await page.keyboard.down(k); await page.waitForTimeout(80); await page.keyboard.up(k); }
await page.waitForTimeout(800);
if (shot) await page.screenshot({ path: shot });
const keys = [...game.conns.values()][0].keys;
await browser.close(); await game.stop(); web.close();
assert.equal(sent.length, 1, "server relayed exactly one chat line"); const n = (sent[0][5] << 8) | sent[0][6];
assert.equal(sent[0].subarray(7, 7 + n - 1).toString(), "hello b2020", "sanitised text");
assert.ok(28 in keys && 29 in keys && 30 in keys, "ability key ops 28/29/30 reached the server: " + JSON.stringify(keys));
assert.deepEqual(errors.filter(e => !/no supported source|NotAllowed|NotSupported|apis\.google/.test(e)), []);
console.log("PASS: 2020 chat + ability key packets with the real client");
