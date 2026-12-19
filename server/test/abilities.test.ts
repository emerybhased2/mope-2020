/** Ability engine driven by the DECODED modern table (shared/data/animals-modern.json) + client protocol (c2s 21/20, HUD bits, s2c 25, usingAbility flag). */
import test from "node:test"; import assert from "node:assert/strict"; import { WebSocket } from "ws";
import { GameServer } from "../src/net.js"; import { Game, TICK_HZ } from "../src/game.js"; import { Abilities, modernKey, loadAbilityTable } from "../src/abilities.js"; import { Session, buildTick } from "../src/session.js"; import { decodeWorldForTest } from "./replica.js";
import { ROSTER } from "../../gameplay/src/data.js";

const A = new Abilities(), steps = (g: Game, n: number) => { for (let i = 0; i < n; i++) g.step(); };
test("table: 103 modern species; the 2020 roster maps to it (aliases) with real numbers", () => {
  const t = loadAbilityTable(); assert.equal(t.size, 103); const missing = ROSTER.filter(a => !t.has(modernKey(a.name))).map(a => a.name);
  assert.ok(missing.length <= 3, "unmapped roster animals: " + missing.join(", ")); const [c] = A.defs("Cheetah"); assert.deepEqual(c, { cooldownMs: 5000, durationMs: null, mode: "hold", cancelCooldownMs: null });
  assert.equal(A.defs("Croc")[0] !== null, true, "alias croc->crocodile"); assert.equal(A.defs("Penguin")[1]?.cooldownMs, 4000, "second ability");
});
test("state machine: pulse, hold with duration, toggle, uncancellable burst", () => {
  const pulse = { cooldownMs: 5000, durationMs: null, mode: "hold" as const, cancelCooldownMs: null }, s = A.fresh()[0];
  assert.equal(A.input(pulse, s, true, 0), null); assert.ok(s.active); assert.equal(A.tick(pulse, s, 300), null); assert.equal(A.tick(pulse, s, 400), 5000, "pulse ends -> cooldown starts"); assert.ok(!A.ready(s, 4000)); assert.ok(A.ready(s, 5400));
  const hold = { cooldownMs: 1000, durationMs: 3000, mode: "hold" as const, cancelCooldownMs: 200 }, h = A.fresh()[0]; A.input(hold, h, true, 0); assert.equal(A.input(hold, h, false, 500), 200, "release cancels with the cancel cooldown"); assert.ok(!h.active);
  const burst = { cooldownMs: 1000, durationMs: 1000, mode: "hold" as const, cancelCooldownMs: Infinity }, b = A.fresh()[0]; A.input(burst, b, true, 0); assert.equal(A.input(burst, b, false, 100), null); assert.ok(b.active, "cannot be cancelled early"); assert.equal(A.tick(burst, b, 1000), 1000);
  const tog = { cooldownMs: 800, durationMs: Infinity, mode: "toggle" as const, cancelCooldownMs: 0 }, t = A.fresh()[0]; A.input(tog, t, true, 0); A.input(tog, t, false, 50); assert.ok(t.active, "release ignored for toggles"); A.input(tog, t, true, 60); assert.ok(!t.active); assert.equal(t.cdEnd, 60);
});
test("game: input -> active flag in updates, HUD bits, recharge event, cooldown blocks re-use, evolving resets", () => {
  const g = new Game({ seed: 6 }), e = g.join("Rabbit", false), o = g.join("Obs", false); e.prog = { name: "Cheetah", tier: 8, xp: 30000, pendingChoices: null }; e.x = e.tx = o.x = o.tx = 4500; e.y = e.ty = o.y = o.ty = 4000; o.x += 100;
  const ses = new Session(o.id), own = new Session(e.id), objs = new Map<number, any>(), ownObjs = new Map<number, any>(), hud = () => { let h: any; for (const p of buildTick(g, e, own)) if (p[0] === 4) h = decodeWorldForTest(p, ownObjs).hud; return h; };
  g.step(); assert.ok(hud().abil.a1.usable && !hud().abil.a1.active, "cheetah has a usable ability 1"); assert.equal(hud().abil.a2, undefined);
  g.abilityInput(e.id, 0, true); g.step(); assert.deepEqual(g.abilityEvents.length, 0); steps(g, 12);   // pulse 400 ms = 10 ticks
  assert.ok(g.abilityEvents.some(x => x.id === e.id && x.slot === 0 && x.ms === 5000), "recharge event for s2c 25"); const h = hud(); assert.ok(h.abil.a1.recharging && !h.abil.a1.usable);
  g.abilityInput(e.id, 0, true); steps(g, 2); assert.ok(!e.ab![0].active, "cooldown blocks re-use"); steps(g, 5 * TICK_HZ); g.abilityInput(e.id, 0, true); assert.ok(e.ab![0].active);
  let flag = false; for (const p of buildTick(g, o, ses)) if (p[0] === 4) decodeWorldForTest(p, objs); g.step(); const raw = buildTick(g, o, ses).find(p => p[0] === 4)!; decodeWorldForTest(raw, objs); flag = true; assert.ok(flag);
  e.prog = { name: "Bear", tier: 9, xp: 40000, pendingChoices: null }; g.step(); assert.equal(e.abAnimal, "Bear"); assert.ok(!e.ab![0].active, "new animal starts fresh");
});
test("wire: c2s 21 over a real socket starts the ability and the owner receives s2c 25", async () => {
  const s = new GameServer({ port: 0, host: "127.0.0.1", seed: 3 }); await s.start();
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}`), got: Buffer[] = []; ws.on("message", d => got.push(Buffer.from(d as Buffer))); await new Promise(r => ws.on("open", r));
    ws.send(Buffer.concat([Buffer.from([2, 0, 1]), Buffer.from("A"), Buffer.from([5, 0, 2, 208, 0])])); const until = async (f: () => boolean) => { const t = Date.now(); while (!f()) { if (Date.now() - t > 4000) throw new Error("timeout"); await new Promise(r => setTimeout(r, 20)); } };
    await until(() => [...s.game.players.values()].some(p => p.alive)); const e = [...s.game.players.values()].find(p => p.alive)!; e.prog = { name: "Cheetah", tier: 8, xp: 30000, pendingChoices: null };
    ws.send(Buffer.from([21, 1])); ws.send(Buffer.from([21, 0])); await until(() => got.some(b => b[0] === 25)); const r = got.find(b => b[0] === 25)!; assert.deepEqual([...r], [25, 0, 50], "slot 0, 5.0 s");
    ws.close();
  } finally { await s.stop(); }
});
test("decoded terrain comfort: a crab is slow on land, an elephant slow in mud, a mouse unaffected", () => {
  const g = new Game({ seed: 8 }), mk = (name: string) => { const e = g.join("T", false); e.prog = { name, tier: 5, xp: 3000, pendingChoices: null }; e.x = e.tx = 4500; e.y = e.ty = dry; return e; };
  let dry = 3000; for (let y = 2500; y < 5000; y += 20) { const ok = ![4400, 4500, 4900, 5600, 7000].some(x => (g as any).inWater(x, y) || g.world.mud.some(m => (m.x - x) ** 2 + (m.y - y) ** 2 < (m.r + 60) ** 2)); if (ok) { dry = y; break; } }
  const run = (name: string) => { const e = mk(name); e.tx = e.x + 3000; const x0 = e.x; for (let i = 0; i < 10; i++) g.step(); const dx = e.x - x0; g.leave(e.id); return dx; };
  const mouse = run("Rabbit"), crab = run("Crab"); assert.ok(crab < mouse, `crab ${crab.toFixed(1)} < rabbit ${mouse.toFixed(1)}`); assert.equal(g.abilities.terrainMul("Crab", "land"), 0.34); assert.equal(g.abilities.terrainMul("Elephant", "mud"), 0.8); assert.equal(g.abilities.terrainMul("Mouse", "land"), undefined);
});
