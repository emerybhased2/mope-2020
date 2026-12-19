// Headless boot test for client/public (built by client/build.py). Mocks every WebSocket; needs no game server.
// usage: node tests/client-boot.mjs [--screenshot out.png]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const root = path.resolve(new URL("../client/public", import.meta.url).pathname);
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".ico": "image/x-icon" };
const srv = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0);
const port = srv.address().port, base = `http://127.0.0.1:${port}/`;
const shot = process.argv.includes("--screenshot") ? process.argv[process.argv.indexOf("--screenshot") + 1] : null;
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], wsUrls = [], sent = [], external = [];
const mediaWarn = [];   // Audio .play() rejections: sound files are a known asset gap (docs/TASK-07-CLIENT.md), not a code fault
page.on("pageerror", e => (/no supported sources|NotSupportedError|NotAllowedError/.test(e.message) ? mediaWarn : errors).push(process.env.STACK ? e.stack : e.message));
page.on("request", r => { const u = new URL(r.url()); if (u.hostname !== "127.0.0.1") external.push(u.hostname); });
await page.route(u => new URL(u).hostname !== "127.0.0.1", r => r.abort());          // nothing leaves the machine
await page.routeWebSocket(/.*/, ws => {
  wsUrls.push(ws.url()); let first = true, kind = "game";
  const u16 = n => [(n >> 8) & 255, n & 255];
  ws.onMessage(m => { const b = Buffer.from(m); sent.push([...b]);
    if (first) { first = false; kind = b[0] === 255 ? "ping" : b[0] === 200 ? "master" : "game"; }
    if (b[0] === 2 && b[3 + ((b[1] << 8) | b[2]) + 4] === 1)                              // join-as-spectator request -> grant (sets "ready" flag in client)
      ws.send(Buffer.from([2, 1, 2, ...u16(6000), ...u16(6000), 0, ...u16(6000), ...u16(6000), ...u16(1000)]));
    if (b[0] === 255) ws.send(Buffer.from([255]));                                      // ping echo
    if (b[0] === 200) ws.send(Buffer.from([100, 0, 0, 0, 42, ...u16(0)]));              // master: 42 players, no per-server counts
  });
  if (/:7020\//.test(ws.url() + "/") ) { /* ping tester + game socket share the port; game greets on open */ ws.send(Buffer.from([1, ...u16(7), ...u16(209)])); }
});
await page.goto(base, { waitUntil: "load" }); await page.waitForTimeout(3500);
const state = await page.evaluate(() => ({
  title: document.title, canvas: !!document.getElementById("gCanvas"),
  menuVisible: getComputedStyle(document.getElementById("startMenuWrapper")).display !== "none",
  serverOptions: [...document.getElementById("serverSelect").options].map(o => o.text),
  stubs: [...document.querySelectorAll("#mopeCompatStubs > *")].map(e => e.id), cfg: window.MOPE_CONFIG,
}));
console.log(JSON.stringify(state, null, 1));
assert.deepEqual(errors, [], "uncaught page errors: " + errors.join(" | "));
assert.ok(state.canvas && state.menuVisible, "canvas and start menu present");
assert.ok(state.serverOptions.some(t => t.startsWith("Local 1")), "server list comes from config.js: " + state.serverOptions);
assert.ok(wsUrls.length > 0, "client tried to connect"); for (const u of wsUrls) assert.match(u, /^wss?:\/\/127\.0\.0\.1:(7020|7021|7500|7501)\/?$/, "unexpected WebSocket target " + u);
assert.ok(external.every(h => !/mope\.io$/.test(h)), "contacted mope.io: " + external);
console.log("websocket targets:", [...new Set(wsUrls)], "| blocked external hosts:", [...new Set(external)]);
if (shot) await page.screenshot({ path: shot });
console.log("nick chain:", JSON.stringify(await page.evaluate(() => { const r=[]; for (let e=document.getElementById("nickInput"); e; e=e.parentElement) { const c=getComputedStyle(e); r.push(e.id||e.tagName, c.display, c.visibility, c.opacity, e.getBoundingClientRect().width); } return r; })));
await page.fill("#nickInput", "TestMouse"); await page.click("#startButton"); await page.waitForTimeout(800);
const spawn = sent.filter(b => b[0] === 2).pop(); // last one: an earlier opcode-2 (flag=1, empty name) is sent on connect
assert.ok(spawn, "Play sends opcode 2 (spawn). packets seen: " + sent.map(b => b[0]));
const len = (spawn[1] << 8) | spawn[2], name = Buffer.from(spawn.slice(3, 3 + len)).toString();
console.log("spawn packet:", spawn.length, "bytes, name field:", JSON.stringify(name), "raw:", spawn.join(","));
assert.match(name, /^TestMouse\0?$/);
assert.deepEqual(errors, [], "errors after Play: " + errors.join(" | "));
if (shot) { await page.screenshot({ path: shot }); console.log("screenshot ->", shot); }
await browser.close(); srv.close(); if (mediaWarn.length) console.log("note: audio playback rejections (missing sound assets):", mediaWarn.length);
console.log("CLIENT BOOT TEST PASSED");
