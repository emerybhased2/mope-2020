import { FOOD } from "../../food/src/data.js";
import { canEat } from "../../food/src/food.js";
import { ROSTER, byName, canon, progOf } from "../../gameplay/src/data.js";
import { relation } from "../../gameplay/src/rules.js";
import { AI_CLIENT_ID, CLIENT_COMPATIBLE, clientAnimalId, radiusOf, type Entity, type Game } from "./game.js";
import { FOOD_OTYPE, OTYPE, encodeAnimalChanged, encodeLeaderboard, encodePlayerCount, encodeUpgradeMenu, encodeWorldUpdate, type NewObj, type UpdObj } from "./wire.js";
import type { Buffer } from "node:buffer";

export const VIEW_HYSTERESIS = 1.15;
export const VIEW_RADIUS = 1800;   // reconstructed: client viewport at zoom 1 is ~1280x720 world units; margin for the largest animals
const DYNAMIC = (o: number) => o === OTYPE.animal;

/** Per-connection replication state: which object ids the client currently knows. */
const usingAb = (o?: { ab?: { active: boolean }[]; abAnimal?: string; prog: { name: string } }) => !!(o?.ab && o.abAnimal === o.prog.name && o.ab.some(x => x.active));
export class Session {
  /** set when the client authenticated with an account token (opcode 250) */ accountId?: string; accountNick?: string; /** a life is in progress and not yet reported */ lifeOpen = false; lastChat = 0; rateStart = 0; rateCount = 0;
  /** equipped skins by animal name (from the account) and what this connection was last told about each entity */ skins: Record<string, string> = {}; skinSent = new Map<number, string>();
  known = new Set<number>(); lastAnimal = ""; menuOpen = false; lastRank = 0;
  constructor(public id: number) {}
  reset() { this.known.clear(); this.skinSent.clear(); this.lastAnimal = ""; this.menuOpen = false; }
}

export function animalLists(tier: number) {
  const pred: number[] = [], prey: number[] = [];
  for (const a of ROSTER) { if (a.aiCreature || a.tier === null || !CLIENT_COMPATIBLE(a.name)) continue; const r = relation(tier, a.tier); const id = clientAnimalId(a.name)!; if (r === "prey") prey.push(id); else if (r === "predator") pred.push(id); }
  return { predators: pred, prey };
}
export function animalChangedPacket(e: Entity, downgraded = false): Buffer {
  const { predators, prey } = animalLists(e.prog.tier), p = progOf.get(canon(e.prog.name));
  const edibleObjects = FOOD.filter(f => canEat(f, e.prog.tier) && FOOD_OTYPE[f.key]).map(f => FOOD_OTYPE[f.key]);
  return encodeAnimalChanged({ type: clientAnimalId(e.prog.name) ?? 1, downgraded, ownId: e.id, nextXp: p?.xpToEvolve ?? 0, predators, prey, tailBitable: predators, edibleObjects });
}
const xpPct = (e: Entity) => { const p = progOf.get(canon(e.prog.name)); const lo = p?.xpToEnter ?? 0, hi = p?.xpToEvolve; return !hi ? 100 : Math.max(0, Math.min(100, Math.round(((e.prog.xp - lo) / (hi - lo)) * 100))); };

