// Encoder/decoder for the modern client's bit-packed wire structs, driven by schemas.json (see tools/extract-schema.mjs).
// Layout (mirrors the generated decoders): a cursor `r` (next free byte) and a partial "bit byte" (index `i`, bit `a`).
//  * uint/bool/opt-presence consume bits LSB-first, opening a fresh byte at `r` whenever the current bit byte is full;
//  * string = u16le byte length + UTF-8, f32 = 4 bytes LE, list = u16le count + items; all of these append at `r`.
//  * every uint is stored as (value ^ xor) in `bits` bits.
export type Field = { name?: string; k: "uint"; bits: number; xor: number } | { name?: string; k: "bool" | "string" | "f32" }
  | { name?: string; k: "list" | "opt"; of: Field } | { name?: string; k: "when"; flag: string; of: Field } | { name?: string; k: "struct"; fields: Field[] };
export interface Schema { names: string[]; fields: Field[] }
export type V = number | boolean | string | V[] | { [k: string]: V } | undefined;

export class BitWriter {
  buf = new Uint8Array(256); r = 0; i = 0; a = 0;
  private ensure(n: number) { if (this.r + n > this.buf.length) { const b = new Uint8Array(Math.max(this.buf.length * 2, this.r + n)); b.set(this.buf); this.buf = b; } }
  bits(v: number, w: number) {
    for (let n = 0; n < w;) {
      if (this.a === 0) { this.ensure(1); this.i = this.r++; this.buf[this.i] = 0; }
      const o = Math.min(w - n, 8 - this.a);
      this.buf[this.i] |= (Math.floor(v / 2 ** n) & ((1 << o) - 1)) << this.a;
      n += o; this.a = (this.a + o) & 7;
    }
  }
  u8(v: number) { this.ensure(1); this.buf[this.r++] = v & 255; }
  u16(v: number) { this.ensure(2); this.buf[this.r++] = v & 255; this.buf[this.r++] = (v >> 8) & 255; }
  u32(v: number) { this.ensure(4); new DataView(this.buf.buffer).setUint32(this.r, v >>> 0, true); this.r += 4; }
  f32(v: number) { this.ensure(4); new DataView(this.buf.buffer).setFloat32(this.r, v, true); this.r += 4; }
  str(s: string) { const b = new TextEncoder().encode(s); if (b.length > 65535) throw new RangeError("string too long"); this.u16(b.length); this.ensure(b.length); this.buf.set(b, this.r); this.r += b.length; }
  bytes() { return this.buf.slice(0, this.r); }
}
export class BitReader {
  r = 0; i = 0; a = 0;
  constructor(public buf: Uint8Array, start = 0) { this.r = start; }
  bits(w: number) {
    let v = 0;
    for (let n = 0; n < w;) {
      if (this.a === 0) this.i = this.r++;
      const o = Math.min(w - n, 8 - this.a);
      if (this.i >= this.buf.length) throw new RangeError("read out of bounds");
      v += ((this.buf[this.i] >> this.a) & ((1 << o) - 1)) * 2 ** n;
      n += o; this.a = (this.a + o) & 7;
    }
    return v;
  }
  u16() { if (this.r + 2 > this.buf.length) throw new RangeError("read out of bounds"); const v = this.buf[this.r] | (this.buf[this.r + 1] << 8); this.r += 2; return v; }
  f32() { if (this.r + 4 > this.buf.length) throw new RangeError("read out of bounds"); const v = new DataView(this.buf.buffer, this.buf.byteOffset).getFloat32(this.r, true); this.r += 4; return v; }
  str() { const n = this.u16(); if (this.r + n > this.buf.length) throw new RangeError("read out of bounds"); const s = new TextDecoder().decode(this.buf.subarray(this.r, this.r + n)); this.r += n; return s; }
}

function writeField(w: BitWriter, f: Field, v: V, ctx: Record<string, V>) {
  switch (f.k) {
    case "uint": { const n = Number(v ?? 0); if (!(n >= 0 && n < 2 ** f.bits) || !Number.isInteger(n)) throw new RangeError(`${f.name}: ${v} does not fit u${f.bits}`); w.bits(((n ^ f.xor) >>> 0) % 2 ** f.bits, f.bits); return; }
    case "bool": w.bits(v ? 1 : 0, 1); return;
    case "string": w.str(String(v ?? "")); return;
    case "f32": w.f32(Number(v ?? 0)); return;
    case "list": { const a = (v ?? []) as V[]; w.u16(a.length); for (const x of a) writeField(w, f.of, x, ctx); return; }
    case "opt": w.bits(v === undefined ? 0 : 1, 1); if (v !== undefined) writeField(w, f.of, v, ctx); return;
    case "when": if (ctx[f.flag]) writeField(w, f.of, v, ctx); return;
    case "struct": { const o = (v ?? {}) as Record<string, V>; for (const g of f.fields) writeField(w, g, o[g.name!], o); return; }
  }
}
function readField(r: BitReader, f: Field, ctx: Record<string, V>): V {
  switch (f.k) {
    case "uint": return (r.bits(f.bits) ^ f.xor) >>> 0;
    case "bool": return r.bits(1) === 1;
    case "string": return r.str();
    case "f32": return r.f32();
    case "list": { const n = r.u16(), a: V[] = []; for (let k = 0; k < n; k++) a.push(readField(r, f.of, ctx)); return a; }
    case "opt": return r.bits(1) ? readField(r, f.of, ctx) : undefined;
    case "when": return ctx[f.flag] ? readField(r, f.of, ctx) : undefined;
    case "struct": { const o: Record<string, V> = {}; for (const g of f.fields) o[g.name!] = readField(r, g, o); return o; }
  }
}
export function writeBody(w: BitWriter, s: Schema, obj: Record<string, V>) { for (const f of s.fields) writeField(w, f, obj[f.name!], obj); }
export function readBody(r: BitReader, s: Schema): Record<string, V> { const o: Record<string, V> = {}; for (const f of s.fields) { const v = readField(r, f, o); if (v !== undefined) o[f.name!] = v; } return o; }
export function encodeBody(s: Schema, obj: Record<string, V>): Uint8Array { const w = new BitWriter(); writeBody(w, s, obj); return w.bytes(); }
export function decodeBody(s: Schema, b: Uint8Array): Record<string, V> { return readBody(new BitReader(b), s); }
