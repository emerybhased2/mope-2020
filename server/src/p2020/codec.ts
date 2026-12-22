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

/** oType a food gets on the 2020 wire. Ids <= 70 are shared with the 2018 numbering (wire.ts FOOD_OTYPE); the desert foods we invented as 71-80 collide with real 2020 types,
 *  so they map to the client's own classes (Cactus 82, Melon 91, MelonSlice 92, DateFruit 90, CactusPear 93, Orange 95, AloeveraPlant 96, AloeveraLeaf 97; none carries custom data).
 *  plankton / mushroom_bush have no 2020 class and are not sent. */
export const DESERT_FOOD_OTYPE_2020: Record<string, number> = { date: 90, orange: 95, cactus_pear: 93, melon: 91, melon_slice: 92, aloevera: 96, aloevera_leaf: 97, cactus: 82 };
export function foodOType2020(type: string, base: Record<string, number>): number | undefined { const d = DESERT_FOOD_OTYPE_2020[type]; if (d) return d; const b = base[type]; return b && b <= 70 ? b : undefined; }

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

/** c2s 19: u8 op, str text (u16 n + n bytes, no NUL). */
export function decodeChat(msg: Uint8Array): string { const r = new Reader32(msg); r.u8(); return r.string(400); }
/** Chat text policy shared with the 2018 server: control characters and angle brackets stripped, trimmed, 80 characters max. */
export function sanitizeChat(t: string): string { return t.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 80); }
/** s2c 19: u8 op, u32 objectId (the speaker's animal), str text. The client shows it as a bubble above that object. */
export const encodeChat2020 = (id: number, text: string) => new Writer().u8(OP2020.CHAT).u32(id).string(text).done();
/** Extra ability/key inputs. Client key map (a0_0x415889): space=21 (hold), W=20 (hold), 26/27 = one-shot taps, S=28, E=29, D=30 (held, 1=down 0=up). */
/** c2s 52 `u8 0`: ask for a 1v1. c2s 53 `u8 action (1 accept, 0 reject, 2 ignore), u8 requestId`. c2s 56 (no body): leave spectate mode. */
export function decode1v1Reply(msg: Uint8Array): { action: "accept" | "reject" | "ignore"; reqId: number } { return { action: msg[1] === 1 ? "accept" : msg[1] === 2 ? "ignore" : "reject", reqId: msg[2] ?? 0 }; }
/** s2c 56: `u8 on` toggles the client's spectate mode (shows a BACK button that sends c2s 56). */
export const encodeSpectateMode = (on: boolean) => Buffer.from([56, on ? 1 : 0]);
/** s2c 58: banner text for 3.5 s: `u8 fontSize, str text`. */
export const encodeBanner = (size: number, text: string) => new Writer().u8(58).u8(size).string(text).done();
/** s2c 59 custom player interface; a second packet while one is open closes it. type 1 "APEX KILLS": `u8 type, u8 seconds, 13x u8 animalId`; others (2 main ability, 3 passive): `u8 type, u8 seconds, u8 selected, 3x u8`. */
export function encodePlayerInterface(type: number, seconds: number, values: number[]): Buffer { const w = new Writer().u8(59).u8(type).u8(seconds); for (const v of values) w.u8(v); return w.done(); }
export const encodePlayerInterfaceClose = (type: number) => Buffer.from([59, type]);
export const ABILITY_KEY_OPS = { RUN: 21, ABILITY2: 20, TAP_A: 26, TAP_B: 27, S: 28, E: 29, D: 30 } as const;
export function decodeKeyOp(msg: Uint8Array): { op: number; pressed: boolean } { return { op: msg[0], pressed: msg.length >= 2 ? msg[1] === 1 : true }; }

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
  /** minimap decorations in world units (rect = centre + size, circle = centre + radius); missing = none */
  rivers?: { x: number; y: number; w: number; h: number }[]; lakes?: { x: number; y: number; r: number }[]; iceLakes?: { x: number; y: number; r: number }[]; oases?: { x: number; y: number; r: number }[]; mud?: { x: number; y: number; r: number }[];
  /** green circles (group 6), red berry-spot dots (group 8), dark forest rectangles (group 12) */
  hills?: { x: number; y: number; r: number }[]; berries?: { x: number; y: number }[]; sand?: { x: number; y: number; r: number }[]; forests?: { x: number; y: number; w: number; h: number }[];
}
/** s2c 3: join/respawn state + the minimap description (client a0_0x6dfe91). Minimap decoration groups are written empty. */
export function encodeMap(o: { spectating: boolean; map: MapInfo; gameMode: number; camX: number; camY: number; zoom: number }): Buffer {
  const m = o.map, w = new Writer().u8(OP2020.MAP).u8(o.spectating ? 1 : 0).u16(m.width).u16(m.height).u8(o.gameMode).u16(o.camX * 4).u16(o.camY * 4).u16(o.zoom * 1000);
  w.u16(m.ocean[0]).u16(m.ocean[1]).u16(m.snow[0]).u16(m.snow[1]).u16(m.desert[0]).u16(m.desert[1]).u16(m.land[0]).u16(m.land[1]);
  // 12 minimap groups (client a0_0x6dfe91). 1 water rects `u16 w,h,cx,cy` (world units); 2 `u8 r/5,u16 x,u16 y`; 3 lakes / 4 mud / 5 ice / 6 / 7 `u8 x,u8 y,u8 r/5` (x,y in 1/200 of the map);
  // 8 / 9 `u8 x,u8 y` fixed-size dots; 10 / 11 like 3; 12 forest rects like 1. Rivers go to 1, lakes to 3, mud to 4, arctic ponds to 5, desert oases to 11; the rest stay empty.
  const cell = (v: number, size: number) => Math.max(0, Math.min(255, Math.round(v / size * 200))), rad = (r: number) => Math.max(0, Math.min(255, Math.round(r / 5)));
  const rivers = m.rivers ?? [], lakes = m.lakes ?? [], mud = m.mud ?? [];
  w.u16(rivers.length); for (const r of rivers) w.u16(r.w).u16(r.h).u16(r.x).u16(r.y);
  w.u16(0);
  const circles = (cs: { x: number; y: number; r: number }[]) => { w.u16(cs.length); for (const c of cs) w.u8(cell(c.x, m.width)).u8(cell(c.y, m.height)).u8(rad(c.r)); };
  circles(lakes); circles(mud); circles(m.iceLakes ?? []);   // 3 lakes, 4 mud, 5 arctic ponds (ice blue)
  circles(m.hills ?? []);                                      // 6 hills / bushes (green)
  circles(m.sand ?? []);                                       // 7 desert dunes (sand)
  w.u16((m.berries ?? []).length); for (const b of m.berries ?? []) w.u8(cell(b.x, m.width)).u8(cell(b.y, m.height));   // 8 berry spots (red dots)
  w.u16(0); w.u16(0);                                          // 9 blue dots, 10
  circles(m.oases ?? []);                                      // 11 desert oases (teal)
  w.u16((m.forests ?? []).length); for (const f of m.forests ?? []) w.u16(f.w).u16(f.h).u16(f.x).u16(f.y);   // 12 forest rectangles (dark green)
  return w.done();
}
export const encodeAlive = () => Buffer.from([OP2020.ALIVE]);
/** s2c 18: "you are this animal now" (id of the player object, ability/upgrade availability lists are 4 x (u8 n, n x u8 1-based ids)). */
export function encodeAnimal(o: { animalType: number; species: number; kind: number; myId: number; score: number }): Buffer {
  const w = new Writer().u8(OP2020.ANIMAL).u8(o.animalType).u8(o.species).u8(o.kind).u32(o.myId).u32(o.score);
  for (let i = 0; i < 4; i++) w.u8(0);
  return w.done();
}

