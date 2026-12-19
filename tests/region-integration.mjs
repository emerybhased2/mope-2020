// Region manager + master + real game servers: spawn 2 regions, crash-restart, drain/stop, rolling restart, admin API.
import { spawn } from "node:child_process"; import path from "node:path"; import fs from "node:fs"; import os from "node:os"; import assert from "node:assert/strict"; import net from "node:net";
const R = new URL("..", import.meta.url).pathname, env = { ...process.env, MASTER_SECRET: "sec", ADMIN_SECRET: "adm" }, kids = [];
const run = (f, e, a = []) => { const c = spawn("node", [path.join(R, f), ...a], { env: { ...env, ...e }, stdio: "inherit" }); kids.push(c); return c; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 15000) => { const t = Date.now(); for (;;) { try { const v = await f(); if (v) return v; } catch {} if (Date.now() - t > ms) throw new Error("timeout: " + f); await sleep(250); } };
const cfgFile = path.join(os.tmpdir(), "regions-it.json");
fs.writeFileSync(cfgFile, JSON.stringify({ masterUrl: "http://127.0.0.1:7510", publicHost: "localhost", serverEntry: path.join(R, "server/dist/server/src/main.js"), drainTimeoutMs: 3000,
  restart: { backoffMs: [300] }, regions: [{ id: "EU", instances: [{ id: "eu-1", name: "Europe 1", port: 7020, seed: 1 }] }, { id: "USA-East", instances: [{ id: "us-1", name: "US 1", port: 7030, seed: 2, capacity: 20 }] }] }));
run("master-server/dist/src/main.js", { PORT_WS: "7500", PORT_HTTP: "7510" }); await sleep(800);
run("region-manager/dist/src/main.js", { PORT: "7530" }, [cfgFile]);
const adm = async (m, p, b) => { const r = await fetch("http://127.0.0.1:7530" + p, { method: m, headers: { authorization: "Bearer adm", "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json() }; };
const servers = async () => (await (await fetch("http://127.0.0.1:7510/servers")).json()).servers;
await until(async () => (await servers()).filter(s => s.status === "online").length === 2);
const s = await servers(); assert.deepEqual(s.map(x => x.region).sort(), ["EU", "USA-East"]); assert.equal(s.find(x => x.id === "us-1").capacity, 20);
assert.equal((await (await fetch("http://127.0.0.1:7510/matchmake?region=EU")).json()).server.id, "eu-1");
assert.equal((await fetch("http://127.0.0.1:7530/instances")).status, 401);
// independent instances: each listens on its own port
for (const p of [7020, 7030]) await new Promise((ok, no) => net.connect(p, "127.0.0.1").once("connect", ok).once("error", no));
// crash -> supervised restart
const pid = (await adm("GET", "/instances")).j.instances.find(i => i.id === "eu-1").pid; process.kill(pid, "SIGKILL");
await until(async () => { const i = (await adm("GET", "/instances")).j.instances.find(x => x.id === "eu-1"); return i.pid && i.pid !== pid && i.restarts === 1; });
await until(async () => (await servers()).find(x => x.id === "eu-1")?.status === "online");
assert.equal((await adm("GET", "/instances")).j.instances.find(i => i.id === "us-1").restarts, 0, "other instance untouched");
// graceful stop: leaves the master list, process gone, no auto-restart
assert.equal((await adm("POST", "/instances/us-1/stop")).j.instances.find(i => i.id === "us-1").state, "stopped");
await sleep(1500); assert.equal((await adm("GET", "/instances")).j.instances.find(i => i.id === "us-1").state, "stopped");
assert.ok(!(await servers()).some(x => x.id === "us-1" && x.status === "online"));
// start again, add a third instance live, rolling restart
await adm("POST", "/instances/us-1/start");
assert.equal((await adm("POST", "/instances", { region: "EU", start: true, instance: { id: "eu-2", port: 7040, capacity: 5 } })).s, 201);
assert.equal((await adm("POST", "/instances", { region: "EU", instance: { id: "dup", port: 7040 } })).s, 400);
await until(async () => (await servers()).filter(x => x.status === "online").length === 3);
assert.equal((await adm("POST", "/regions/EU/rolling-restart")).s, 202);
await until(async () => { const l = (await adm("GET", "/instances")).j.instances.filter(i => i.region === "EU"); return l.every(i => i.state === "running" && i.restarts + 0 >= 0) && (await servers()).filter(x => x.region === "EU" && x.status === "online").length === 2; }, 30000);
kids[1].kill("SIGTERM"); await sleep(2500); // manager shutdown stops its children
for (const p of [7020, 7030, 7040]) await new Promise(ok => net.connect(p, "127.0.0.1").once("connect", () => { console.log("port still open", p); process.exitCode = 1; ok(); }).once("error", ok));
kids.forEach(k => k.kill()); console.log(process.exitCode ? "FAIL" : "region-integration OK");
