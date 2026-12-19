// End-to-end: the REAL patched 2018 client (client/public) against the REAL game server (server/dist). No WebSocket mocks.
// Needs: python3 -I client/build.py ; (cd server && npm run build). Game port 7020 must be free; master port 7500 is left closed (client tolerates it).
// usage: node tests/client-vs-server.mjs [--screenshot out.png]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict"; import { spawn } from "node:child_process";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const root = path.resolve(new URL("../client/public", import.meta.url).pathname), repo = path.resolve(new URL("..", import.meta.url).pathname);
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".ico": "image/x-icon" };
const web = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html"));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0);
const shot = process.argv.includes("--screenshot") ? process.argv[process.argv.indexOf("--screenshot") + 1] : null;
const server = spawn("node", ["server/dist/server/src/main.js"], { cwd: repo, env: { ...process.env, PORT: "7020", SEED: "5" }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((res, rej) => { server.stdout.on("data", d => /game server on/.test(String(d)) && res()); server.on("exit", c => rej(new Error("server exited " + c))); setTimeout(() => rej(new Error("server start timeout")), 10000); });
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], media = []; page.on("pageerror", e => (/no supported source|NotSupportedError|NotAllowedError/.test(e.message) ? media : errors).push(process.env.STACK ? e.stack : e.message));
await page.route(u => !["127.0.0.1", "localhost"].includes(new URL(u).hostname), r => r.abort());
let code = 0;
try {
  await page.goto(`http://127.0.0.1:${web.address().port}/`);
  await page.waitForFunction(() => getComputedStyle(document.getElementById("onPlayReadyWrap")).display !== "none", null, { timeout: 8000 });   // set after a real server answered
  const list = await page.evaluate(() => [...document.getElementById("serverSelect").options].map(o => o.text)); console.log("server list:", list);
  await page.fill("#nickInput", "E2E"); await page.click("#startButton");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("startMenuWrapper")).display === "none", null, { timeout: 5000 });   // client accepted the spawn result
  await page.mouse.move(900, 300); await page.waitForTimeout(1500);
  if (shot) await page.screenshot({ path: shot });
  assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
  console.log("CLIENT <-> SERVER E2E PASSED (menu hidden after real spawn result, no page errors)");
} catch (e) { console.error("FAILED:", e.message, errors); if (shot) await page.screenshot({ path: shot }); code = 1; }
await browser.close(); web.close(); server.kill(); process.exit(code);