/** Extra fields some animal classes append after the shared animal data (read from each class's readCustomData_*; written as zeros). Widths in bytes. */
export const ANIMAL_EXTRA_NEW: Record<number, number[]> = { 69: [4], 58: [1], 77: [1], 89: [1], 32: [1], 46: [1], 72: [1], 95: [1], 96: [1], 100: [1, 1, 2] };   // 72 Ice Monster `u8 nCrystals` (we send 0), 95 Giant Scorpion `u8 poison`, 96 Pterodactyl `u8 isGliding`
/** Dragons (46 Black Dragon `u8 lava`; 100 King Dragon `u8 lava, u8 canUseTailslap, u16 tailState*100`) are sent full: lava 100 (wings/nostrils drawn at full strength), tail slap ready, tail at rest. */
const DRAGON_EXTRA: Record<number, number[]> = { 46: [100], 100: [100, 1, 0] };
function writeExtra(w: Writer, widths: number[] | undefined, secondary: number) {
  const v = DRAGON_EXTRA[secondary]; if (!v) return writeZeros(w, widths);
  w.u8(v[0]); if (secondary === 100) w.u8(v[1]).u16(v[2]);
}
/** Update-time extras per secondary type, from each class's readCustomData_onUpdate. Conditional/variable ones are written by writeAnimalExtraUpd:
 *  29 (octopus-like, a0_0x394681) `if usingAbility: u8 isAnimal, u16 objType`; 72 (crystal-bearer) `u8 n, n x {i16 x*100, i16 y*100, u16 rad*100, u16 angle*100}`;
 *  76 (disguise) `if usingAbility && !flying: u16 animalType, u8 species`. */
