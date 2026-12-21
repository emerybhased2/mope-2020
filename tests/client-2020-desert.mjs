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
const sent = []; for (const c of game.conns.values()) { const o = c.ws.send.bind(c.ws); c.ws.send = (b, ...r) => { if (b[0] === 4) sent.push(Buffer.from(b)); return o(b, ...r); }; }
await page.fill("#nickInput", "Evo"); await page.click("#startButton"); await page.waitForTimeout(1500);
const me = () => [...game.game.players.values()].find(p => p.alive); const d = game.game.world.biomes.find(b => b.biome === "desert"); assert.ok(d, "map has a desert");
const e = me(); const target = [...game.game.food.values()].find(f => f.type === "cactus") ?? { x: d.x, y: d.y }; e.x = target.x + 140; e.y = target.y; e.tx = e.x; e.ty = e.y; e.invulnUntilTick = 1e9; game.game.reindex?.(); await page.waitForTimeout(1200); e.invulnUntilTick = 1e9; await page.waitForTimeout(2300);
if (shot) await page.screenshot({ path: shot });
const foods = [...game.game.foodNear(e.x, e.y, 2000)]; const foodTypes = new Set(foods.map(f => f.type)); console.log("desert food types near player:", [...foodTypes].join(","));
const { parseWorld } = await import("../server/dist/server/test/p2020-reader.js"); const { ANIMAL_EXTRA_NEW } = await import("../server/dist/server/src/p2020/codec.js");
const otypes = new Set(); const known = new Map(); for (const b of sent) { const r = parseWorld(new Uint8Array(b), ANIMAL_EXTRA_NEW, {}, known); }
for (const v of known.values()) otypes.add(v.otype); console.log("otypes announced:", [...otypes].sort((a, b) => a - b).join(","));
console.log("desert food images requested:", [...reqs].join(", ") || "none");
await browser.close(); await game.stop(); web.close();
const desertIds = [82, 89, 90, 91, 92, 93, 95, 96, 97]; const seen = desertIds.filter(i => otypes.has(i)); assert.ok(seen.length >= 2, "desert food oTypes announced: " + seen.join(","));
assert.ok(![...otypes].some(o => o >= 71 && o <= 80 && ![72, 74, 75, 76, 80].includes(o)), "no invented ids leaked");
assert.deepEqual(errors.filter(e => !/no supported source|NotAllowed|NotSupported|apis\.google/.test(e)), []);
console.log("PASS: desert foods use the real 2020 oType ids with the real client");
