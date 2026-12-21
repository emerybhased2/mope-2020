/** 2020 mope.io client wire format (client version 250). Layouts decoded from the owner-supplied 2020 client.js
 *  (reference/2020-client-decoded/client.readable.js); see docs/PROTOCOL-2020.md. Big-endian. Server->client strings are
 *  u16 length+1, UTF-8 bytes, NUL (the client's reader drops the last counted byte); client->server strings carry no terminator. */
import { Writer, Reader } from "../protocol.js";
import { BitGroup } from "../wire.js";

export const CLIENT_VERSION = 250;
export const OP2020 = {
  HELLO: 1, SPAWN: 2, MAP: 3, WORLD: 4, STEER: 5, ALIVE: 6, LEADERBOARD: 8, PLAYERS: 10, DEATH: 14, CHAT_TEXT: 16, RESIZE: 17,
  ANIMAL: 18, CHAT: 19, UPGRADE_MENU: 24, PING: 255,
} as const;
/** Object types the client knows (a subset; the full numeric table is in docs/PROTOCOL-2020.md). */
export const OT = { animal: 2 } as const;
/** Objects whose new-object message carries a second "secondary type" byte (client table a0_0x7d734d). */
export const SECONDARY_TYPE_OTYPES = new Set([2, 14, 117, 128]);

/** Bit order of the per-animal flag group in an animal update (client class a0_0x3a1fc8.readCustomData_onUpdate). */
export const ANIMAL_FLAGS_2020 = ["lowWat", "inHomeBiome", "underWater", "invincible", "usingAbility", "tailBitten", "stunned", "iceSliding", "frozen", "onFire",
  "healing", "poison", "constricted", "webStuck", "stealth", "bleeding", "flying", "isGrabbed", "aniInClaws", "stunk", "cold", "inWater", "inLava", "canClimbHill",
  "isDevMode", "slimed", "wobbling", "hot", "sweatPoisoned", "shivering", "inHidingHole", "grabbedByFlytrap", "aloeveraHealing", "tossedInAir", "isOnSpiderWeb",
  "fliesLikeDragon", "isInMud", "statue", "isOnTree", "isUnderTree", "speared", "dirty", "virusInfection", "wearingMask", "sanitized", "viewing1v1Invite", "ytmode",
  "zombieInfection", "isZombie", "can1v1", "isInArena"] as const;
export type AnimalFlag2020 = typeof ANIMAL_FLAGS_2020[number];

export interface Hello { clientId: number; sessionId: string | null; account: { a: string; b: string } | null }
/** c2s 1: u8 op, u32 clientId, u32 86544311, u8 hasSession [str], u8 loggedIn [str, str]. */
export function decodeHello(msg: Uint8Array): Hello {
  const r = new Reader32(msg); r.u8(); const clientId = r.u32(); r.u32();
  const sessionId = r.u8() ? r.str() : null; const account = r.u8() ? { a: r.str(), b: r.str() } : null; return { clientId, sessionId, account };
}
export interface SpawnReq { spectate: boolean; name: string; screenW: number; screenH: number; flag: number }
/** c2s 2: u8 op, u8 spectate, str name, u16 screenW, u16 screenH, u8 flag. */
export function decodeSpawn(msg: Uint8Array): SpawnReq {
  const r = new Reader32(msg); r.u8(); const spectate = r.u8() === 1, name = r.str(), screenW = r.u16(), screenH = r.u16(), flag = r.left ? r.u8() : 0; return { spectate, name, screenW, screenH, flag };
}
/** c2s 5: u8 op, i16 x, i16 y (steer target relative to the screen centre, client pixels). */
export function decodeSteer(msg: Uint8Array) { const r = new Reader32(msg); r.u8(); return { x: r.i16(), y: r.i16() }; }

export class Reader32 extends Reader {
  u32() { return this.u16() * 65536 + this.u16(); }
  str() { return this.string(200); }
}

/** s2c 1 (first message after the hello). */
export function encodeHello(o: { sessionId: string; gameMode: number; state: number; players: number; seasonId: number; version?: number }): Buffer {
  return new Writer().u8(OP2020.HELLO).string(o.sessionId).u8(o.gameMode).u8(o.state).u16(o.players).u16(o.version ?? CLIENT_VERSION).u8(o.seasonId).done();
}
/** s2c 2: spawn verdict. ok=false puts `msg` in the client's error line. */
export function encodeSpawnResult(ok: boolean, msg = ""): Buffer { return new Writer().u8(OP2020.SPAWN).u8(ok ? 1 : 0).string(msg).u8(0).done(); }

export interface MapInfo {
  width: number; height: number; ocean: [number, number]; snow: [number, number]; desert: [number, number]; land: [number, number];
}
/** s2c 3: join/respawn state + the minimap description (client a0_0x6dfe91). Minimap decoration groups are written empty. */
export function encodeMap(o: { spectating: boolean; map: MapInfo; gameMode: number; camX: number; camY: number; zoom: number }): Buffer {
  const m = o.map, w = new Writer().u8(OP2020.MAP).u8(o.spectating ? 1 : 0).u16(m.width).u16(m.height).u8(o.gameMode).u16(o.camX * 4).u16(o.camY * 4).u16(o.zoom * 1000);
  w.u16(m.ocean[0]).u16(m.ocean[1]).u16(m.snow[0]).u16(m.snow[1]).u16(m.desert[0]).u16(m.desert[1]).u16(m.land[0]).u16(m.land[1]);
  for (let i = 0; i < 12; i++) w.u16(0);   // 12 minimap decoration groups (lake rects, mud, hills, ... trees, river rects), each u16 count + entries
  return w.done();
}
export const encodeAlive = () => Buffer.from([OP2020.ALIVE]);
/** s2c 18: "you are this animal now" (id of the player object, ability/upgrade availability lists are 4 x (u8 n, n x u8 1-based ids)). */
export function encodeAnimal(o: { animalType: number; species: number; kind: number; myId: number; score: number }): Buffer {
  const w = new Writer().u8(OP2020.ANIMAL).u8(o.animalType).u8(o.species).u8(o.kind).u32(o.myId).u32(o.score);
  for (let i = 0; i < 4; i++) w.u8(0);
  return w.done();
}

