/** World-sync encoders for the 2018 baseline client. Layouts were read from the client's R() (world update), k.worldUpd_* (objects),
 *  opcodes 8/10/14/18/24 handlers, and BitGroup class `_` (bit 0 of each byte = "more bytes follow", bits 1..7 = flags). */
import { Writer } from "./protocol.js";

export const OTYPE = { land: 1, animal: 2, hill: 3, waterSpot: 4, mud: 7, lake: 10, ocean: 12, desert: 70, arctic: 16, beach: 33, river: 40, berry: 20, mushroom: 22, redMushroom: 24 } as const;
/** food key -> 2018 client object type (sprite-confirmed ids from food/objects-2018.json + universalmope server ids). Foods absent here do not exist in the 2018 client. */
export const FOOD_OTYPE: Record<string, number> = { berry: 20, arctic_berry: 21, brown_mushroom: 22, red_mushroom: 24, lilypad: 23, banana: 29, coconut: 30, raspberry: 31, pear: 32, seaweed: 35, starfish: 36, kelp: 37, clam: 38, conch: 39, arctic_nut: 48, carrot: 49, cloudberry: 60,
  // Project-defined object types (not in the 2018 client): drawn by client/src/mope-compat.js (MopeFoods) with our own shapes (delta #51)
  date: 71, orange: 72, cactus_pear: 73, melon: 74, melon_slice: 75, aloevera: 76, aloevera_leaf: 77, cactus: 78, plankton: 79, mushroom_bush: 80 };

export class BitGroup {
  private bits: boolean[] = [];
  bool(v: boolean) { this.bits.push(v); return this; }
  int(v: number, n: number) { for (let i = 0; i < n; i++) this.bits.push(((v >> i) & 1) === 1); return this; }
  bytes(): number[] {
    const out: number[] = []; const n = Math.max(1, Math.ceil(this.bits.length / 7));
    for (let b = 0; b < n; b++) { let v = b < n - 1 ? 1 : 0; for (let i = 0; i < 7; i++) if (this.bits[b * 7 + i]) v |= 1 << (i + 1); out.push(v); }
    return out;
  }
  write(w: Writer) { w.bytes(this.bytes()); }
}
/** Mirror of the client's BitGroup reader, used by tests. */
export function readBitGroup(buf: Uint8Array, at: number): { bits: boolean[]; next: number } {
  const bits: boolean[] = []; let i = at, more = true;
  while (more) { const v = buf[i++]; for (let k = 1; k < 8; k++) bits.push(((v >> k) & 1) === 1); more = (v & 1) === 1; }
  return { bits, next: i };
}

export interface NewObj { id: number; otype: number; x: number; y: number; rad: number; biome?: number; rect?: { w: number; h: number }; animal?: { type: number; name: string }; riverSpec?: number }
export interface UpdObj { id: number; x: number; y: number; rad: number; hpPct?: number; hurt?: boolean; animal?: { name: string; angleDeg: number; biome: number; flags: Partial<Record<AnimalFlag, boolean>>; type: number } }
export const ANIMAL_FLAGS = ["lowWat", "underWater", "invincible", "usingAbility", "tailBitten", "stunned", "iceSliding", "frozen", "onFire", "healing", "poison", "constricted", "webStuck", "stealth", "bleeding", "flying", "isGrabbed", "inClaws", "stunk", "cold", "inWater", "inLava", "canClimbHill", "isDevMode"] as const;
export type AnimalFlag = typeof ANIMAL_FLAGS[number];
const DUCK_TYPES = new Set([58, 59]);

