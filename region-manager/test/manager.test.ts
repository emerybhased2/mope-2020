import test from "node:test"; import assert from "node:assert/strict"; import { EventEmitter } from "node:events";
import { parseConfig, ConfigError } from "../src/config.js"; import { Manager, type Deps } from "../src/manager.js";

const base = () => ({ serverEntry: "x.js", publicHost: "h.example", regions: [
  { id: "EU", instances: [{ id: "eu-1", port: 7020, capacity: 10 }, { id: "eu-2", port: 7030, seed: 5 }] }, { id: "US", instances: [{ id: "us-1", port: 7040 }] }] });

test("config: valid parses with defaults", () => { const c = parseConfig(base()); assert.equal(c.regions.length, 2); assert.equal(c.regions[0].instances[1].capacity, 50); assert.equal(c.restart.maxPerWindow, 5); });
test("config: rejects duplicates and bad values", () => {
  const dupId = base(); dupId.regions[1].instances[0].id = "eu-1"; assert.throws(() => parseConfig(dupId), ConfigError);
  const dupPort = base(); dupPort.regions[1].instances[0].port = 7020; assert.throws(() => parseConfig(dupPort), ConfigError);
  const cap = base(); (cap.regions[0].instances[0] as any).capacity = 0; assert.throws(() => parseConfig(cap), ConfigError);
  assert.throws(() => parseConfig({ ...base(), regions: [] }), ConfigError); assert.throws(() => parseConfig(null), ConfigError);
});

class Fake extends EventEmitter { pid = 100 + Math.floor(Math.random() * 1e4); killed: string[] = []; autoExit = true;
  kill(sig: string) { this.killed.push(sig); if (this.autoExit || sig === "SIGKILL") queueMicrotask(() => this.emit("exit", null, sig)); return true; } }
function rig(extra: Partial<Deps> = {}) {
  let t = 0; const timers: { at: number; f: () => void; id: number }[] = []; let n = 0; const spawned: { env: NodeJS.ProcessEnv; child: Fake }[] = [];
  const d: Deps = { spawn: (_c, _a, env) => { const child = new Fake(); spawned.push({ env, child }); queueMicrotask(() => child.emit("spawn")); return child as any; },
    setTimeout: (f, ms) => { const id = ++n; timers.push({ at: t + ms, f, id }); return id as any; }, clearTimeout: id => { const k = timers.findIndex(x => x.id === (id as any)); if (k >= 0) timers.splice(k, 1); },
    now: () => t, master: null, log: () => {}, ...extra };
  const advance = (ms: number) => { t += ms; for (;;) { const k = timers.findIndex(x => x.at <= t); if (k < 0) break; timers.splice(k, 1)[0].f(); } };
  return { d, spawned, advance, tick: () => new Promise(r => setImmediate(r)) };
}

