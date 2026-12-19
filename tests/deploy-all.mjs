// SERVICE=all single-port deployment through deploy/entrypoint.sh: the real client plays via the gateway (static + /account + websocket tunnel).
import { spawn, spawnSync } from "node:child_process"; import path from "node:path"; import fs from "node:fs"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright"), repo = path.resolve(new URL("..", import.meta.url).pathname), sleep = ms => new Promise(r => setTimeout(r, ms)), P = 18090;
const S = n => `all-${n}-0123456789abcdef0123`, env = { PATH: process.env.PATH, APP_DIR: repo, SERVICE: "all", PORT: String(P), DATA_DIR: fs.mkdtempSync("/tmp/all-"), MASTER_SECRET: S("m"), ADMIN_SECRET: S("a"), INTERNAL_SECRET: S("i"), SANDBOX_SECRET: S("s"),
  ALLOWED_ORIGINS: `http://127.0.0.1:${P}`, PUBLIC_ACCOUNT_URL: "same-origin", GAME_PORT: String(P), GAME_WSS_PORT: String(P) };
const p = spawn("sh", [path.join(repo, "deploy/entrypoint.sh")], { env, stdio: "inherit" });
try {
  let ok = false; for (let i = 0; i < 40 && !ok; i++) { await sleep(500); ok = await fetch(`http://127.0.0.1:${P}/healthz`).then(r => r.ok, () => false); } assert.ok(ok, "gateway up"); await sleep(2500);
  const reg = await fetch(`http://127.0.0.1:${P}/account/api/register`, { method: "POST", headers: { "content-type": "application/json", origin: `http://127.0.0.1:${P}` }, body: JSON.stringify({ username: "gwuser", password: "correct-horse-battery"}) });
  console.log("account via gateway:", reg.status); assert.equal(reg.status, 201, "account proxied");
  const b = await chromium.launch(), pg = await b.newPage(), errs = []; pg.on("pageerror", e => { if (!/no supported source|NotSupportedError|NotAllowedError/.test(e.message)) errs.push(e.message); });
  await pg.route(u => !["127.0.0.1", "localhost"].includes(new URL(u).hostname), r => r.abort());
  await pg.goto(`http://127.0.0.1:${P}/`); await pg.waitForFunction(() => getComputedStyle(document.getElementById("onPlayReadyWrap")).display !== "none", null, { timeout: 10000 });
  await pg.fill("#nickInput", "Gateway"); await pg.click("#startButton"); await pg.waitForFunction(() => getComputedStyle(document.getElementById("startMenuWrapper")).display === "none", null, { timeout: 8000 });
  await sleep(1500); assert.deepEqual(errs, []); await b.close(); console.log("deploy-all OK");
} finally { p.kill("SIGTERM"); await sleep(3500); spawnSync("pkill", ["-f", "dist/.*main.js"]); }
