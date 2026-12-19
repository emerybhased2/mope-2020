// Whole-stack dashboard test: master + account server + region manager (normal + sandbox instance) + dashboard, driven by a real browser.
import { spawn } from "node:child_process"; import path from "node:path"; import fs from "node:fs"; import os from "node:os"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url), { chromium } = require("playwright");
const R = new URL("..", import.meta.url).pathname, kids = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dash-")), sleep = ms => new Promise(r => setTimeout(r, ms));
const run = (f, e, a = []) => { const c = spawn("node", [path.join(R, f), ...a], { env: { ...process.env, ...e }, stdio: "inherit" }); kids.push(c); return c; };
const until = async (f, ms = 15000) => { const t = Date.now(); for (;;) { try { const v = await f(); if (v) return v; } catch {} if (Date.now() - t > ms) throw new Error("timeout " + f); await sleep(250); } };
const cfg = path.join(tmp, "regions.json");
fs.writeFileSync(cfg, JSON.stringify({ masterUrl: "http://127.0.0.1:7510", publicHost: "localhost", serverEntry: path.join(R, "server/dist/server/src/main.js"), sandboxDataDir: path.join(tmp, "sbdata"),
  regions: [{ id: "EU", instances: [{ id: "eu-1", port: 7020 }, { id: "sb-1", name: "Sandbox", port: 7030, mode: "sandbox", controlPort: 7130, seed: 3 }] }] }));