test("start passes isolated env per instance and reaches running", async () => {
  const r = rig(); const m = new Manager(parseConfig(base()), r.d, "ms"); m.start("eu-1"); m.start("us-1"); await r.tick();
  assert.equal(m.get("eu-1").state, "running"); assert.equal(r.spawned.length, 2);
  const e = r.spawned[0].env; assert.equal(e.PORT, "7020"); assert.equal(e.MAX_PLAYERS, "10"); assert.equal(e.SERVER_REGION, "EU"); assert.equal(e.SERVER_ID, "eu-1"); assert.equal(r.spawned[1].env.SERVER_REGION, "US");
  m.start("eu-1"); assert.equal(r.spawned.length, 2, "start is idempotent");
});
test("crash -> restart with backoff; crash loop -> failed", async () => {
  const r = rig(); const cfg = parseConfig({ ...base(), restart: { maxPerWindow: 2, windowMs: 60000, backoffMs: [100, 200] } }); const m = new Manager(cfg, r.d); m.start("eu-1"); await r.tick();
  r.spawned[0].child.emit("exit", 1, null); assert.equal(m.get("eu-1").state, "crashed"); r.advance(99); assert.equal(r.spawned.length, 1); r.advance(1); await r.tick();
  assert.equal(r.spawned.length, 2); assert.equal(m.get("eu-1").state, "running"); assert.equal(m.get("eu-1").restarts, 1);
  r.spawned[1].child.emit("exit", 1, null); r.advance(200); await r.tick(); assert.equal(r.spawned.length, 3);
  r.spawned[2].child.emit("exit", 1, null); assert.equal(m.get("eu-1").state, "failed"); r.advance(10000); assert.equal(r.spawned.length, 3);
  m.start("eu-1"); assert.equal(r.spawned.length, 4, "manual start recovers a failed instance");
});
test("stop is final: no restart; instances independent", async () => {
  const r = rig(); const m = new Manager(parseConfig(base()), r.d); m.startAll(); await r.tick();
  await m.stop("eu-1", { graceful: false }); assert.equal(m.get("eu-1").state, "stopped"); assert.deepEqual(r.spawned[0].child.killed, ["SIGTERM"]);
  r.advance(60000); assert.equal(r.spawned.length, 3); assert.equal(m.get("eu-2").state, "running"); assert.equal(m.get("us-1").state, "running");
});
test("SIGKILL after kill timeout when child ignores SIGTERM", async () => {
  const r = rig(); const m = new Manager(parseConfig(base()), r.d); m.start("eu-1"); await r.tick(); r.spawned[0].child.autoExit = false;
  const p = m.stop("eu-1", { graceful: false }); await r.tick(); r.advance(5000); await p; assert.deepEqual(r.spawned[0].child.killed, ["SIGTERM", "SIGKILL"]); assert.equal(m.get("eu-1").state, "stopped");
});
test("graceful stop drains at master and waits for players to leave", async () => {
  const calls: string[] = []; let players = 2;
  const r = rig({ master: { drain: async (id, on) => { calls.push(`drain:${id}:${on}`); }, players: async () => players, registered: async () => true } });
  const m = new Manager(parseConfig(base()), r.d); m.start("eu-1"); await r.tick();
  const p = m.stop("eu-1"); await r.tick(); assert.equal(m.get("eu-1").state, "draining"); assert.deepEqual(r.spawned[0].child.killed, []);
  players = 0; r.advance(1000); await r.tick(); await r.tick(); await p; assert.deepEqual(calls, ["drain:eu-1:true"]); assert.deepEqual(r.spawned[0].child.killed, ["SIGTERM"]);
});
test("graceful stop gives up waiting at drainTimeout", async () => {
  const r = rig({ master: { drain: async () => {}, players: async () => 3, registered: async () => true } });
  const m = new Manager(parseConfig({ ...base(), drainTimeoutMs: 3000 }), r.d); m.start("eu-1"); await r.tick(); const p = m.stop("eu-1");
  for (let i = 0; i < 5; i++) { await r.tick(); r.advance(1000); await r.tick(); } await p; assert.deepEqual(r.spawned[0].child.killed, ["SIGTERM"]);
});
test("add/remove at runtime validate uniqueness", async () => {
  const r = rig(); const m = new Manager(parseConfig(base()), r.d);
  assert.throws(() => m.add("EU", { id: "n", port: 7020 }), ConfigError); m.add("EU", { id: "eu-3", port: 7050 }); m.start("eu-3"); await r.tick();
  assert.throws(() => m.remove("eu-3"), ConfigError); await m.stop("eu-3", { graceful: false }); m.remove("eu-3"); m.add("EU", { id: "eu-3", port: 7050 });
});
test("sandbox instances: mode/controlPort validated; env carries MODE, CONTROL_PORT, SANDBOX_SECRET", async () => {
  const c = base() as any; c.regions[1].instances.push({ id: "sb-1", port: 7060, mode: "sandbox", controlPort: 7160 });
  const r = rig(); const m = new Manager(parseConfig(c), r.d, "ms", "sbs"); m.start("sb-1"); m.start("us-1"); await r.tick();
  const e = r.spawned[0].env; assert.equal(e.MODE, "sandbox"); assert.equal(e.CONTROL_PORT, "7160"); assert.equal(e.SANDBOX_SECRET, "sbs"); assert.equal(e.SANDBOX_DATA, "./sandbox-data/sb-1");
  assert.equal(r.spawned[1].env.MODE, "normal"); assert.equal(r.spawned[1].env.SANDBOX_SECRET, undefined);
  const bad = base() as any; bad.regions[0].instances[0].controlPort = 9000; assert.throws(() => parseConfig(bad), ConfigError);
  const bad2 = base() as any; bad2.regions[0].instances[0].mode = "creative"; assert.throws(() => parseConfig(bad2), ConfigError);
  const bad3 = base() as any; bad3.regions[0].instances.push({ id: "s", port: 7070, mode: "sandbox", controlPort: 7020 }); assert.throws(() => parseConfig(bad3), ConfigError);
});

test("config: shipped regions.example.json is valid (five 2018-client region ids)", async () => {
  const { readFileSync } = await import("node:fs");
  const c = parseConfig(JSON.parse(readFileSync(new URL("../../regions.example.json", import.meta.url), "utf8")));
  assert.deepEqual(c.regions.map(r => r.id), ["USA-East", "USA-West", "Brazil/ USA-South", "Europe", "Asia/Australia"]);
});
