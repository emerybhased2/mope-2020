import assert from "node:assert/strict";
import { OTYPE, readBitGroup } from "../src/wire.js";
/** Line-by-line port of the 2018 client world-update parser, shared by tests (a "replica" of what the client holds). */
export class R { o = 0; constructor(public b: Uint8Array) {}
  u8() { assert.ok(this.o < this.b.length, "read past end"); return this.b[this.o++]; } u16() { return (this.u8() << 8) | this.u8(); } u32() { return this.u16() * 65536 + this.u16(); }
  str() { const n = this.u16(); let t = ""; for (let i = 0; i < n; i++) { const c = this.u8(); if (i !== n - 1) t += String.fromCharCode(c); } return t; }
  bits() { const r = readBitGroup(this.b, this.o); this.o = r.next; return { i: 0, bits: r.bits, bool() { return this.bits[this.i++]; }, int(n: number) { let v = 0; for (let k = 0; k < n; k++) if (this.bool()) v |= 1 << k; return v; } }; }
  done() { return this.o === this.b.length; } }
export type Seen = { id: number; otype: number; x: number; y: number; rad: number; name?: string; type?: number; rect?: [number, number] };
export function decodeWorld(buf: Uint8Array, objs: Map<number, Seen>) {
  const r = new R(buf); assert.equal(r.u8(), 4);
  const cam = { x: r.u16() / 4, y: r.u16() / 4, zoom: r.u16() / 1000 }, flags = r.u8(), noHud = (flags & 1) === 1; let hud;
  let abil: { a1?: { usable: boolean; recharging: boolean; active: boolean; type: number }; a2?: { usable: boolean; recharging: boolean; active: boolean } } | undefined;
  if (!noHud) { abil = {}; if ((flags >> 1) & 1) abil.a1 = { usable: !!((flags >> 4) & 1), recharging: !!((flags >> 5) & 1), active: !!((flags >> 6) & 1), type: r.u8() }; if ((flags >> 2) & 1) { const b = r.u8(); abil.a2 = { usable: !!(b & 1), recharging: !!(b & 2), active: !!(b & 4) }; } hud = { water: r.u8(), xp: r.u32(), pct: r.u8(), abil }; }
  const n1 = r.u16(), added: Seen[] = [];
  for (let i = 0; i < n1; i++) {
    const otype = r.u8(), id = r.u32(), rad = r.u16() / 4, x = r.u16() / 4, y = r.u16() / 4, o: Seen = { id, otype, x, y, rad };
    const g = r.bits(), hasParent = g.bool(), isRect = g.bool(); g.int(2); assert.ok(!hasParent, "hasParent otype " + otype + " id " + id);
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
export const decodeWorldForTest = decodeWorld;
