/** Task 18: multi-client replication consistency, collisions, spawn/despawn hysteresis, send-rate gating. */
import test from "node:test"; import assert from "node:assert/strict";
import { Game, PHYS, radiusOf } from "../src/game.js"; import { Session, buildTick, VIEW_RADIUS, VIEW_HYSTERESIS } from "../src/session.js";
import { OTYPE } from "../src/wire.js";

// minimal replica: tracks the set of ids and positions the client would hold, from the world-update packets (same parser layout as sync.test.ts)
import { decodeWorldForTest } from "./replica.js";

const mk = (seed = 4) => { const g = new Game({ seed }); const mkp = (n: string, x: number, y: number) => { const e = g.join(n, false); e.x = e.tx = x; e.y = e.ty = y; return { e, s: new Session(e.id), objs: new Map<number, any>() }; }; return { g, mkp }; };
const pump = (g: Game, c: { e: any; s: Session; objs: Map<number, any> }) => { for (const p of buildTick(g, c.e, c.s)) if (p[0] === 4) decodeWorldForTest(p, c.objs); };

test("two clients: each replica converges to the server's positions for every visible animal", () => {
  const { g, mkp } = mk(); const a = mkp("A", 4500, 4000), b = mkp("B", 4900, 4000); a.e.tx = 5600; b.e.tx = 3000;
  for (let i = 0; i < 80; i++) { g.step(); if (i % 4 === 0) { pump(g, a); pump(g, b); } }
  pump(g, a); pump(g, b);
  for (const [c, other] of [[a, b], [b, a]] as const) { const o = c.objs.get(other.e.id); assert.ok(o, "other player replicated"); assert.ok(Math.hypot(o.x - other.e.x, o.y - other.e.y) < 1, "position matches server"); assert.equal(o.name, other.e.name); }
});
test("despawn: leaving view removes the object from the replica; despawn when player dies; no ghosts", () => {
  const { g, mkp } = mk(); const a = mkp("A", 4500, 4000), b = mkp("B", 4800, 4000); g.step(); pump(g, a); assert.ok(a.objs.has(b.e.id));
  b.e.alive = false; g.step(); pump(g, a); assert.ok(!a.objs.has(b.e.id), "dead player removed");
  g.leave(b.e.id); g.step(); pump(g, a); for (const o of a.objs.values()) if (o.otype === OTYPE.animal) assert.ok([...g.players.keys()].includes(o.id) || o.id >= 1_000_000_000, "no ghost players");
});
test("view hysteresis: object entering at R, staying visible until 1.15R", () => {
  const { g, mkp } = mk(); const a = mkp("A", 2000, 2000), b = mkp("B", 2000 + VIEW_RADIUS + 50, 2000);
  g.step(); pump(g, a); assert.ok(!a.objs.has(b.e.id), "outside R: not sent");
  b.e.x = b.e.tx = 2000 + VIEW_RADIUS - 10; g.step(); pump(g, a); assert.ok(a.objs.has(b.e.id), "inside R: spawned");
  b.e.x = b.e.tx = 2000 + VIEW_RADIUS * 1.1; g.step(); pump(g, a); assert.ok(a.objs.has(b.e.id), "between R and 1.15R: stays (no flicker)");
  b.e.x = b.e.tx = 2000 + VIEW_RADIUS * (VIEW_HYSTERESIS + 0.05); g.step(); pump(g, a); assert.ok(!a.objs.has(b.e.id), "beyond 1.15R: despawned");
});
test("collision: peers are pushed apart, never overlap beyond the body-overlap limit", () => {
  const { g, mkp } = mk(); const a = mkp("A", 4500, 4000), b = mkp("B", 4505, 4000); a.e.tx = a.e.x; b.e.tx = b.e.x;
  for (let i = 0; i < 3; i++) g.step(); const d = Math.hypot(a.e.x - b.e.x, a.e.y - b.e.y), min = 2 * radiusOf(1) * PHYS.bodyOverlap; assert.ok(d >= min - 0.01, `d=${d} min=${min}`);
});
test("collision: prey/predator pairs do not push (predator eats instead)", () => {
  const { g, mkp } = mk(); const a = mkp("A", 4500, 4000), b = mkp("B", 4500, 4000); a.e.prog = { name: "Dragon", tier: 15, xp: 1_200_000, pendingChoices: null }; b.e.prog = { name: "Elephant", tier: 14, xp: 900_000, pendingChoices: null }; a.e.invulnUntilTick = b.e.invulnUntilTick = 0;
  g.step(); assert.equal(b.e.alive, false);
});
test("collision: hills are solid, mud slows", () => {
  const { g, mkp } = mk(); const h = g.world.hills[0]; const a = mkp("A", h.x + 5, h.y); a.e.tx = h.x; a.e.ty = h.y; for (let i = 0; i < 20; i++) g.step();
  assert.ok(Math.hypot(a.e.x - h.x, a.e.y - h.y) >= h.r - 0.01, `pushed out of the hill ${a.e.x} ${a.e.y} ${a.e.alive} ${h.x} ${h.y} ${h.r}`);
  const m = g.world.mud[0]; const p = mkp("P", m.x, m.y), q = mkp("Q", m.x + m.r + 400, m.y); g.world.hills.length = 0;
  p.e.tx = m.x + 20; p.e.ty = m.y; q.e.tx = q.e.x + 20; q.e.ty = q.e.y; // both move toward a point 20 away
  const p0 = p.e.x, q0 = q.e.x; g.step(); assert.ok(p.e.x - p0 < q.e.x - q0 + 1e-9 || Math.abs(p.e.x - p0) < Math.abs(q.e.x - q0), "slower in mud");
});
test("send-rate gating: world updates only every netEvery ticks, but the replica never lags more than that", async () => {
  const { GameServer } = await import("../src/net.js"); const s = new GameServer({ port: 0, host: "127.0.0.1", seed: 3, netEvery: 4 }); await s.start();
  try {
    const { WebSocket } = await import("ws"); const ws = new WebSocket("ws://127.0.0.1:" + s.port); ws.binaryType = "nodebuffer"; const got: number[] = []; ws.on("message", (d: Buffer) => { if (d[0] === 4) got.push(s.game.tick); });
    await new Promise(r => ws.on("open", r)); ws.send(Buffer.from([2, 0, 0, 5, 0, 2, 208, 1])); await new Promise(r => setTimeout(r, 1200)); ws.close();
    assert.ok(got.length > 4, "received updates"); const gaps = got.slice(2).map((t, i) => t - got[i + 1]); assert.ok(gaps.every(x => x >= 2 && x <= 8), "gaps in ticks: " + gaps.join(","));
    assert.ok(got.length < 1200 / 40 * 0.6, `rate reduced vs 25 Hz: ${got.length}`);
  } finally { await s.stop(); }
});
