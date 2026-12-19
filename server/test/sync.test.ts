/** Decodes server packets with a line-by-line port of the 2018 client's readers (R, worldUpd_read*, opcodes 8/10/14/18/24)
 *  and requires every packet to be consumed EXACTLY. This is the check that our encoders match the client's parser. */
import test from "node:test"; import assert from "node:assert/strict";
import { Game } from "../src/game.js"; import { Session, buildTick, broadcastInfo, animalChangedPacket } from "../src/session.js";
import { OTYPE, FOOD_OTYPE, readBitGroup, encodeDeath } from "../src/wire.js";

class R { o = 0; constructor(public b: Uint8Array) {}
  u8() { assert.ok(this.o < this.b.length, "read past end"); return this.b[this.o++]; } u16() { return (this.u8() << 8) | this.u8(); } u32() { return this.u16() * 65536 + this.u16(); }
  str() { const n = this.u16(); let t = ""; for (let i = 0; i < n; i++) { const c = this.u8(); if (i !== n - 1) t += String.fromCharCode(c); } return t; }
  bits() { const r = readBitGroup(this.b, this.o); this.o = r.next; return { i: 0, bits: r.bits, bool() { return this.bits[this.i++]; }, int(n: number) { let v = 0; for (let k = 0; k < n; k++) if (this.bool()) v |= 1 << k; return v; } }; }
  done() { return this.o === this.b.length; } }
type Seen = { id: number; otype: number; x: number; y: number; rad: number; name?: string; type?: number; rect?: [number, number] };
function decodeWorld(buf: Uint8Array, objs: Map<number, Seen>) {
  const r = new R(buf); assert.equal(r.u8(), 4);
  const cam = { x: r.u16() / 4, y: r.u16() / 4, zoom: r.u16() / 1000 }, flags = r.u8(), noHud = (flags & 1) === 1; let hud;
  if (!noHud) { assert.equal((flags >> 1) & 1, 0); assert.equal((flags >> 2) & 1, 0); hud = { water: r.u8(), xp: r.u32(), pct: r.u8() }; }
  const n1 = r.u16(), added: Seen[] = [];
  for (let i = 0; i < n1; i++) {
    const otype = r.u8(), id = r.u32(), rad = r.u16() / 4, x = r.u16() / 4, y = r.u16() / 4, o: Seen = { id, otype, x, y, rad };
    const g = r.bits(), hasParent = g.bool(), isRect = g.bool(); g.int(2); assert.ok(!hasParent);
    if (otype === OTYPE.animal) { o.type = r.u8(); o.name = r.str(); }
    if (isRect) o.rect = [r.u16(), r.u16()];
    if (otype === 14) throw new Error("oType 14 not emitted yet"); if (otype === OTYPE.river) r.u8();
    if (otype === 56 || otype === 57) r.u8();
    if (r.u8() === 1 || otype === 64 || otype === 21) { r.u8(); r.u8(); }
    added.push(o); objs.set(id, o);
  }
  const n2 = r.u16();
  for (let i = 0; i < n2; i++) {
    const id = r.u32(), o = objs.get(id); assert.ok(o, "update for unknown object " + id);
    o.x = r.u16() / 4; o.y = r.u16() / 4; o.rad = r.u16() / 10; const g = r.bits(), hp = g.bool(); g.bool(); if (hp) r.u8();
    if (o.otype === OTYPE.animal) { o.name = r.str(); r.u8(); r.u8(); const f = r.bits(); f.int(3); for (let k = 0; k < 24; k++) f.bool(); if (o.type === 58 || o.type === 59) f.bool(); }
  }
  const n3 = r.u16(); for (let i = 0; i < n3; i++) { const id = r.u32(); assert.ok(objs.has(id), "remove unknown " + id); if (r.u8() > 0) r.u32(); objs.delete(id); }
  assert.ok(r.done(), `world update not fully consumed: ${r.o}/${buf.length}`);
  return { cam, hud, added, n2, n3 };
}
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
