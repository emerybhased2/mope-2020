// Real 2020 client receives a 1v1 invite (op 4 header invite list) from a bot, renders the "1v1 REQUEST" panel, and the accept path starts a match.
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
import WebSocket from "../server/node_modules/ws/wrapper.mjs";
const w16 = n => [n >> 8, n & 255];
const bot = new WebSocket(`ws://127.0.0.1:${game.port}`); await new Promise(r => bot.on("open", r));
bot.send(Buffer.from([1, 0, 0, 0, 1, 5, 66, 186, 55, 0, 0])); bot.send(Buffer.from([2, 0, ...w16(5), ...Buffer.from("Rival"), ...w16(1280), ...w16(720), 0])); await page.waitForTimeout(800);
const ents = [...game.game.players.values()]; const rival = ents.find(p => p.name === "Rival"), me = ents.find(p => p.name === "Evo"); assert.ok(rival && me, "both players alive");
rival.x = me.x + 150; rival.y = me.y; me.invulnUntilTick = rival.invulnUntilTick = 0;
bot.send(Buffer.from([52, 0])); await page.waitForTimeout(1500);
const inv = game.arena.invites[0]; assert.ok(inv && inv.to === me.id, "the real client's player holds an invite"); if (shot) await page.screenshot({ path: shot });
await page.mouse.click(540, 530); await page.waitForTimeout(1500);   // the real Accept button -> c2s 53 [1, reqId]
assert.ok(game.arena.matchOf(me.id), "match running"); if (shot) await page.screenshot({ path: shot.replace(/\.png$/, "-fight.png") });
bot.close(); await browser.close(); await game.stop(); web.close();
assert.deepEqual(errors.filter(e => !/no supported source|NotAllowed|NotSupported|apis\.google/.test(e)), []);
console.log("PASS: real 2020 client shows a 1v1 invite and accepts it with a real click, and the duel starts");
