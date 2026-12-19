// Exercises deploy/entrypoint.sh exactly as the container does (APP_DIR=repo): env refusal, web+config.js, and the full service stack.
import { spawn, spawnSync } from "node:child_process"; import path from "node:path"; import fs from "node:fs"; import assert from "node:assert/strict";
const repo = path.resolve(new URL("..", import.meta.url).pathname), sleep = ms => new Promise(r => setTimeout(r, ms)), tmp = fs.mkdtempSync("/tmp/dep-");
const S = n => `s3cret-${n}-0123456789abcdef`, sec = { MASTER_SECRET: S("m"), ADMIN_SECRET: S("a"), INTERNAL_SECRET: S("i"), SANDBOX_SECRET: S("s"), DASHBOARD_PASSWORD: "dash-pass-0123456789", ALLOWED_ORIGINS: "http://localhost:8080", ALLOW_INSECURE_COOKIE: "1" };
const base = { PATH: process.env.PATH, APP_DIR: repo };
const run = (svc, extra = {}) => spawn("sh", [path.join(repo, "deploy/entrypoint.sh")], { env: { ...base, SERVICE: svc, ...extra }, stdio: "ignore" });
const procs = [], get = (u, o) => fetch(u, o).then(async r => ({ s: r.status, t: await r.text(), h: r.headers }));
try {
  // 1. unsafe configs are refused
  for (const [svc, env] of [["master", {}], ["master", { MASTER_SECRET: "changeme", ADMIN_SECRET: "x" }], ["account", { ...sec, ALLOWED_ORIGINS: "*" }], ["dashboard", { DASHBOARD_PASSWORD: sec.DASHBOARD_PASSWORD }], ["bogus", {}]]) {
    const r = spawnSync("sh", [path.join(repo, "deploy/entrypoint.sh")], { env: { ...base, SERVICE: svc, ...env }, encoding: "utf8" }); assert.notEqual(r.status, 0, `${svc} should refuse ${JSON.stringify(env)}`);
  }
  // 2. web server + generated config
  const web = run("web", { PORT: "18080", PUBLIC_GAME_HOST: "game.example.com", PUBLIC_ACCOUNT_URL: "https://acct.example.com" }); procs.push(web); await sleep(800);
  assert.equal((await get("http://127.0.0.1:18080/healthz")).s, 200);
  const idx = await get("http://127.0.0.1:18080/"); assert.equal(idx.s, 200); assert.match(idx.t, /<script/i);
  const cfg = await get("http://127.0.0.1:18080/config.js"); assert.match(cfg.t, /game\.example\.com/); assert.match(cfg.t, /acct\.example\.com/); assert.equal(cfg.h.get("cache-control"), "no-store");
  assert.equal((await get("http://127.0.0.1:18080/..%2f..%2fetc/passwd")).s >= 400, true); assert.equal((await get("http://127.0.0.1:18080/%00")).s >= 400, true);
  // 3. full stack through the entrypoint
  const acc = run("account", { ...sec, PORT: "17600", ACCOUNT_DB: path.join(tmp, "a.json") }), mas = run("master", { ...sec, PORT_HTTP: "17510", PORT_WS: "17500" }); procs.push(acc, mas); await sleep(1000);
  const cfgFile = path.join(tmp, "regions.json"); fs.writeFileSync(cfgFile, JSON.stringify({ masterUrl: "http://127.0.0.1:17510", publicHost: "localhost", serverEntry: path.join(repo, "server/dist/server/src/main.js"), sandboxDataDir: path.join(tmp, "sbx"), restart: { maxPerWindow: 3, windowMs: 60000, backoffMs: [500] },
    regions: [{ id: "T", instances: [{ id: "t-1", name: "T 1", port: 17020, wssPort: 17021, seed: 1, capacity: 10 }, { id: "sb-1", name: "SB", port: 17030, wssPort: 17031, seed: 2, capacity: 5, mode: "sandbox" }] }] }));
  const reg = run("regions", { ...sec, REGIONS_CONFIG: cfgFile, PORT: "17530", MASTER_URL: "http://127.0.0.1:17510", ACCOUNT_URL: "http://127.0.0.1:17600" }); procs.push(reg);
  const dash = run("dashboard", { ...sec, PORT: "17700", MASTER_URL: "http://127.0.0.1:17510", MASTER_ADMIN_SECRET: sec.ADMIN_SECRET, REGION_URL: "http://127.0.0.1:17530", REGION_ADMIN_SECRET: sec.ADMIN_SECRET, ACCOUNT_URL: "http://127.0.0.1:17600", ACCOUNT_ADMIN_SECRET: sec.ADMIN_SECRET, SANDBOX_HOST: "127.0.0.1" }); procs.push(dash);
  let list = []; for (let i = 0; i < 40 && list.length < 1; i++) { await sleep(500); try { list = JSON.parse((await get("http://127.0.0.1:17510/servers")).t); list = list.servers ?? list; } catch {} }
  assert.ok(list.length >= 1, "game server registered with master via regions manager");
  assert.equal((await get("http://127.0.0.1:17530/instances")).s, 401, "region admin API requires bearer");
  const inst = await get("http://127.0.0.1:17530/instances", { headers: { authorization: "Bearer " + sec.ADMIN_SECRET } }); assert.equal(inst.s, 200);
  assert.equal((await get("http://127.0.0.1:17700/")).s, 200); assert.equal((await get("http://127.0.0.1:17700/api/overview")).s, 401, "dashboard API requires login");
  assert.equal((await get("http://127.0.0.1:17600/health")).s < 500, true);
  console.log("deploy-smoke OK");
} finally { for (const p of procs) p.kill("SIGTERM"); await sleep(2500); spawnSync("pkill", ["-f", "dist/.*main.js"]); }