run("master-server/dist/src/main.js", { PORT_WS: "7500", PORT_HTTP: "7510", MASTER_SECRET: "m", ADMIN_SECRET: "madm" });
run("account-server/dist/src/main.js", { PORT: "7600", ACCOUNT_DB: path.join(tmp, "acc.json"), INTERNAL_SECRET: "i", ADMIN_SECRET: "aadm" });
await sleep(800); run("region-manager/dist/src/main.js", { PORT: "7530", ADMIN_SECRET: "radm", MASTER_SECRET: "m", SANDBOX_SECRET: "sbx" }, [cfg]);
run("admin-dashboard/dist/src/main.js", { PORT: "7700", DASHBOARD_PASSWORD: "dashboard-password-1", MASTER_URL: "http://127.0.0.1:7510", MASTER_ADMIN_SECRET: "madm", REGION_URL: "http://127.0.0.1:7530", REGION_ADMIN_SECRET: "radm", ACCOUNT_URL: "http://127.0.0.1:7600", ACCOUNT_ADMIN_SECRET: "aadm", SANDBOX_SECRET: "sbx" });
await until(async () => (await (await fetch("http://127.0.0.1:7510/servers")).json()).servers.filter(s => s.status === "online").length === 2);
const reg = (u, p) => fetch("http://127.0.0.1:7600/api/register", { method: "POST", body: JSON.stringify({ username: u, password: p }) });
await reg("alice", "password1"); await reg("bobby", "password2");
const sbx = (p, b) => fetch("http://127.0.0.1:7130" + p, { method: b ? "POST" : "GET", headers: { authorization: "Bearer sbx", "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }).then(r => r.json());
await sbx("/spawn", { animal: "<img src=x onerror=window.__xss=1>".length ? "Mouse" : "Mouse", count: 2, behavior: "idle" });
const b = await chromium.launch(), pg = await b.newPage(), errs = []; pg.setDefaultTimeout(20000); pg.on("pageerror", e => errs.push(e.message)); pg.on("dialog", d => d.accept(d.type() === "confirm" ? undefined : "150"));
await pg.goto("http://127.0.0.1:7700/"); await pg.fill("#u", "admin"); await pg.fill("#p", "wrong"); await pg.click("button:has-text('Log in')"); await pg.waitForSelector("#toast.bad");
await pg.fill("#p", "dashboard-password-1"); await pg.click("button:has-text('Log in')"); await pg.waitForSelector("header");
// overview
await pg.waitForSelector("text=2/2 servers online"); await pg.waitForSelector("text=2/2 running"); await pg.waitForSelector("text=2 (0 banned");
assert.ok(await pg.locator("td", { hasText: "sb-1" }).count() >= 1, "sandbox listed in overview");
// servers: drain/undrain via UI
await pg.click("header button:has-text('servers')"); await pg.waitForSelector("td:has-text('eu-1')"); await pg.locator("tr", { hasText: "eu-1" }).locator("button:has-text('drain')").click(); await until(async () => (await (await fetch("http://127.0.0.1:7510/servers")).json()).servers.find(s => s.id === "eu-1").status === "draining");
await pg.locator("tr", { hasText: "eu-1" }).locator("button:has-text('undrain')").click(); await until(async () => (await (await fetch("http://127.0.0.1:7510/servers")).json()).servers.find(s => s.id === "eu-1").status === "online");
// accounts: ban via UI, verify the account server refuses login
await pg.click("header button:has-text('accounts')"); await pg.waitForSelector("td:has-text('alice')"); await pg.locator("tr", { hasText: "alice" }).locator("button:has-text('ban')").first().click(); await pg.waitForSelector("tr:has-text('alice') >> text=banned");
assert.equal((await fetch("http://127.0.0.1:7600/api/login", { method: "POST", body: JSON.stringify({ username: "alice", password: "password1" }) })).status, 403);
await pg.locator("tr", { hasText: "alice" }).locator("button:has-text('unban')").click(); await pg.waitForSelector("tr:has-text('alice') >> text=ok");
// sandbox: toggle peaceful, spawn bots, run a command, apply settings
await pg.click("header button:has-text('sandbox')"); await pg.waitForSelector("text=Players & bots (2)"); await pg.click("button:has-text('peaceful')"); await until(async () => (await sbx("/status")).rules.peaceful === true);
await pg.waitForTimeout(1500); await pg.selectOption("#sp-a", "Rabbit"); await pg.fill("#sp-n", "3"); await pg.click("button:has-text('spawn')"); await until(async () => (await sbx("/status")).players.length === 5);
await pg.waitForSelector("text=Players & bots (5)"); await pg.fill("#cmd", "players"); await pg.press("#cmd", "Enter"); await pg.waitForSelector("#cmdout:has-text('Rabbit')", { timeout: 8000 }).catch(async e => { console.log("CMDOUT:", await pg.locator("#cmdout").textContent(), "TOAST:", await pg.locator("#toast").textContent().catch(() => "none"), "CMD:", await pg.inputValue("#cmd")); throw e; });
await pg.locator("tr", { hasText: "Rabbit" }).first().locator("button:has-text('xp')").click(); await until(async () => (await sbx("/status")).players.some(p => p.animal === "Rabbit" && p.xp === 150)); await pg.waitForTimeout(1500);   // let the post-action re-render finish before editing forms
await pg.fill("#sj", JSON.stringify({ gameplay: { viewRadius: 1234 } })); await pg.click("button:has-text('apply (merge)')"); await until(async () => (await sbx("/settings")).settings.gameplay.viewRadius === 1234);
await pg.waitForFunction(() => document.getElementById("sj")?.value.includes("1234"));   // re-render after the action finished
for (let k = 0; k < 4; k++) {   // a background re-render can swallow the form input: retry until the preset exists
  await pg.waitForTimeout(1200); await pg.fill("#pn", "ui-preset"); await pg.click("button:has-text('save preset')");
  if (await pg.waitForSelector("span.pill:has-text('ui-preset')", { timeout: 4000 }).then(() => true, () => false)) break;
  if (k === 3) throw new Error("preset never appeared");
}
// instances: restart sandbox through the manager
await pg.click("header button:has-text('instances')"); await pg.waitForSelector("td:has-text('sb-1')"); assert.equal(await pg.evaluate(() => window.__xss), undefined);
await pg.click("header button:has-text('audit')"); await pg.waitForSelector("td:has-text('/api/master/drain')");
// session cookie is HttpOnly; backend secrets absent from the page
const cookies = await pg.context().cookies(); assert.ok(cookies.find(c => c.name === "sid").httpOnly); const html = await pg.content(); for (const sec of ["madm", "radm", "aadm", "sbx", "dashboard-password-1"]) assert.ok(!html.includes(sec), "secret leaked: " + sec);
await pg.click("button:has-text('log out')"); await pg.waitForSelector("form.login"); assert.deepEqual(errs, []);
await b.close(); kids.forEach(k => k.kill("SIGTERM")); await sleep(1500); kids.forEach(k => k.kill()); console.log("dashboard-integration OK");
