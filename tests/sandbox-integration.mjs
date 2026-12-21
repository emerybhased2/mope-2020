// Sandbox mode end-to-end: manager spawns a normal + a sandbox instance, master separates them, control API changes live rules of the same engine.
import { spawn } from "node:child_process"; import path from "node:path"; import fs from "node:fs"; import os from "node:os"; import assert from "node:assert/strict"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url), WebSocket = require("./../server/node_modules/ws");
const R = new URL("..", import.meta.url).pathname, env = { ...process.env, MASTER_SECRET: "sec", ADMIN_SECRET: "adm", SANDBOX_SECRET: "sbx" }, kids = [];
const run = (f, e, a = []) => { const c = spawn("node", [path.join(R, f), ...a], { env: { ...env, ...e }, stdio: "inherit" }); kids.push(c); return c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 15000) => { const t = Date.now(); for (;;) { try { const v = await f(); if (v) return v; } catch {} if (Date.now() - t > ms) throw new Error("timeout " + f); await sleep(250); } };
const cfg = path.join(os.tmpdir(), "sandbox-it.json");
fs.writeFileSync(cfg, JSON.stringify({ masterUrl: "http://127.0.0.1:7510", publicHost: "localhost", serverEntry: path.join(R, "server/dist/server/src/main.js"),
  regions: [{ id: "EU", instances: [{ id: "eu-1", port: 7020 }, { id: "sb-1", name: "Sandbox", port: 7030, mode: "sandbox", controlPort: 7130, seed: 3 }] }] }));
