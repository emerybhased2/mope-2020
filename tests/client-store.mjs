// Real client + real game server + real account server: shop UI (wallet, daily, deals, buy, equip) and the equipped skin drawn in-game.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict"; import { spawn, spawnSync } from "node:child_process"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url), { chromium } = require("playwright"), repo = path.resolve(new URL("..", import.meta.url).pathname), sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = process.argv.includes("--screenshot") ? process.argv[process.argv.indexOf("--screenshot") + 1] : null;
const cat = JSON.parse(fs.readFileSync(path.join(repo, "shared/data/store.json"), "utf8")), skin = cat.skins.find(s => s.animal2020 === "Mouse" && s.currency === "MOPECOINS" && s.price <= 1500);
const root = path.join(repo, "client/public"), types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" };
const cfg = { servers: [{ name: "T", host: "127.0.0.1", region: "USA-East" }], accountUrl: "http://127.0.0.1:17610", gamePort: 17020, gameWssPort: 17020, masterHost: "127.0.0.1", masterPort: 17500, masterWssPort: 17501 };
const web = http.createServer((q, r) => { const u = new URL(q.url, "http://x").pathname; if (u === "/config.js") { r.writeHead(200, { "Content-Type": "application/javascript" }); return r.end("window.MOPE_CONFIG=" + JSON.stringify(cfg)); }
  const p = path.join(root, decodeURIComponent(u).replace(/\/$/, "/index.html")); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0);
const env = { ...process.env, INFINITE_CURRENCY: "0", INTERNAL_SECRET: "i".repeat(20), ADMIN_SECRET: "a".repeat(20), ALLOWED_ORIGINS: "*", ACCOUNT_DB: fs.mkdtempSync("/tmp/cs-") + "/a.json" };
const acc = spawn("node", [path.join(repo, "account-server/dist/src/main.js")], { env: { ...env, PORT: "17610" }, stdio: "inherit" });
const game = spawn("node", [path.join(repo, "server/dist/server/src/main.js")], { env: { ...env, PORT: "17020", SEED: "4", ACCOUNT_URL: "http://127.0.0.1:17610" }, stdio: "inherit" });
const A = (m, p, b, h = {}) => fetch("http://127.0.0.1:17610" + p, { method: m, headers: { "content-type": "application/json", ...h }, body: b ? JSON.stringify(b) : undefined }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }));
try {
  await sleep(1500); await A("POST", "/api/register", { username: "skinner", password: "password123" }); const login = (await A("POST", "/api/login", { username: "skinner", password: "password123" })).j, adm = { authorization: "Bearer " + env.ADMIN_SECRET };
  await A("POST", `/admin/accounts/${login.account.id}/wallet`, { currency: "MOPECOINS", amount: 5000 }, adm); await A("POST", `/admin/accounts/${login.account.id}/wallet`, { currency: "GEMS", amount: 100 }, adm);
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1280, height: 760 } }), errs = [], reqs = []; pg.on("pageerror", e => { if (!/no supported source|NotSupportedError|NotAllowedError/.test(e.message)) errs.push(e.message); }); pg.on("request", r => reqs.push(r.url()));
  await pg.route(u => !["127.0.0.1", "localhost"].includes(new URL(u).hostname), r => r.abort()); await pg.addInitScript(t => localStorage.setItem("mope2020.token", t), login.token);
  await pg.goto(`http://127.0.0.1:${web.address().port}/`); await pg.waitForFunction(() => /5,000/.test(document.getElementById("plusCoinsLabel").textContent), null, { timeout: 8000 });
  assert.equal(await pg.evaluate(() => getComputedStyle(document.getElementById("mopeShopBar")).display), "none", "no separate top bar: the 2020 page controls are used");
  // live animal frames (delta #43): all 76 roster animals resolve, including the four that have no classic shop skin
  await pg.waitForFunction(() => window.MopeStore && window.MopeStore.base("Snail"), null, { timeout: 8000 });
  assert.deepEqual(await pg.evaluate(async () => { const m = await (await fetch("store/animal-frame-map.json")).json(); const miss = []; for (const k of Object.keys(m)) { const i = window.MopeStore.base(k); await new Promise(r => { if (i.complete) r(); else { i.onload = i.onerror = r; } }); if (!i.naturalWidth) miss.push(k); } return [Object.keys(m).length, miss]; }), [76, []], "every roster animal has a loadable live frame");
  // the 2020 page's own shop controls open the same shop (delta #42)
  assert.match(await pg.locator("#plusCoinsLabel").innerText(), /5,000/, "2020 coin label shows the MopeCoins balance");
  await pg.evaluate(() => document.getElementById("shopbutton2").click()); await pg.waitForSelector("#mopeShop .grid .card", { timeout: 5000 }); assert.equal(await pg.locator("#mopeShop .grid .card").count(), 6, "2020 Shop button -> daily shelf");
  assert.equal(await pg.evaluate(() => { const w = document.getElementById("xsollaStoreFrameWrapper"); return getComputedStyle(w).display + "|" + (document.getElementById("xsollaStoreInnerDiv").contains(document.getElementById("mopeShop")) ? "inside" : "outside"); }), "block|inside", "shop renders inside the 2020 xsolla shop popup"); if (shot) await pg.screenshot({ path: shot.replace(/\.png$/, "-shop.png") });
  assert.match(await pg.locator("#mopeShopWallet").innerText(), /5,000[\s\S]*100/, "panel header shows both currencies");
  await pg.click("#mopeShop nav button[data-t=skins]"); assert.match(await pg.locator("#mopeShop .body").innerText(), new RegExp(`${cat.skins.length} skins`), "All skins lists the whole live catalogue"); await pg.keyboard.press("Escape");
  await pg.evaluate(() => document.getElementById("addCoins").click()); await pg.waitForSelector("#mopeShop button[disabled]", { timeout: 5000 }); assert.equal(await pg.locator("#mopeShop nav button.on").getAttribute("data-t"), "packs", "2020 +coins -> Coins & Gems"); await pg.click("#mopeShop nav button[data-t=daily]"); await pg.keyboard.press("Escape");
  await pg.evaluate(() => document.getElementById("shopbutton2").click()); await pg.waitForSelector("#mopeShop .grid .card", { timeout: 5000 }); assert.equal(await pg.locator("#mopeShop .grid .card").count(), 6, "daily shelf: 6 skins");
  await pg.click("#mopeShop nav button[data-t=deals]"); assert.equal(await pg.locator("#mopeShop .deal").count(), 6, "six deals (3 live + locked packs + cosmic)"); await pg.click("#mopeShop nav button[data-t=packs]"); assert.equal(await pg.locator("#mopeShop .card").count(), 12, "12 currency packs");
  assert.ok(await pg.locator("#mopeShop button[disabled]").count() >= 12, "packs cannot be bought (no payments)");
  await pg.click("#mopeShop nav button[data-t=skins]"); assert.match(await pg.locator("#mopeShop .body").innerText(), /Buy all skins: \d+ of 356/, "All skins tab offers buy-all");
  await pg.click("#mopeShop nav button[data-t=skins]"); await pg.fill("#mopeShop input[type=search]", skin.animal); await sleep(600);
  const card = pg.locator("#mopeShop .card", { has: pg.locator(`img[src$="${skin.id}.webp"]`) }); await card.locator("button.act").click(); await sleep(800);
  assert.ok((await A("GET", "/api/store", null, { authorization: "Bearer " + login.token })).j.owned.includes(skin.id), "purchase went through the UI");
  await pg.locator("#mopeShop .card", { has: pg.locator(`img[src$="${skin.id}.webp"]`) }).locator("button.act", { hasText: "Equip" }).click(); await sleep(800);
  assert.equal((await A("GET", "/api/store", null, { authorization: "Bearer " + login.token })).j.loadout[skin.animal], skin.id, "equipped"); await pg.keyboard.press("Escape");
  await pg.waitForFunction(() => getComputedStyle(document.getElementById("onPlayReadyWrap")).display !== "none", null, { timeout: 8000 }); await pg.fill("#nickInput", "Skinner"); await pg.click("#startButton");
  await pg.waitForFunction(() => getComputedStyle(document.getElementById("startMenuWrapper")).display === "none", null, { timeout: 8000 });
  for (let i = 0; i < 30 && !reqs.some(u => u.endsWith(`/store/skins/${skin.id}.webp`)); i++) await sleep(300); assert.ok(reqs.some(u => u.endsWith(`/store/skins/${skin.id}.webp`)), "client asked for the equipped skin sprite in-game (server sent s2c 26)");
  await sleep(1500); if (shot) await pg.screenshot({ path: shot }); assert.deepEqual(errs, []); await b.close(); console.log("client-store OK");
} finally { acc.kill("SIGTERM"); game.kill("SIGTERM"); web.close(); await sleep(500); spawnSync("pkill", ["-f", "dist/.*main.js"]); }
