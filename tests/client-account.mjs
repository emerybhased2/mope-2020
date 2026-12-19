// Browser test: the 2020 page's login DOM drives the real account server (Task 15).
// usage: node tests/client-account.mjs   (needs `npm test`/build in account-server, and client/build.py output)
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import os from "node:os"; import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const root = path.resolve(new URL("../client/public", import.meta.url).pathname);
const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png" };
const web = http.createServer((q, r) => { const p = path.join(root, new URL(q.url, "http://x").pathname.replace(/\/$/, "/index.html"));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0);
const db = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "acc-e2e-")), "a.json");
const acct = spawn("node", [new URL("../account-server/dist/src/main.js", import.meta.url).pathname], { env: { ...process.env, PORT: "7600", ACCOUNT_DB: db, ALLOWED_ORIGINS: "*" }, stdio: "inherit" });
await new Promise(r => setTimeout(r, 1000));
const browser = await chromium.launch(); const page = await browser.newPage();
const errors = []; page.on("pageerror", e => { if (!/no supported source|NotSupportedError|NotAllowedError/.test(e.message)) errors.push(e.message); });
await page.route(u => !/^http:\/\/(127\.0\.0\.1|localhost)/.test(u), r => r.abort());
await page.routeWebSocket(/.*/, ws => {                          // minimal mocks so the start menu becomes ready (as in client-boot.mjs)
  const u16 = n => [(n >> 8) & 255, n & 255];
  ws.onMessage(m => { const b = Buffer.from(m);
    if (b[0] === 255) ws.send(Buffer.from([255]));
    if (b[0] === 200) ws.send(Buffer.from([100, 0, 0, 0, 42, ...u16(0)])); });
  if (/:7020\//.test(ws.url() + "/")) ws.send(Buffer.from([1, ...u16(7), ...u16(209)]));
});
try {
  await page.goto(`http://localhost:${web.address().port}/`, { waitUntil: "load" });
  await page.waitForSelector("#btnRegister", { state: "visible" });
  await page.click("#btnRegister");
  await page.fill("form input[name=u]", "e2e_user"); await page.fill("form input[name=p]", "e2e-password-1");
  await page.click("form button[type=submit]");
  await page.waitForFunction(() => document.getElementById("loggedInNameTxt").textContent === "e2e_user", null, { timeout: 5000 });
  assert.equal(await page.inputValue("#nickInput"), "e2e_user");
  assert.equal(await page.textContent("#loginCoins"), "0");
  await page.reload({ waitUntil: "load" });                         // session persists
  await page.waitForFunction(() => document.getElementById("loggedInNameTxt").textContent === "e2e_user", null, { timeout: 5000 });
  await page.click("#btnLogout2");
  await page.waitForFunction(() => getComputedStyle(document.getElementById("onloggedInDiv")).display === "none");
  assert.deepEqual(errors, []);
  console.log("client-account OK");
} finally { await browser.close(); acct.kill(); web.close(); }
