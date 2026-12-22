import { ANIMAL_FLAGS_2020 } from "../src/p2020/codec.js";
/** Independent reader for server->client op 4, written from the 2020 client's reader functions (not from the encoder), used to check the encoder. */
export class R {
  i = 0; constructor(public b: Uint8Array) {}
  u8() { if (this.i >= this.b.length) throw new RangeError("eof@" + this.i); return this.b[this.i++]; }
  u16() { return (this.u8() << 8) | this.u8(); } u32() { return this.u16() * 65536 + this.u16(); }
  str() { const n = this.u16(); let s = ""; for (let k = 0; k < n; k++) { const c = this.u8(); if (k !== n - 1) s += String.fromCharCode(c); } return s; }
  bits() { const bs: boolean[] = []; let more = true; while (more) { const v = this.u8(); for (let k = 1; k < 8; k++) bs.push(((v >> k) & 1) === 1); more = (v & 1) === 1; } let p = 0; return { bool: () => bs[p++] ?? false, int: (n: number) => { let v = 0; for (let k = 0; k < n; k++) if (bs[p++]) v |= 1 << k; return v; } }; }
}
const SECONDARY = new Set([2, 14, 117, 128]);
const FLAGS = 52;
export interface ParsedWorld { news: { id: number; otype: number }[]; upds: number[]; removed: number[] }
export function parseWorld(buf: Uint8Array, extraNew: Record<number, number[]>, extraUpd: Record<number, number[]>, known: Map<number, { otype: number; secondary: number; angle: boolean }>): ParsedWorld {
  const r = new R(buf); if (r.u8() !== 4) throw new Error("not op 4");
  r.u16(); r.u16(); r.u16();
  const g = r.bits(); const a = g.bool(); if (a) { g.bool(); g.bool(); } if (g.bool()) { r.u32(); r.u16(); r.u16(); }
  for (let n = r.u8(); n > 0; n--) { r.u16(); r.u16(); r.u8(); }
  const fl = r.u8(); const bit = (k: number) => ((fl >> k) & 1) === 1;
  if (!bit(0)) {
    if (bit(1)) r.u8(); if (bit(2)) r.u8();
    const f = r.bits(); f.bool(); f.bool(); f.bool(); f.bool(); const hasHealth = f.bool(); const spec = f.bool(); f.bool();
    if (spec) r.u32(); else { if (hasHealth) r.u16(); r.u8(); for (let n = r.u8(); n > 0; n--) { r.u8(); r.str(); r.u8(); r.u8(); r.u8(); r.u8(); r.u16(); } }
    r.u8(); r.u8(); r.u32(); r.u8(); if (r.u8() === 1) for (let n = r.u8(); n > 0; n--) r.u32(); r.u32(); r.str();
  }
  const out: ParsedWorld = { news: [], upds: [], removed: [] };
  for (let n = r.u16(); n > 0; n--) {
    const ot = r.u8(); const sec = SECONDARY.has(ot) ? r.u8() : 0; const id = r.u32(); r.u32(); r.u16(); r.u16(); r.u8(); r.u8();
    const bg = r.bits(); const par = bg.bool(), rect = bg.bool(), ang = bg.bool(); if (par) r.u32(); if (rect) { r.u16(); r.u16(); } if (ang) r.u8(); r.u8();
    if ([56, 54, 53, 52].includes(ot)) r.u8();   // 40 (river) has its own class that does not call the base reader if (ot === 71) r.u8(); if ([5, 9, 13].includes(ot)) r.u16();
    if (ot === 10) { if (r.u8() === 1) r.u16(); } else if (ot === 40) { r.u8(); r.u16(); } else if (ot === 70 || ot === 18) r.u8();
    if (ot === 2) { r.str(); r.u8(); r.u8(); r.u8(); r.u8(); for (const w of extraNew[sec] ?? []) for (let k = 0; k < w; k++) r.u8(); }
    if (process.env.TRACE) console.log("obj", ot, sec, id, "at", r.i);
    known.set(id, { otype: ot, secondary: sec, angle: ang }); out.news.push({ id, otype: ot });
  }
  for (let n = r.u16(); n > 0; n--) {
    const id = r.u32(); const o = known.get(id); if (!o) throw new Error("update for unknown id " + id);
    r.u16(); r.u16(); r.u32(); r.u8(); if (o.otype !== 2 && o.otype !== 14) { r.u8(); r.u8(); }
    const h = r.bits(); const hp = h.bool(); h.bool(); if (hp) r.u8(); if (o.angle) r.u8();
    if (o.otype === 2) {
      r.u8(); r.u8(); r.u8(); r.u32(); const f = r.bits(); f.int(3); const flags: boolean[] = []; for (let k = 0; k < FLAGS; k++) flags.push(f.bool());
      const idx = (n: string) => (ANIMAL_FLAGS_2020 as readonly string[]).indexOf(n);
      if (flags[idx("isDevMode")]) { f.bool(); r.u8(); } r.u8(); r.u8(); for (const k of ["statue", "constricted", "webStuck", "dirty", "virusInfection"]) if (flags[idx(k)]) r.u8(); r.u32(); r.u16(); if (flags[idx("zombieInfection")]) r.u8();
      const fl = (n: string) => flags[idx(n)], sec = o.secondary;   // per-class readers, transcribed from the client (not shared with the encoder)
      if (sec === 29) { if (fl("usingAbility")) { r.u8(); r.u16(); } }
      else if (sec === 72) { for (let c = r.u8(); c > 0; c--) { r.u16(); r.u16(); r.u16(); r.u16(); } }
      else if (sec === 76) { if (fl("usingAbility") && !fl("flying")) { r.u16(); r.u8(); } }
      else if ([58, 77, 89, 32, 95, 96].includes(sec)) r.u8(); else if (sec === 46) r.u8(); else if (sec === 100) { r.u8(); r.u8(); r.u16(); } else if (sec === 106) { r.u8(); r.u8(); r.u8(); }
    }
    out.upds.push(id);
  }
  for (let n = r.u16(); n > 0; n--) { out.removed.push(r.u32()); if (r.u8() > 0) r.u32(); }
  if (r.i !== buf.length) throw new Error(`trailing bytes ${buf.length - r.i}`);
  return out;
}