const ANIMAL_EXTRA_UPD_FIXED: Record<number, number[]> = { 58: [1], 77: [1], 89: [1], 32: [1], 46: [1], 95: [1], 96: [1], 100: [1, 1, 2], 106: [1, 1, 1] };
export function writeAnimalExtraUpd(w: Writer, secondary: number, f: Partial<Record<AnimalFlag2020, boolean>>) {
  if (secondary === 29) { if (f.usingAbility) writeZeros(w, [1, 2]); }
  else if (secondary === 72) w.u8(0);
  else if (secondary === 76) { if (f.usingAbility && !f.flying) writeZeros(w, [2, 1]); }
  else writeExtra(w, ANIMAL_EXTRA_UPD_FIXED[secondary], secondary);
}
const writeZeros = (w: Writer, widths: number[] | undefined) => { for (const n of widths ?? []) for (let i = 0; i < n; i++) w.u8(0); };
export interface NewObj2020 { rect?: { w: number; h: number }; riverSpec?: number; id: number; otype: number; secondary?: number; x: number; y: number; rad: number; biome?: number; species?: number; angle?: number; seasonId?: number; animal?: { nick: string; species: number; subSpecies: number; premiumSkin: number; skinTheme: number; team?: number } }
export function writeNewObj2020(w: Writer, o: NewObj2020, gameMode = 0) {
  w.u8(o.otype); if (SECONDARY_TYPE_OTYPES.has(o.otype)) w.u8(o.secondary ?? 0);
  w.u32(o.id).u32(o.rad * 4).u16(o.x * 4).u16(o.y * 4).u8(o.biome ?? 0).u8(o.species ?? 0);
  const hasAngle = o.angle !== undefined; new BitGroup().bool(false).bool(!!o.rect).bool(hasAngle).write(w);
  if (o.rect) w.u16(o.rect.w).u16(o.rect.h);
  if (hasAngle) w.u8(Math.round(o.angle! / 2)); w.u8(o.seasonId ?? 1);
  // per-type custom data (client classes' readCustomData_onNewlyVisible)
  if (o.otype === 10) w.u8(0);                                  // lake: isDeathLake
  else if (o.otype === 40) w.u8(o.riverSpec ?? 0).u16(o.rect?.h ?? 0);   // river: specType, stream height
  else if (o.otype === 70 || o.otype === 18) w.u8(o.species ?? 0);   // Fire / FireBall: speciesType
  if (o.otype === OT.animal) { const a = o.animal!; w.string(a.nick).u8(a.species).u8(a.subSpecies).u8(a.premiumSkin).u8(a.skinTheme); if (gameMode === 3) w.u8(a.team ?? 0); writeExtra(w, ANIMAL_EXTRA_NEW[o.secondary ?? 0], o.secondary ?? 0); }
}
export interface UpdObj2020 { secondary?: number; id: number; otype: number; x: number; y: number; rad: number; hp?: number; hurt?: boolean; angle?: number;   // angle in degrees, only sent when the object was announced with an angle
  animal?: { specType?: number; specType2?: number; angle: number; clientId?: number; biome: number; flags?: Partial<Record<AnimalFlag2020, boolean>>; wins?: number; playerNum?: number } }
export function writeUpdObj2020(w: Writer, o: UpdObj2020) {
  w.u32(o.id).u16(o.x * 4).u16(o.y * 4).u32(o.rad * 10).u8(0);
  if (o.otype !== OT.animal && o.otype !== 14) w.u8(0).u8(0);   // specType2 + flying: every update of a non-animal object carries them (client worldUpd_readMsgUpdate)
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
    writeAnimalExtraUpd(w, o.secondary ?? 0, f);
  }
}

