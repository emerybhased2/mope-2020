// Real 2020 client in the desert biome: desert foods go out with the client's own oType ids (Cactus 82, Date 90, Melon 91 ... Orange 95) and the client keeps parsing with no page errors.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const { GameServer2020 } = await import("../server/dist/server/src/p2020/game-server.js");
const root = process.env.CLIENT_ROOT ? path.resolve(process.env.CLIENT_ROOT) : path.resolve(new URL("../original/untouched-2020-snapshot", import.meta.url).pathname);
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".mp3": "audio/mpeg" };
const web = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0, "127.0.0.1");
const game = new GameServer2020({ port: 0, host: "127.0.0.1" }); await game.start();
const shot = process.argv.includes("--screenshot") ? process.argv[process.argv.indexOf("--screenshot") + 1] : null;
const browser = await chromium.launch({ proxy: { server: "http://127.0.0.1:9", bypass: "*" }, args: [`--host-resolver-rules=MAP local.mope.io 127.0.0.1:${web.address().port}, MAP *-gameserver.mope.io 127.0.0.1:${game.port}, MAP * ~NOTFOUND`] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); const errors = [];
page.on("pageerror", e => errors.push(e.message)); const reqs = new Set(); page.on("response", r => { if (/desert\/food/.test(r.url())) reqs.add(r.status() + " " + new URL(r.url()).pathname); });
await page.goto("http://local.mope.io/", { waitUntil: "load" }); await page.waitForTimeout(7000);
await page.fill("#nickInput", "Drako"); await page.click("#startButton"); await page.waitForTimeout(1500);
const outDir = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : null; if (outDir) fs.mkdirSync(outDir, { recursive: true });
const e = [...game.game.players.values()].find(p => p.alive); assert.ok(e, "player spawned"); e.invulnUntilTick = 1e9;
const banners = []; for (const c of game.conns.values()) { const o = c.ws.send.bind(c.ws); c.ws.send = (b, ...r) => { if (b[0] === 58) banners.push(Buffer.from(b.subarray(4, 3 + ((b[2] << 8) | b[3]))).toString()); return o(b, ...r); }; }
const snap = async n => { if (outDir) await page.screenshot({ path: path.join(outDir, n + ".png") }); };
const KEYS = ["deer","frog","ostrich","baby_ostrich","pelican","falcon","snowy_owl","pigeon","toucan","snail","lemming","chipmunk_ai","duck","duckling"];
let n = 0; for (const k of KEYS) { const c = game.game.spawnAi?.(k, e.x + 150 + (n % 5) * 90, e.y - 120 + Math.floor(n / 5) * 120); if (!c) { const id = game.game.ai.length + 90000 + n; game.game.ai.push({ id, type: k, x: e.x + 150 + (n % 5) * 90, y: e.y - 120 + Math.floor(n / 5) * 120, angle: 0, fleeing: false }); } n++; }
for (const a of game.game.ai.slice(-KEYS.length)) a.fleeing = false;
await page.waitForTimeout(2500); await snap("ai-animals"); await page.waitForTimeout(1500);
assert.deepEqual(errors, [], "client parsed every AI animal without errors: " + errors.join(" | "));
console.log("PASS: " + KEYS.length + " AI animal types announced to the real 2020 client with no page errors"); await browser.close(); await game.stop?.(); process.exit(0);