run("master-server/dist/src/main.js", { PORT_WS: "7500", PORT_HTTP: "7510" }); await sleep(800); run("region-manager/dist/src/main.js", { PORT: "7530" }, [cfg]);
const mm = async q => (await (await fetch("http://127.0.0.1:7510/matchmake" + q)).json()).server?.id;
await until(async () => (await (await fetch("http://127.0.0.1:7510/servers")).json()).servers.filter(s => s.status === "online").length === 2);
assert.equal(await mm("?region=EU"), "eu-1"); assert.equal(await mm("?region=EU&mode=sandbox"), "sb-1");
const ctl = (m, p, b, t = "sbx") => fetch("http://127.0.0.1:7130" + p, { method: m, headers: { authorization: "Bearer " + t, "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
assert.equal((await ctl("GET", "/status", null, "bad")).status, 401);
await assert.rejects(fetch("http://127.0.0.1:7120/status"), "normal instance has no control port");
let ws = new WebSocket("ws://127.0.0.1:7030"); await new Promise(r => ws.on("open", r));
ws.send(Buffer.concat([Buffer.from([2, 0, 4]), Buffer.from("Mope"), Buffer.from([5, 0, 2, 208, 0])])); // press Play
const st = async () => (await ctl("GET", "/status")).json();
const me = async () => (await st()).players.find(p => p.alive);
await until(me); const p0 = await me(); ws.send(Buffer.from([5, 0x23, 0x28, 0x0f, 0xa0, 0, 0])); await until(async () => Math.abs((await me()).x - p0.x) > 20);
await ctl("POST", "/pause"); await sleep(200); const a = await me(); await sleep(600); const b = await me(); assert.equal(a.x, b.x, "paused world does not move"); assert.equal((await st()).rules.paused, true);
await ctl("POST", "/resume"); await until(async () => (await me()).x !== b.x);
// Task 20: animals over the control API, visible to the live player
const list = (await (await ctl("GET", "/animals")).json()).animals; assert.ok(list.some(a => a.name === "Mouse" && a.xpToEvolve === 150));
const me0 = await me(); const sp = await (await ctl("POST", "/spawn", { animal: "Rabbit", count: 3, near: me0.id, behavior: "idle" })).json(); assert.equal(sp.spawned.length, 3);
assert.equal((await ctl("POST", "/spawn", { animal: "Nope" })).status, 400);
assert.equal((await st()).players.filter(p => p.bot && p.animal === "Rabbit").length, 3);
assert.equal((await (await ctl("POST", "/animal/select", { id: me0.id, animal: "Rabbit" })).json()).tier, 2); assert.equal((await me()).animal, "Rabbit");
assert.equal((await ctl("POST", "/animal/evolve", { id: me0.id })).status, 200); assert.equal((await ctl("POST", "/animal-config", { animal: "Mouse", speedMul: 2 })).status, 200);
assert.deepEqual(await (await ctl("POST", "/despawn", { all: true })).json(), { removed: 3 });

// Task 23: settings document, presets, persistence across a managed restart
const sg = await (await ctl("GET", "/settings")).json(); assert.equal(sg.abilities.length, 37); assert.equal(sg.settings.server.maxPlayers, 50);
assert.equal((await ctl("POST", "/settings", { rules: { xpMultiplier: 1.5 }, gameplay: { viewRadius: 1500 }, server: { maxPlayers: 12 } })).status, 200);
assert.equal((await ctl("POST", "/settings", { rules: { bogus: 1 } })).status, 400); assert.equal((await (await ctl("GET", "/settings")).json()).settings.gameplay.viewRadius, 1500);
assert.equal((await ctl("POST", "/settings/presets/save", { name: "it" })).status, 201); assert.deepEqual((await (await ctl("GET", "/settings/presets")).json()).presets, ["it"]);
const adm = (m, p) => fetch("http://127.0.0.1:7530" + p, { method: m, headers: { authorization: "Bearer adm", "content-type": "application/json" }, body: m === "POST" ? "{}" : undefined });
assert.equal((await adm("POST", "/instances/sb-1/restart")).status, 200); await until(async () => (await ctl("GET", "/settings")).status === 200, 15000);
assert.equal((await (await ctl("GET", "/settings")).json()).settings.server.maxPlayers, 12, "settings restored after restart");
assert.equal((await ctl("POST", "/settings/presets/delete", { name: "it" })).status, 200); await ctl("POST", "/settings/reset");
ws = new WebSocket("ws://127.0.0.1:7030"); await new Promise(r => ws.on("open", r)); ws.send(Buffer.concat([Buffer.from([2, 0, 4]), Buffer.from("Mope"), Buffer.from([5, 0, 2, 208, 0])])); await until(me);
// Task 22: player administration on the live WebSocket player
const got = []; ws.on("message", d => got.push(Buffer.from(d))); const pid = (await me()).id;
assert.equal((await (await ctl("POST", "/command", { line: `xp ${pid} =149` })).json()).result.xp, 149);
assert.deepEqual((await (await ctl("POST", "/player/teleport", { id: pid, x: 3000, y: 2500 })).json()), { id: pid, x: 3000, y: 2500 }); await sleep(300); assert.ok(Math.abs((await me()).x - 3000) < 5, "stays where teleported");
assert.equal((await (await ctl("POST", "/player/god", { id: pid, on: true })).json()).god, true); assert.equal((await ctl("POST", "/player/god", { id: pid, on: "x" })).status, 400);
assert.equal((await ctl("POST", "/player/kill", { id: pid })).status, 200); await until(() => got.some(b => b[0] === 14), 3000);
assert.equal((await (await ctl("POST", "/player/revive", { id: pid })).json()).alive, true);
assert.ok((await (await ctl("GET", "/audit")).json()).audit.length >= 5); assert.equal((await ctl("POST", "/command", { line: "bogus 1" })).status, 400);
// Task 21: world administration over HTTP
const wi = await (await ctl("GET", "/world")).json(); assert.equal(wi.config.width, 14000); assert.ok(wi.food.total > 1000);
assert.equal((await ctl("POST", "/environment", { foodRespawnSeconds: 5, mudSpeed: 0.4 })).status, 200); assert.equal((await ctl("POST", "/environment", { bogus: 1 })).status, 400);
assert.equal((await (await ctl("POST", "/food/spawn", { type: "banana", count: 5, x: 4500, y: 4000 })).json()).spawned, 5);
assert.equal((await (await ctl("POST", "/biome/food", { biome: "arctic", multiplier: 0 })).json()).multiplier, 0); assert.equal(Object.keys((await (await ctl("GET", "/world")).json()).food.byBiome).includes("arctic"), false);
assert.equal((await ctl("POST", "/player/kick", { id: pid })).status, 200); await new Promise(r => ws.on("close", r)); await sleep(100);
const ws2 = new WebSocket("ws://127.0.0.1:7030"); await new Promise(r => ws2.on("open", r));
assert.equal((await ctl("POST", "/world/generate", { width: 6000, height: 5000, seed: 21, desert: false })).status, 200); await new Promise(r => ws2.on("close", r));
const w2 = await (await ctl("GET", "/world")).json(); assert.deepEqual([w2.config.width, w2.config.height, w2.config.seed, w2.config.desert], [6000, 5000, 21, false]); assert.equal(w2.environment.mudSpeed, 0.4);
assert.equal((await ctl("POST", "/reset", { seed: 11 })).status, 200); await sleep(100); await new Promise(r => setTimeout(r, 50)); assert.equal((await st()).seed, 11); new Promise(r => ws.on("close", r)); assert.equal((await st()).seed, 11);
kids.forEach(k => k.kill("SIGTERM")); await sleep(1500); kids.forEach(k => k.kill()); console.log("sandbox-integration OK");