export interface Invite1v1 { id: number; from: string; aniType: number; wins: number; rank: number; kills: number; seconds: number }
export interface WorldHeader { invites?: Invite1v1[]; can1v1?: boolean; camX: number; camY: number; zoom: number; xp: number; water: number; timer?: number; status?: string; abilities?: { a1?: { possible: boolean; usable: boolean; recharging: boolean; active: boolean; type: number }; dive?: { possible: boolean; usable: boolean; recharging: boolean; active: boolean } } }
/** s2c 4. Header (client a0_0xbd6458) + new/updated/removed objects; the game-mode "interface tail" is empty in normal mode (0). */
export function encodeWorld(h: WorldHeader, news: NewObj2020[], upds: UpdObj2020[], removed: { id: number; killer?: number }[], gameMode = 0): Buffer {
  const w = new Writer().u8(OP2020.WORLD).u16(h.camX * 4).u16(h.camY * 4).u16(h.zoom * 1000);
  new BitGroup().bool(false).bool(false).write(w);            // game-wide flags: no admin overlay, no "king of the arena" marker
  w.u8(0);                                                    // golf-hole style markers (a0_0x5cefa4): none
  const a1 = h.abilities?.a1, a2 = h.abilities?.dive;
  let fl = 0; if (a1?.possible) fl |= 2 | (a1.usable ? 16 : 0) | (a1.recharging ? 32 : 0) | (a1.active ? 64 : 0); if (a2?.possible) fl |= 4; w.u8(fl);
  if (a1?.possible) w.u8(a1.type);
  if (a2?.possible) w.u8((a2.usable ? 1 : 0) | (a2.recharging ? 2 : 0) | (a2.active ? 4 : 0));
  const inv = h.invites ?? [];
  new BitGroup().bool(false).bool(false).bool(h.can1v1 ?? false).bool(false).bool(false).bool(false).bool(false).write(w);   // 1v1: viewingInvite, ?, can1v1, disable1v1Button; hasHealthStat, spectatingDead, isInfected
  w.u8(0).u8(inv.length);                                     // a0_0x5b04d4, number of 1v1 invites
  for (const i of inv) w.u8(i.id).string(i.from).u8(i.aniType).u8(i.wins).u8(i.rank).u8(i.kills).u16(Math.round(i.seconds * 100));
  w.u8(h.water).u8(0).u32(h.xp).u8(0).u8(0);                  // waterBar, ?, xp, ?, tree list flag
  w.u32(h.timer ?? 0).string(h.status ?? "");
  w.u16(news.length); for (const n of news) writeNewObj2020(w, n, gameMode);
  w.u16(upds.length); for (const u of upds) writeUpdObj2020(w, u);
  w.u16(removed.length); for (const r of removed) { w.u32(r.id); if (r.killer) w.u8(1).u32(r.killer); else w.u8(0); }
  return w.done();
}

/** s2c 8: leaderboard. */
export function encodeLeaderboard2020(myRank: number, rows: { rank: number; name: string; score: number }[]): Buffer {
  const w = new Writer().u8(OP2020.LEADERBOARD).u16(myRank).u8(rows.length); for (const r of rows) w.u16(r.rank).string(r.name).u32(r.score); return w.done();
}
export const encodePlayers2020 = (n: number) => new Writer().u8(OP2020.PLAYERS).u16(n).done();
/** s2c 14: you died (cause ids: 1 eaten, 2 tail bite, 4 thirst, 13 burning, 27 air, 28 lava, 29 energy). */
export const encodeDeath2020 = (cause: number, score: number, killer: string) => new Writer().u8(OP2020.DEATH).u8(cause).u32(score).string(killer).done();
export interface MenuChoice { animal: number; biome: number; species?: number; subSpecies?: number; premiumSkin?: number; skinTheme?: number }
/** s2c 24: upgrade menu. type 0 = menu (1 = 1v1-style variant), 5 closes it. Layout of the closing form is the bare opcode + type byte. */
export function encodeUpgradeMenu2020(type: number, seasonId: number, seconds: number, choices: MenuChoice[]): Buffer {
  const w = new Writer().u8(OP2020.UPGRADE_MENU).u8(type); if (type > 1) return w.done();
  w.u8(seasonId).u8(seconds).u8(choices.length);
  for (const c of choices) w.u8(c.animal).u8(c.biome).u8(c.species ?? 0).u8(c.subSpecies ?? 0).u8(c.premiumSkin ?? 0).u8(c.skinTheme ?? 0); return w.done();
}
