// Real client (logged-in token in localStorage) -> real game server -> real account server: the account's stats are recorded.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict"; import os from "node:os"; import { spawn } from "node:child_process";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const repo = path.resolve(new URL("..", import.meta.url).pathname), root = path.join(repo, "client/public"), sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png" };
const web = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/\/$/, "/index.html")); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0);
const run = (f, env) => { const c = spawn("node", [path.join(repo, f)], { env: { ...process.env, ...env }, stdio: "inherit" }); kids.push(c); return c; };
run("account-server/dist/src/main.js", { PORT: "7600", ALLOWED_ORIGINS: "*", ACCOUNT_DB: path.join(fs.mkdtempSync(path.join(os.tmpdir(), "al-")), "a.json"), INTERNAL_SECRET: "int" });
run("server/dist/server/src/main.js", { PORT: "7020", SEED: "5", ACCOUNT_URL: "http://127.0.0.1:7600", INTERNAL_SECRET: "int" }); await sleep(1200);
const api = (m, p, b, t) => fetch("http://127.0.0.1:7600" + p, { method: m, headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) }, body: b ? JSON.stringify(b) : undefined }).then(async r => ({ s: r.status, j: await r.json() }));
await api("POST", "/api/register", { username: "linky", password: "password1" }); const { j: { token } } = await api("POST", "/api/login", { username: "linky", password: "password1" });
const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } }), page = await ctx.newPage(), errors = [];
page.on("pageerror", e => { if (!/no supported source|NotSupportedError|NotAllowedError/.test(e.message)) errors.push(e.message); });
await page.addInitScript(t => localStorage.setItem("mope2020.token", t), token); await page.route(u => !["127.0.0.1", "localhost"].includes(new URL(u).hostname), r => r.abort());
await page.goto(`http://127.0.0.1:${web.address().port}/`); await page.waitForFunction(() => getComputedStyle(document.getElementById("onPlayReadyWrap")).display !== "none", null, { timeout: 8000 });
await page.fill("#nickInput", ""); await page.click("#startButton"); await page.waitForFunction(() => getComputedStyle(document.getElementById("startMenuWrapper")).display === "none", null, { timeout: 5000 }); await page.waitForTimeout(800);
const me0 = (await api("GET", "/api/me", null, token)).j.account.profile; assert.equal(me0.gamesPlayed, 0, "life still in progress, not yet reported");
await page.close(); await ctx.close();   // leaving alive -> record died:false
let p; for (let i = 0; i < 30; i++) { p = (await api("GET", "/api/me", null, token)).j.account.profile; if (p.gamesPlayed) break; await sleep(200); }
assert.equal(p.gamesPlayed, 1); assert.equal(p.deaths, 0); assert.ok(p.bestXp >= 15, "xp reported: " + p.bestXp); assert.deepEqual(errors, []);
await browser.close(); web.close(); kids.forEach(k => k.kill()); console.log("account-link-integration OK");
