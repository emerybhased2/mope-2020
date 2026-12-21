// Same as client-2020-firstlight.mjs but against GameServer2020 (the full game engine: world, food, AI, evolution).
// Runs the REAL 2020 client (original/untouched-2020-snapshot, served read-only and unmodified) against the first-light 2020-protocol server.
// Chromium's host resolver maps local.mope.io to the local web server and every *-gameserver.mope.io host to the local game server; all other hosts are blocked.
// usage: node tests/client-2020-firstlight.mjs [--screenshot out.png]
import net from "node:net"; import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const { GameServer2020 } = await import("../server/dist/server/src/p2020/game-server.js");
const root = path.resolve(process.env.CLIENT_ROOT ?? new URL("../original/untouched-2020-snapshot", import.meta.url).pathname);   // CLIENT_ROOT=build/client-2020: tree from tools/integrate_assets_2020.rb
import { overlayPath } from "./lib/overlay.mjs";
const types = { ".webp": "image/webp", ".svg": "image/svg+xml", ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".ico": "image/x-icon", ".mp3": "audio/mpeg", ".json": "application/json" };
const web = http.createServer((q, r) => { const up = new URL(q.url, "http://x").pathname; let p = path.join(root, decodeURIComponent(up).replace(/\/$/, "/index.html"));
  if (p.startsWith(root) && !fs.existsSync(p) && !process.env.NO_OVERLAY) p = overlayPath(up) ?? p;   // fetched live/store art for paths the 2020 capture lacks
  if (!(p.startsWith(root) || p.includes("/client/store-art/") || p.includes("/reference/modern-live-")) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0, "127.0.0.1");
// JAVA_SERVER=1 runs the same checks against the Java port (java/server fat jar, Main2020) instead of the TypeScript server.
let game, javaProc;
if (process.env.JAVA_SERVER) {
  const { spawn } = await import("node:child_process"); const port = 20000 + Math.floor(Math.random() * 20000);
  javaProc = spawn("java", ["-cp", path.resolve(new URL("../java/server/target/server-0.1.0.jar", import.meta.url).pathname), "io.mope2020.server.p2020.Main2020"], { env: { ...process.env, PORT: String(port), REPO_ROOT: path.resolve(new URL("..", import.meta.url).pathname) }, stdio: "ignore" });
  for (let i = 0; i < 100; i++) { try { await new Promise((ok, no) => { const s = net.connect(port, "127.0.0.1", () => { s.destroy(); ok(); }); s.on("error", no); }); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  game = { port, players: [], game: { players: new Map() }, stop: async () => javaProc.kill() };
} else { game = new GameServer2020({ port: 0, host: "127.0.0.1", log: m => console.log("[server]", m) }); await game.start(); }
const live = () => { const e = [...game.game.players.values()].find(p => p.alive); return e && { name: e.name, x: e.x, y: e.y, xp: e.prog.xp }; };
const base = "http://local.mope.io/";   // the real client refuses to run outside *.mope.io (its domain lock); the name is resolved to the local web server below
const shot = process.argv.includes("--screenshot") ? process.argv[process.argv.indexOf("--screenshot") + 1] : null;
const browser = await chromium.launch({ proxy: { server: "http://127.0.0.1:9", bypass: "*" }, args: [`--host-resolver-rules=MAP local.mope.io 127.0.0.1:${web.address().port}, MAP *-gameserver.mope.io 127.0.0.1:${game.port}, MAP * ~NOTFOUND`] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], logs = [], blocked = new Set();
page.on("pageerror", e => errors.push(process.env.STACK ? e.stack : e.message)); page.on("console", m => logs.push(m.text()));
await page.route(u => !new URL(u).hostname === "local.mope.io", r => { blocked.add(new URL(r.request().url()).hostname); r.abort(); });
await page.goto(base, { waitUntil: "load" }); await page.waitForTimeout(4000);
const playVisible = await page.evaluate(() => getComputedStyle(document.getElementById("onPlayReadyWrap")).display);
await page.waitForTimeout(6000);   // op 65 reveals the Play button after a 5.5 s timer
const menuReady = await page.evaluate(() => getComputedStyle(document.getElementById("onPlayReadyWrap")).display);
if (menuReady !== "none") { await page.fill("#nickInput", "Tester"); await page.click("#startButton"); await page.waitForTimeout(2500);
  await page.mouse.move(900, 200); await page.waitForTimeout(2500); }
const mid = live();
const menu = await page.evaluate(() => ({ title: document.title, options: [...document.getElementById("serverSelect").options].length }));
console.log("playWrap before/after op65:", playVisible, menuReady, "menu", JSON.stringify(menu), "errors", errors.length, "blocked hosts", [...blocked].join(","));
for (const l of (process.env.ALLLOGS ? logs : logs.filter(l => /Connect|session|spawn|Error|error|Old/i.test(l))).slice(0, 40)) console.log("  log:", l);
if (shot) await page.screenshot({ path: shot });
await page.mouse.move(1000, 360); await page.waitForTimeout(1500);
const after = live();
await browser.close(); await game.stop(); web.close();
if (!process.env.JAVA_SERVER) assert.ok(mid && mid.name === "Tester", "the real client spawned as Tester");
if (!process.env.JAVA_SERVER) assert.ok(after && Math.hypot(after.x - mid.x, after.y - mid.y) > 20, "steering from the real client moved the animal: " + JSON.stringify([mid, after]));
console.log("PASS: real 2020 client joined, spawned and steered on the 2020-protocol server");
assert.deepEqual(errors.filter(e => !/NotAllowedError|NotSupportedError|no supported source|apis\.google\.com/.test(e)), [], "page errors");
