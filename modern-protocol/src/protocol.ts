// Modern protocol facade: schema lookup, packet framing and the raw (non-schema) record formats.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { BitWriter, BitReader, Schema, V, encodeBody, decodeBody, writeBody } from "./codec.js";
const here = path.dirname(fileURLToPath(import.meta.url));
export const schemas = JSON.parse(fs.readFileSync(path.resolve(here, "../../schemas.json"), "utf8")) as { tables: { outer: Record<string, Schema>; update: Record<string, Schema>; clientEncode: Record<string, Schema> } };

/** Server -> client opcodes (outer packets). Names inferred from the client's handlers; see docs/MODERN-PROTOCOL.md. */
export const S2C = { chatOrMessage: 7, broadcast: 25, observeTarget: 33, death: 35, spawned: 40, spawnChoices: 41, reportResult: 48, pong: 47,
  updateBatch: 63, lobbyState: 112, ban: 114, protocolHello: 129, ping: 184, resumeGrant: 201, evalScript: 205, adminPlayers: 221 } as const;
/** Client -> server opcodes. */
export const C2S = { adminMinutes: 0, observe: 15, spawn: 30, adminDuration: 34, report: 50, arenaAnswer: 60, adminMsg: 61, camera: 74, adminMode: 77, adminAny: 78,
  attack: 88, join: 98, auth: 99, pointer: 114, viewport: 116, pingReply: 148, ping: 96, spectate: 12, stopSpectate: 153 } as const;
/** Entity-update record ids inside a batch (63). Schema'd ones are in tables.update; raw ones are written by hand. */
export const UPD = { xp: 21, resource: 20, oxygen: 53, coins: 24, cooldown: 148, canUseAbility: 125, serverMessage: 163, camera: 214, apexes: 235, destroyEntity: 94,
  becomeStatic: 175, becomeDynamic: 200, chatMessage: 29, animalName: 36, gems: 138, questCounters: 166, arenaRequest: 209,
  createEntity: 213, position: 25, leaderboard: 204, minimap: 236 } as const;
export const ENTITY = { animal: 0, food: 1, ability: 2, tree: 3, hill: 4, rock: 5, hole: 6, puddle: 7, mud: 8, lake: 9, river: 10, volcano: 11, island: 12, bush: 13 } as const;
export const WORLD = { width: 8500, height: 7500 };   // union of the client's built-in biome rectangles (_D.biomes)

export const outer = (id: number, obj: Record<string, V> = {}): Uint8Array => { const s = schemas.tables.outer[id]; const b = s ? encodeBody(s, obj) : new Uint8Array(0); const o = new Uint8Array(b.length + 1); o[0] = id; o.set(b, 1); return o; };
export const updateBody = (id: number, obj: Record<string, V>): Uint8Array => encodeBody(schemas.tables.update[id], obj);
export function decodeClient(buf: Uint8Array): { id: number; body: Record<string, V> } {
  const id = buf[0], s = schemas.tables.clientEncode[id]; if (!s) throw new Error(`unknown client opcode ${id}`);
  return { id, body: decodeBody(s, buf.subarray(1)) };
}

/** A tick's worth of updates: groups of same-id records. Wire: [63][u32 time] then repeat { u16 id, u16 count, count x { u8 len | 255,u16 len; payload } } */
export class Batch {
  private groups = new Map<number, Uint8Array[]>();
  add(id: number, payload: Uint8Array) { let g = this.groups.get(id); if (!g) this.groups.set(id, (g = [])); g.push(payload); return this; }
  get empty() { return this.groups.size === 0; }
  encode(timeMs: number): Uint8Array {
    const w = new BitWriter(); w.u8(S2C.updateBatch); w.u32(timeMs);
    for (const [id, items] of this.groups) {
      w.u16(id); w.u16(items.length);
      for (const p of items) { if (p.length >= 255) { w.u8(255); w.u16(p.length); } else w.u8(p.length); for (const b of p) w.u8(b); }
    }
    return w.bytes();
  }
}
export const toWorld16 = (v: number, max: number) => Math.max(0, Math.min(65535, Math.round((v / max) * 65535)));
export { BitWriter, BitReader };