export interface NewObj2020 { id: number; otype: number; secondary?: number; x: number; y: number; rad: number; biome?: number; species?: number; angle?: number; seasonId?: number; animal?: { nick: string; species: number; subSpecies: number; premiumSkin: number; skinTheme: number; team?: number } }
export function writeNewObj2020(w: Writer, o: NewObj2020, gameMode = 0) {
  w.u8(o.otype); if (SECONDARY_TYPE_OTYPES.has(o.otype)) w.u8(o.secondary ?? 0);
  w.u32(o.id).u32(o.rad * 4).u16(o.x * 4).u16(o.y * 4).u8(o.biome ?? 0).u8(o.species ?? 0);
  const hasAngle = o.angle !== undefined; new BitGroup().bool(false).bool(false).bool(hasAngle).write(w);
  if (hasAngle) w.u8(Math.round(o.angle! / 2)); w.u8(o.seasonId ?? 1);
  if (o.otype === OT.animal) { const a = o.animal!; w.string(a.nick).u8(a.species).u8(a.subSpecies).u8(a.premiumSkin).u8(a.skinTheme); if (gameMode === 3) w.u8(a.team ?? 0); }
}
export interface UpdObj2020 { id: number; otype: number; x: number; y: number; rad: number; hp?: number; hurt?: boolean; angle?: number;   // angle in degrees, only sent when the object was announced with an angle
  animal?: { specType?: number; specType2?: number; angle: number; clientId?: number; biome: number; flags?: Partial<Record<AnimalFlag2020, boolean>>; wins?: number; playerNum?: number } }
export function writeUpdObj2020(w: Writer, o: UpdObj2020) {
  w.u32(o.id).u16(o.x * 4).u16(o.y * 4).u32(o.rad * 10).u8(0);
  new BitGroup().bool(o.hp !== undefined).bool(!!o.hurt).write(w); if (o.hp !== undefined) w.u8(o.hp);
  if (o.angle !== undefined) w.u8(Math.round(o.angle / 2));
  if (o.otype === OT.animal) {
    const a = o.animal!, g = new BitGroup().int(a.biome, 3), f = a.flags ?? {};
    for (const k of ANIMAL_FLAGS_2020) g.bool(!!f[k]);
    w.u8(a.specType ?? 0).u8(a.specType2 ?? 0).u8(Math.round((((a.angle + 90) % 360) + 360) % 360 / 2)).u32(a.clientId ?? 0); g.write(w);
    if (f.isDevMode) w.u8(0);
    w.u8(a.wins ?? 0).u8(a.playerNum ?? 0);
    if (f.statue) w.u8(0); if (f.constricted) w.u8(0); if (f.webStuck) w.u8(0); if (f.dirty) w.u8(0); if (f.virusInfection) w.u8(0);
    w.u32(0).u16(0); if (f.zombieInfection) w.u8(0);
  }
}

export interface WorldHeader { camX: number; camY: number; zoom: number; xp: number; water: number; timer?: number; status?: string; abilities?: { a1?: { possible: boolean; usable: boolean; recharging: boolean; active: boolean; type: number }; dive?: { possible: boolean; usable: boolean; recharging: boolean; active: boolean } } }
/** s2c 4. Header (client a0_0xbd6458) + new/updated/removed objects; the game-mode "interface tail" is empty in normal mode (0). */
export function encodeWorld(h: WorldHeader, news: NewObj2020[], upds: UpdObj2020[], removed: { id: number; killer?: number }[], gameMode = 0): Buffer {
  const w = new Writer().u8(OP2020.WORLD).u16(h.camX * 4).u16(h.camY * 4).u16(h.zoom * 1000);
  new BitGroup().bool(false).bool(false).write(w);            // game-wide flags: no admin overlay, no "king of the arena" marker
  w.u8(0);                                                    // golf-hole style markers (a0_0x5cefa4): none
  const a1 = h.abilities?.a1, a2 = h.abilities?.dive;
  let fl = 0; if (a1?.possible) fl |= 2 | (a1.usable ? 16 : 0) | (a1.recharging ? 32 : 0) | (a1.active ? 64 : 0); if (a2?.possible) fl |= 4; w.u8(fl);
  if (a1?.possible) w.u8(a1.type);
  if (a2?.possible) w.u8((a2.usable ? 1 : 0) | (a2.recharging ? 2 : 0) | (a2.active ? 4 : 0));
  new BitGroup().bool(false).bool(false).bool(false).bool(false).bool(false).bool(false).bool(false).write(w);   // 1v1 flags x4, hasHealthStat, spectatingDead, isInfected
  w.u8(0).u8(0);                                              // a0_0x5b04d4, number of 1v1 invites
  w.u8(h.water).u8(0).u32(h.xp).u8(0).u8(0);                  // waterBar, ?, xp, ?, tree list flag
  w.u32(h.timer ?? 0).string(h.status ?? "");
  w.u16(news.length); for (const n of news) writeNewObj2020(w, n, gameMode);
  w.u16(upds.length); for (const u of upds) writeUpdObj2020(w, u);
  w.u16(removed.length); for (const r of removed) { w.u32(r.id); if (r.killer) w.u8(1).u32(r.killer); else w.u8(0); }
  return w.done();
}
