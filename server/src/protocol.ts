/** Wire format of the 2018 baseline client (big-endian; see shared/protocol/baseline-2018.json). Task 14 extends this to world updates. */
export const PROTOCOL_VERSION = 209;
export const OP = { C2S_SPAWN: 2, C2S_MOVE: 5, C2S_CHAT: 19, C2S_ABILITY2: 20, C2S_ABILITY1: 21, C2S_AUTH: 250, C2S_PING: 255, S2C_INFO: 1, S2C_SPAWN: 2, S2C_PING: 255 } as const;

export class Writer {
  private b: number[] = [];
  u8(v: number) { this.b.push(v & 255); return this; }
  u16(v: number) { v = Math.max(0, Math.min(65535, Math.round(v))); this.b.push(v >> 8, v & 255); return this; }
  u32(v: number) { this.u16(Math.floor(v / 65536)); return this.u16(v % 65536); }
  bytes(a: ArrayLike<number>) { for (let i = 0; i < a.length; i++) this.b.push(a[i]); return this; }
  /** u16 length + UTF-8 bytes + 0 terminator (the 2018 reader drops the last byte of the counted length). */
  string(s: string) { const u = Buffer.from(s, "utf8"); this.u16(u.length + 1); this.bytes(u); return this.u8(0); }
  done(): Buffer { return Buffer.from(this.b); }
}
export class Reader {
  private i = 0;
  constructor(private buf: Uint8Array) {}
  get left() { return this.buf.length - this.i; }
  u8() { this.need(1); return this.buf[this.i++]; }
  u16() { this.need(2); const v = (this.buf[this.i] << 8) | this.buf[this.i + 1]; this.i += 2; return v; }
  i16() { const v = this.u16(); return v > 32767 ? v - 65536 : v; }
  /** client->server strings: u16 length N then N bytes (no terminator). */
  string(max = 64) { const n = this.u16(); if (n > max) throw new RangeError("string too long"); this.need(n); const s = Buffer.from(this.buf.subarray(this.i, this.i + n)).toString("utf8"); this.i += n; return s; }
  private need(n: number) { if (this.left < n) throw new RangeError("truncated packet"); }
}

export interface SpawnRequest { flag: number; name: string; screenW: number; screenH: number }
/** c2s opcode 2 layout read from the client's spawn function: u8 op, string name, u16 w, u16 h, u8 flag (1 = join as spectator/idle, 0 = play). */
export function decodeSpawn(msg: Uint8Array): SpawnRequest {
  const r = new Reader(msg); r.u8(); const name = r.string(40), screenW = r.u16(), screenH = r.u16(), flag = r.left ? r.u8() : 0; return { name, screenW, screenH, flag };
}
export interface Move { x: number; y: number; zoom: number }
export function decodeMove(msg: Uint8Array): Move { const r = new Reader(msg); r.u8(); return { x: r.i16(), y: r.i16(), zoom: r.i16() }; }

export const encodeInfo = (players: number, version = PROTOCOL_VERSION) => new Writer().u8(OP.S2C_INFO).u16(players).u16(version).done();
export interface SpawnResult { status: 0 | 1; spectating: boolean; mapW: number; mapH: number; gameMode: number; camX: number; camY: number; zoom: number; mapBlock?: Uint8Array }
/** s2c opcode 2: u8 status(1 ok / 0 full), u8 (2=spectating else 1), u16 mapW, u16 mapH, u8 mode, u16 camX*4, u16 camY*4, u16 zoom*1000, [map block when playing]. */
export function encodeSpawnResult(s: SpawnResult): Buffer {
  const w = new Writer().u8(OP.S2C_SPAWN).u8(s.status);
  if (!s.status) return w.done();
  w.u8(s.spectating ? 2 : 1).u16(s.mapW).u16(s.mapH).u8(s.gameMode).u16(s.camX * 4).u16(s.camY * 4).u16(s.zoom * 1000);
  if (!s.spectating && s.mapBlock) w.bytes(s.mapBlock);
  return w.done();
}