export function writeNewObj(w: Writer, o: NewObj) {
  w.u8(o.otype).u32(o.id).u16(o.rad * 4).u16(o.x * 4).u16(o.y * 4);
  new BitGroup().bool(false).bool(!!o.rect).int(o.biome ?? 0, 2).write(w);          // no parent, isRect, 2-bit biome
  if (o.otype === OTYPE.animal) w.u8(o.animal!.type).string(o.animal!.name);
  if (o.rect) w.u16(o.rect.w).u16(o.rect.h);
  if (o.otype === OTYPE.river) w.u8(o.riverSpec ?? 0);
  if (o.otype === 56 || o.otype === 57) w.u8(0);                                    // specType (client reads it for oType 56/57)
  w.u8(0);                                                                         // objAngleUpdate = 0
  if (o.otype === 64 || o.otype === 21) w.u8(0).u8(0);                              // client always reads angle + specType for oType 64/21 (arctic berry): found by Task 18 multiplayer test
}
export function writeUpdObj(w: Writer, o: UpdObj) {
  w.u16(o.x * 4).u16(o.y * 4).u16(o.rad * 10);
  new BitGroup().bool(o.hpPct !== undefined).bool(!!o.hurt).write(w); if (o.hpPct !== undefined) w.u8(o.hpPct);
  if (o.animal) {
    const a = o.animal, g = new BitGroup().int(a.biome, 3);
    for (const f of ANIMAL_FLAGS) g.bool(!!a.flags[f]);
    if (DUCK_TYPES.has(a.type)) g.bool(false);
    w.string(a.name).u8(0).u8(Math.round((((a.angleDeg + 90) % 360) + 360) % 360 / 2)); g.write(w);
  }
}
export interface WorldUpdate { camX: number; camY: number; zoom: number; hud?: { waterPct: number; xp: number; xpPct: number; abilities?: { possible: boolean; usable: boolean; recharging: boolean; active: boolean }[] }; added: NewObj[]; updated: UpdObj[]; removed: { id: number; killerId?: number }[] }
export function encodeWorldUpdate(u: WorldUpdate): Buffer {
  const w = new Writer().u8(4).u16(u.camX * 4).u16(u.camY * 4).u16(u.zoom * 1000);
  // header: bit0 = no HUD block, bit1/bit2 = ability 1/2 possible, bit3 = swap buttons (never), bits 4-6 = ability 1 usable/recharging/active (client `R()`)
  const [a1, a2] = u.hud?.abilities ?? [], hb = u.hud ? (a1?.possible ? 2 | (a1.usable ? 16 : 0) | (a1.recharging ? 32 : 0) | (a1.active ? 64 : 0) : 0) | (a2?.possible ? 4 : 0) : 1;
  w.u8(hb);
  if (u.hud) { if (a1?.possible) w.u8(0);                                              // ability type icon id (0 = default; icons are not in the archive)
    if (a2?.possible) w.u8((a2.usable ? 1 : 0) | (a2.recharging ? 2 : 0) | (a2.active ? 4 : 0));
    w.u8(u.hud.waterPct).u32(u.hud.xp).u8(u.hud.xpPct); }
  w.u16(u.added.length); for (const o of u.added) writeNewObj(w, o);
  w.u16(u.updated.length); for (const o of u.updated) { w.u32(o.id); writeUpdObj(w, o); }
  w.u16(u.removed.length); for (const r of u.removed) { w.u32(r.id); if (r.killerId) w.u8(1).u32(r.killerId); else w.u8(0); }
  return w.done();
}
/** s2c 18: own animal changed. lists are 1-based client animal ids (predators, prey, tail-bitable, edible object types). */
export function encodeAnimalChanged(a: { type: number; downgraded: boolean; ownId: number; nextXp: number; predators: number[]; prey: number[]; tailBitable: number[]; edibleObjects: number[] }): Buffer {
  const w = new Writer().u8(18).u8(a.type).u8(a.downgraded ? 1 : 0).u32(a.ownId).u32(a.nextXp);
  for (const l of [a.predators, a.prey, a.tailBitable, a.edibleObjects]) { w.u8(l.length); for (const t of l) w.u8(t); }
  return w.done();
}
export const encodeDeath = (reason: number, keptXp: number) => new Writer().u8(14).u8(reason).u32(keptXp).done();
export const encodePlayerCount = (n: number) => new Writer().u8(10).u16(n).done();
export function encodeLeaderboard(ownRank: number, rows: { rank: number; name: string; score: number }[]): Buffer {
  const w = new Writer().u8(8).u16(ownRank).u8(rows.length); for (const r of rows) w.u16(r.rank).string(r.name).u32(r.score); return w.done();
}
export function encodeUpgradeMenu(mode: 0 | 1 | 5, timeoutSec: number, choices: { animal: number; variant: number }[]): Buffer {
  const w = new Writer().u8(24).u8(mode); if (mode === 5) return w.done();
  w.u8(timeoutSec).u8(choices.length); for (const c of choices) w.u8(c.animal).u8(c.variant); return w.done();
}

/** s2c 19: a player's chat bubble `[19][u32 object id][string]` (client: gotChat). */
/** RECONSTRUCTED (delta #38): s2c 26 `[26][u32 entityId][string itemId]` - equipped shop skin of a visible player (empty string = none). */
export const encodeSkin = (id: number, item: string) => new Writer().u8(26).u32(id).string(item).done();
/** s2c 25: ability recharge started `[25][u8 slot(1 = second)][u8 seconds*10]` (client sets the recharge bar) */
export const encodeRecharge = (slot: number, ms: number) => new Writer().u8(25).u8(slot ? 1 : 0).u8(Math.min(255, Math.round(ms / 100))).done();
export const encodeChat = (id: number, text: string) => new Writer().u8(19).u32(id).string(text).done();
