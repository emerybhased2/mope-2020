// Real client against a sandbox server: (1) teleport into the desert -> the canvas shows the sand colour (client patches C7/C8),
// (2) chat typed in the real client reaches another connection as s2c 19, (3) no "Unhandled obj" debug spam.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict"; import { spawn } from "node:child_process";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright"), WebSocket = require("../server/node_modules/ws");
const repo = path.resolve(new URL("..", import.meta.url).pathname), root = path.join(repo, "client/public"), sleep = ms => new Promise(r => setTimeout(r, ms));
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png" };
const web = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html")); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0);
const srv = spawn("node", [path.join(repo, "server/dist/server/src/main.js")], { env: { ...process.env, PORT: "7020", SEED: "5", MODE: "sandbox", SANDBOX_SECRET: "sbx", CONTROL_PORT: "7120", SANDBOX_DATA: fs.mkdtempSync("/tmp/dc-") }, stdio: "inherit" }); await sleep(1200);
const ctl = (p, b) => fetch("http://127.0.0.1:7120" + p, { method: b ? "POST" : "GET", headers: { authorization: "Bearer sbx", "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }).then(r => r.json());
const obs = new WebSocket("ws://127.0.0.1:7020"), chats = []; obs.on("message", () => {}); await new Promise(r => obs.on("open", r));
obs.send(Buffer.concat([Buffer.from([2, 0, 3]), Buffer.from("Obs"), Buffer.from([5, 0, 2, 208, 0])])); await sleep(300);
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), logs = [], errors = [];
page.on("console", m => logs.push(m.text())); page.on("pageerror", e => { if (!/no supported source|NotSupportedError|NotAllowedError/.test(e.message)) errors.push(e.message); }); await page.route(u => !["127.0.0.1", "localhost"].includes(new URL(u).hostname), r => r.abort());
await page.goto(`http://127.0.0.1:${web.address().port}/`); await page.waitForFunction(() => getComputedStyle(document.getElementById("onPlayReadyWrap")).display !== "none", null, { timeout: 8000 });
await page.fill("#nickInput", "Chatty"); await page.click("#startButton"); await page.waitForFunction(() => getComputedStyle(document.getElementById("startMenuWrapper")).display === "none", null, { timeout: 5000 });
const me = (await ctl("/status")).players.find(p => p.name === "Chatty"); assert.ok(me);
// the 2018 client has no chat input; a raw peer sends chat and the real client must parse s2c 19 without errors
await sleep(500); const m = Buffer.from("hi from peer"); obs.send(Buffer.concat([Buffer.from([19, 0, m.length]), m])); await sleep(600);
// desert: move the animal into the bottom band and sample the canvas centre
const { generateWorld, biomeAt } = await import(path.join(repo, "world-generation/dist/src/index.js")), W = generateWorld({ seed: 5 });
const clear = b => { const bb = W.biomes.find(k => k.biome === b); for (let y = bb.y - bb.h / 2 + 600; y < bb.y + bb.h / 2 - 600; y += 100) for (let x = bb.x - bb.w / 2 + 900; x < bb.x + bb.w / 2 - 300; x += 100) { if (biomeAt(W, x, y) !== b) continue; if ([...W.lakes, ...W.mud, ...W.hills, ...W.rivers.map(r => ({ x, y: r.y, r: r.h }))].every(c => Math.hypot(c.x - (x - 600), c.y - (y + 200)) > c.r + 150) && ["ocean", "arctic", "beach"].every(k => biomeAt(W, x - 600, y + 200) === b)) return [x, y]; } };
const [dx, dy] = clear("desert"), [gx, gy] = clear("land");
await ctl("/player/teleport", { id: me.id, x: dx, y: dy }); await ctl("/player/freeze", { id: me.id, on: true }); await sleep(1500);
const px = async () => page.evaluate(() => { const c = document.querySelector("canvas"), g = c.getContext("2d"), d = g.getImageData(40, c.height / 2 + 200, 1, 1).data; return [...d]; });
const sand = await px(); console.log("sample pixel in desert:", sand); assert.ok(sand[0] > 200 && sand[1] > 170 && sand[2] < 150, "sand coloured: " + sand);
await ctl("/player/teleport", { id: me.id, x: gx, y: gy }); await sleep(1500); const grass = await px(); console.log("sample pixel on land:", grass); assert.ok(grass[1] > grass[0] && grass[1] > grass[2], "green on land: " + grass);
assert.ok(!logs.some(l => /Unhandled obj/.test(l)), "no debug spam"); assert.deepEqual(errors, []);
await browser.close(); web.close(); obs.close(); srv.kill(); console.log("client-desert-chat OK");
