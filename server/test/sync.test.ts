/** Decodes server packets with a line-by-line port of the 2018 client's readers (R, worldUpd_read*, opcodes 8/10/14/18/24)
 *  and requires every packet to be consumed EXACTLY. This is the check that our encoders match the client's parser. */
import test from "node:test"; import assert from "node:assert/strict";
import { Game } from "../src/game.js"; import { Session, buildTick, broadcastInfo, animalChangedPacket } from "../src/session.js";
import { OTYPE, FOOD_OTYPE, readBitGroup, encodeDeath } from "../src/wire.js";

import { R, decodeWorld, type Seen } from "./replica.js";
test("world update encoder == client parser: first packet, then incremental ticks", () => {
  const g = new Game({ seed: 6 }), e = g.join("Zed", false), s = new Session(e.id), objs = new Map<number, Seen>();
  g.step(); const first = buildTick(g, e, s); const wu = first.find(p => p[0] === 4)!;
  const d = decodeWorld(wu, objs);
  assert.ok(d.hud && d.hud.xp === 15); assert.ok(d.added.some(o => o.otype === OTYPE.land && o.rect) && d.added.some(o => o.otype === OTYPE.ocean) && d.added.some(o => o.otype === OTYPE.arctic) && d.added.some(o => o.otype === OTYPE.river));
  assert.ok(d.added.some(o => o.id === e.id && o.name === "Zed" && o.type === 1), "own Mouse present");
  assert.ok(d.added.some(o => o.otype === FOOD_OTYPE.berry), "berries present"); assert.ok(first.some(p => p[0] === 18), "animalChanged sent");
  e.tx = e.x + 1500; e.ty = e.y; for (let i = 0; i < 60; i++) { g.step(); for (const p of buildTick(g, e, s)) if (p[0] === 4) decodeWorld(p, objs); }
  const own = objs.get(e.id)!; assert.ok(Math.abs(own.x - e.x) < 1 && own.x > 0, "client view of own position tracks the server");
  assert.ok(![...objs.values()].some(o => o.otype === OTYPE.animal && o.id !== e.id && Math.hypot(o.x - e.x, o.y - e.y) > 2500), "far objects removed");
});
test("animalChanged / death / info packets parse exactly", () => {
  const g = new Game({ seed: 6 }), e = g.join("Zed", false); const p = animalChangedPacket(e); const r = new R(p);
  assert.equal(r.u8(), 18); assert.equal(r.u8(), 1); assert.equal(r.u8(), 0); assert.equal(r.u32(), e.id); assert.equal(r.u32(), 150);          // Mouse: next animal at 150 XP (owner-confirmed)
  const lists: number[][] = []; for (let k = 0; k < 4; k++) { const n = r.u8(), l: number[] = []; for (let i = 0; i < n; i++) l.push(r.u8()); lists.push(l); }
  assert.ok(r.done()); assert.deepEqual(lists[0].sort((a, b) => a - b).slice(0, 2), [2, 3]); assert.deepEqual(lists[1], []);                     // Mouse: predators Rabbit.., no prey
  assert.ok(lists[3].includes(FOOD_OTYPE.berry) && !lists[3].includes(FOOD_OTYPE.banana));
  const d = new R(encodeDeath(1, 123)); assert.equal(d.u8(), 14); assert.equal(d.u8(), 1); assert.equal(d.u32(), 123); assert.ok(d.done());
  const [cnt, lb] = broadcastInfo(g); assert.equal(new R(cnt).u8(), 10); const l = new R(lb); assert.equal(l.u8(), 8); l.u16(); const n = l.u8(); for (let i = 0; i < n; i++) { l.u16(); l.str(); l.u32(); } assert.ok(l.done());
});
test("upgrade flow: XP crosses 150 -> menu offers client-compatible animals -> choice evolves and changes animalChanged", () => {
  const g = new Game({ seed: 6 }), e = g.join("Zed", false), s = new Session(e.id); g.step(); buildTick(g, e, s);
  e.prog.xp = 149; g.events = []; (g as any).award(e, 5);                                                                                          // eslint-disable-line
  const pk = buildTick(g, e, s); const menu = pk.find(p => p[0] === 24)!; assert.ok(menu, "upgrade menu sent");
  const r = new R(menu); r.u8(); assert.equal(r.u8(), 0); r.u8(); const n = r.u8(); assert.ok(n >= 1); const ids: number[] = []; for (let i = 0; i < n; i++) { ids.push(r.u8()); r.u8(); } assert.ok(r.done()); assert.ok(ids.every(i => i < 100));
  const name = g.pickUpgrade(e.id, 0); assert.ok(name); const pk2 = buildTick(g, e, s); assert.ok(pk2.some(p => p[0] === 24 && p[1] === 5) && pk2.some(p => p[0] === 18)); assert.equal(e.prog.tier, 2);
});
test("death: killed player gets opcode 14 and respawns with kept XP via Play", () => {
  const g = new Game({ seed: 6 }), a = g.join("Big", false), b = g.join("Small", false);
  a.prog = { name: "Dragon", tier: 15, xp: 1_200_000, pendingChoices: null }; b.prog = { name: "Elephant", tier: 14, xp: 900_000, pendingChoices: null };
  a.x = a.tx = b.x = b.tx = 4500; a.y = a.ty = b.y = b.ty = 4000; b.x += 3; a.invulnUntilTick = b.invulnUntilTick = 0;
  g.step(); assert.equal(b.alive, false); assert.equal(b.keptXp, 450_000); g.play(b.id, "Small"); assert.ok(b.alive && b.prog.xp === 450_000 && b.prog.tier >= 12, JSON.stringify(b.prog));
});
