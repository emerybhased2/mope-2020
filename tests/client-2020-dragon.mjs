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
const become = (name, xp) => { e.prog.name = name; e.prog.tier = 17; e.prog.xp = xp; e.prog.pendingChoices = null; };
become("Black Dragon", 10e6); await page.waitForTimeout(1200); await snap("1-black-dragon-2-fireballs");
for (const [xp, n] of [[20e6, "2-black-dragon-3-fireballs"], [30e6, "3-black-dragon-MULTI-FIRE-5"], [60e6, "4-black-dragon-MAX-FIRE-11"]]) { e.prog.xp = xp; await page.waitForTimeout(900); await snap(n); await page.waitForTimeout(3500); }
await page.keyboard.press("s"); await page.waitForTimeout(900); await snap("5-black-dragon-apex-kills-panel");
become("King Dragon", 10e6); await page.waitForTimeout(1200); await snap("6-king-dragon-1-firestream");
e.prog.xp = 25e6; await page.waitForTimeout(900); await snap("7-king-dragon-DOUBLE-FIRE");
// ---- fire attacks with the real client: Black Dragon volley, King Dragon firestream (2 sets), Dragon + tier-15 milestone, a tier-16 milestone ----
const face = async () => { await page.mouse.move(1180, 360); await page.waitForTimeout(250); };   // aim right (the server steers toward the mouse)
const volley = async () => { e.fireReadyTick = 0; await page.keyboard.down("w"); await page.waitForTimeout(40); await page.keyboard.up("w"); };
const prey = game.game.spawnBot("Zebra", e.x + 420, e.y, "idle"); prey.tx = prey.x; prey.ty = prey.y; prey.invulnUntilTick = 0;
become("Black Dragon", 30e6); await face(); await volley(); await page.waitForTimeout(1600);   // warm-up volley loads the fireball sprites
prey.x = e.x + 420; prey.y = e.y; prey.hp = 100; prey.alive = true; await volley(); await page.waitForTimeout(260); await snap("8-black-dragon-5-fireballs-in-flight"); await page.waitForTimeout(500); await snap("9-black-dragon-fireballs-hit-prey-burning");
become("King Dragon", 25e6); e.fireEnergy = 100; await face(); prey.x = e.x + 330; prey.hp = 100; prey.alive = true; await page.waitForTimeout(700);
await page.keyboard.down("w"); await page.waitForTimeout(420); await snap("10-king-dragon-firestream-2-sets"); await page.keyboard.up("w");
become("Dragon", 1e6); e.prog.tier = 15; await face(); await volley(); await page.waitForTimeout(1600); e.prog.xp = 3.5e6; await page.waitForTimeout(900); await snap("11-dragon-milestone-banner");
await volley(); await page.waitForTimeout(250); await snap("12-dragon-3-fireballs-sprayed");
become("Ice Monster", 7e6); e.prog.tier = 16; await page.waitForTimeout(700); e.prog.xp = 7.5e6; await page.waitForTimeout(900); await snap("13-ice-monster-milestone-banner");
console.log("banners:", JSON.stringify(banners));
await browser.close(); await game.stop(); web.close();
assert.deepEqual(banners.filter(b => /FIREBALLS!$|FIRE STREAMS!$/.test(b)), ["FIRE UP: 3 FIREBALLS!", "MULTI FIRE: 5 FIREBALLS!", "MAX FIRE: 11 FIREBALLS!", "DOUBLE FIRE: 2 FIRE STREAMS!"]);
assert.ok(banners.some(b => /^TRIPLE FIREBALL/.test(b)) && banners.some(b => /^ICE V/.test(b)), "tier 15 / tier 16 milestone banners: " + banners.join(" | "));
assert.deepEqual(errors.filter(e => !/no supported source|NotAllowed|NotSupported|apis\.google/.test(e)), []);
console.log("PASS: dragon fire milestones announce with the real 2020 client");
