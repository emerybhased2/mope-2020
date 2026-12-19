/** Task 19: sandbox mode runs the SAME engine; rules + control API. */
import test from "node:test"; import assert from "node:assert/strict"; import { WebSocket } from "ws";
import { Game } from "../src/game.js"; import { GameServer } from "../src/net.js"; import { Sandbox, SandboxError } from "../src/sandbox.js"; import { createControl } from "../src/control.js";

test("sandbox refuses to attach to a normal-mode server", () => {
  const s = new GameServer({ port: 0, seed: 1 }); assert.throws(() => new Sandbox(s), (e: any) => e instanceof SandboxError && e.status === 403);
});
test("same engine: a sandbox Game with default rules is tick-for-tick identical to a normal Game", () => {
  const a = new Game({ seed: 9 }, "normal"), b = new Game({ seed: 9 }, "sandbox"), ea = a.join("X", false), eb = b.join("X", false); ea.tx = eb.tx = ea.x + 700; ea.ty = eb.ty = ea.y - 300;
  for (let i = 0; i < 100; i++) { a.step(); b.step(); } assert.equal(ea.x, eb.x); assert.equal(ea.y, eb.y); assert.equal(ea.prog.xp, eb.prog.xp); assert.equal(a.food.size, b.food.size);
});
test("rules: pause freezes the simulation, xpMultiplier scales gains, peaceful/invulnerable stop predation", () => {
  const s = new GameServer({ port: 0, seed: 2, mode: "sandbox" }), sb = new Sandbox(s), g = s.game, e = g.join("P", false); e.tx = e.x + 500;
  sb.setRules({ paused: true }); const x = e.x; g.step(); g.step(); assert.equal(e.x, x, "paused: no movement"); sb.setRules({ paused: false });
  const before = e.prog.xp; (g as any).award(e, 10); assert.equal(e.prog.xp - before, 10); sb.setRules({ xpMultiplier: 3 }); const b2 = e.prog.xp; (g as any).award(e, 10); assert.equal(e.prog.xp - b2, 30);
  const big = g.join("Big", false), small = g.join("Small", false);
  for (const r of [{ peaceful: true }, { invulnerable: true }]) {
    sb.resetRules(); sb.setRules(r); big.prog = { name: "Dragon", tier: 15, xp: 1_200_000, pendingChoices: null }; small.prog = { name: "Elephant", tier: 14, xp: 900_000, pendingChoices: null };
    big.x = big.tx = small.x = small.tx = 4500; big.y = big.ty = small.y = small.ty = 4000; big.invulnUntilTick = small.invulnUntilTick = 0; g.step(); assert.ok(small.alive, JSON.stringify(r));
  }
  sb.resetRules(); g.step(); assert.equal(small.alive, false, "back to normal rules: predation works");
});
test("rule validation", () => {
  const s = new GameServer({ port: 0, mode: "sandbox" }), sb = new Sandbox(s);
  for (const bad of [{ nope: 1 }, { paused: "yes" }, { xpMultiplier: -1 }, { xpMultiplier: NaN }, { xpMultiplier: 5000 }]) assert.throws(() => sb.setRules(bad as any), SandboxError);
  assert.deepEqual(sb.setRules({ xpMultiplier: 2 }), { paused: false, peaceful: false, xpMultiplier: 2, invulnerable: false });
});
test("control API: auth, status, rules, pause/resume, reset kicks clients into a new world", async () => {
  const s = new GameServer({ port: 0, host: "127.0.0.1", seed: 5, mode: "sandbox" }); await s.start(); const c = createControl(s, "sek"); await new Promise<void>(r => c.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(c.address() as any).port}`, call = (m: string, p: string, b?: unknown, tok = "sek") => fetch(base + p, { method: m, headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
  try {
    assert.equal((await call("GET", "/status", undefined, "wrong")).status, 401);
    const st: any = await (await call("GET", "/status")).json(); assert.equal(st.mode, "sandbox"); assert.equal(st.seed, 5);
    assert.equal((await call("POST", "/rules", { peaceful: true })).status, 200); assert.equal(s.game.rules.peaceful, true);
    assert.equal((await call("POST", "/rules", { bogus: 1 })).status, 400); assert.equal((await call("POST", "/pause")).status, 200); assert.equal(s.game.rules.paused, true); await call("POST", "/resume"); assert.equal(s.game.rules.paused, false);
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}`); await new Promise(r => ws.on("open", r)); const closed = new Promise(r => ws.on("close", r)); const old = s.game;
    const r: any = await (await call("POST", "/reset", { seed: 77 })).json(); assert.equal(r.seed, 77); await closed; assert.notEqual(s.game, old); assert.equal(s.game.world.config.seed, 77); assert.equal(s.game.rules.peaceful, true, "rules survive reset");
    assert.equal((await call("POST", "/reset", { seed: 1.5 })).status, 400);
  } finally { c.close(); await s.stop(); }
});