/** Build this tick's packets for one connection (world update first, then any event packets). */
/** upgrade-menu button colour = the "variant" byte the 2018 client reads as biomeNum: 0 green (land), 1 blue (ocean), 2 grey (arctic). Decoded from the client, delta #47. */
export const menuBiome = (name: string): 0 | 1 | 2 => { const b = byName.get(canon(name))?.biome; return b === "ocean" ? 1 : b === "arctic" ? 2 : 0; };
export function buildTick(game: Game, e: Entity, s: Session): Buffer[] {
  const out: Buffer[] = [], R = game.gameplay.viewRadius, near = (x: number, y: number, pad = 0, id = -1) => (x - e.x) ** 2 + (y - e.y) ** 2 <= ((s.known.has(id) ? R * VIEW_HYSTERESIS : R) + pad) ** 2;   // already-known objects leave at 1.15R: no flicker at the edge
  if (e.alive && s.lastAnimal !== e.prog.name) { out.push(animalChangedPacket(e)); s.lastAnimal = e.prog.name; }
  if (e.alive && e.prog.pendingChoices && !s.menuOpen) {
    const ch = e.prog.pendingChoices.filter(CLIENT_COMPATIBLE).map(n => ({ animal: clientAnimalId(n)!, variant: menuBiome(n) }));
    if (ch.length) { out.push(encodeUpgradeMenu(0, 15, ch)); s.menuOpen = true; }
  }
  if (s.menuOpen && !e.prog.pendingChoices) { out.push(encodeUpgradeMenu(5, 0, [])); s.menuOpen = false; }

  const added: NewObj[] = [], updated: UpdObj[] = [], visible = new Set<number>();
  const animalObj = (id: number, name: string, type: number, x: number, y: number, rad: number, hide = false, hp = 100, god = false, angle = 0) => {
    visible.add(id);
    if (!s.known.has(id)) added.push({ id, otype: OTYPE.animal, x, y, rad, animal: { type, name } });
    else updated.push({ id, x, y, rad, hpPct: hp < 100 ? Math.max(0, Math.round(hp)) : undefined, animal: { name, angleDeg: angle, biome: 0, flags: { invincible: god || (id === e.id && e.invulnUntilTick > game.tick), usingAbility: usingAb(game.players.get(id)) }, type } });
    void hide;
  };
  for (const o of game.statics) {
    const big = !!o.rect; if (!big && !near(o.x, o.y, o.rad, o.id)) continue;
    visible.add(o.id); if (!s.known.has(o.id)) added.push({ id: o.id, otype: o.otype, x: o.x, y: o.y, rad: o.rad, rect: o.rect, riverSpec: o.riverSpec });
  }
  for (const f of game.foodNear(e.x, e.y, R * VIEW_HYSTERESIS)) { if (!s.known.has(f.id) && !near(f.x, f.y)) continue; const ot = FOOD_OTYPE[f.type]; if (!ot) continue; visible.add(f.id); if (!s.known.has(f.id)) added.push({ id: f.id, otype: ot, x: f.x, y: f.y, rad: 12 }); }
  for (const p of game.players.values()) if (p.alive && (p.id === e.id || near(p.x, p.y, 0, p.id))) animalObj(p.id, p.name, clientAnimalId(p.prog.name) ?? 1, p.x, p.y, game.radiusFor(p), false, p.hp, !!p.god, p.angle);
  for (const c of game.ai) if (AI_CLIENT_ID[c.type] !== undefined && near(c.x, c.y, 0, 1_000_000_000 + c.id)) animalObj(1_000_000_000 + c.id, "", AI_CLIENT_ID[c.type] ?? 45, c.x, c.y, radiusOf(2), false, 100, false, c.angle * 180 / Math.PI);
  const removed = [...s.known].filter(id => !visible.has(id)).map(id => ({ id }));
  s.known = visible;
  out.unshift(encodeWorldUpdate({ camX: e.x, camY: e.y, zoom: 1, hud: e.alive ? { waterPct: 100, xp: Math.floor(e.prog.xp), xpPct: xpPct(e), abilities: game.abilityHud(e) } : undefined, added, updated, removed }));
  return out;
}
export function broadcastInfo(game: Game): Buffer[] {
  const live = [...game.players.values()].filter(p => p.alive).sort((a, b) => b.prog.xp - a.prog.xp);
  return [encodePlayerCount([...game.players.values()].filter(p => !p.bot).length), encodeLeaderboard(0, live.slice(0, 10).map((p, i) => ({ rank: i + 1, name: p.name, score: Math.floor(p.prog.xp) })))];
}
export { byName };
