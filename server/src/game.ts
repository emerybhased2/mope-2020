import { DragonFire } from "./dragonfire.js";
import { generateWorld, biomeAt, encodeMapInfo, Rng, type World, type WorldConfig } from "../../world-generation/src/index.js";
import { rollForm, formCoins } from "./seasonal.js";
import { spawnFood, canEat, xpFor, SPAWNABLE_FOOD, type FoodItem } from "../../food/src/food.js";
import { FOOD, AI_TYPES } from "../../food/src/data.js";
import { spawnAi, stepAi, type AiCreature } from "../../food/src/ai.js";
import { spawnAnimal, gainXp, relation, killReward, respawn, respawnWithXp, chooseUpgrade, type Player as Progress } from "../../gameplay/src/rules.js";
import { ROSTER, byName, canon, progOf } from "../../gameplay/src/data.js";
import { OTYPE } from "./wire.js";
import { Abilities, type AbState } from "./abilities.js";

export const TICK_HZ = 25;
/** Reconstructed physics (NOT sourced): world units per tick, body radius by tier, pickup radius of food/AI. */
export const PHYS = { baseSpeed: 6.5, speedPerTier: 0.12, minSpeed: 3, radiusBase: 18, radiusPerTier: 2.6, foodRadius: 12, aiRadius: 18, foodRespawnTicks: TICK_HZ * 30,
  /** Task 18 collision model (reconstructed, NOT sourced): hills are solid for every animal, mud slows, peers (neither can eat the other) push each other apart. */
  mudSpeed: 0.6, bodyOverlap: 0.7 } as const;
/** World environment settings read by the one engine; defaults equal the PHYS constants. The sandbox may change them (Task 21). */
export interface Environment { foodRespawnSeconds: number; mudSpeed: number; foodEnabled: boolean; biomeFoodMul: Record<string, number> }
export const DEFAULT_ENV: Readonly<Environment> = { foodRespawnSeconds: PHYS.foodRespawnTicks / TICK_HZ, mudSpeed: PHYS.mudSpeed, foodEnabled: true, biomeFoodMul: {} };
export const speedOf = (tier: number) => Math.max(PHYS.minSpeed, PHYS.baseSpeed - PHYS.speedPerTier * tier);
export const radiusOf = (tier: number) => PHYS.radiusBase + PHYS.radiusPerTier * tier;
export const modKey = (name: string) => canon(name);

export type GameMode = "normal" | "sandbox";
/** Rule switches read by the ONE engine. In normal mode they are fixed at defaults; sandbox mode lets the control API change them (Tasks 19-23). */
export interface Rules { paused: boolean; peaceful: boolean; xpMultiplier: number; invulnerable: boolean }
export const DEFAULT_RULES: Readonly<Rules> = { paused: false, peaceful: false, xpMultiplier: 1, invulnerable: false };

export type BotBehavior = "idle" | "wander";
export interface AnimalMods { speedMul: number; radiusMul: number }
/** Tunable gameplay values (Task 23). Defaults reproduce the constants they replace. */
export interface Gameplay { spawnInvulnSeconds: number; predationRange: number; bodyOverlap: number; viewRadius: number; foodXpMultiplier: number; foodXp: Record<string, number> }
export const DEFAULT_GAMEPLAY: Readonly<Gameplay> = { spawnInvulnSeconds: 3, predationRange: 1, bodyOverlap: PHYS.bodyOverlap, viewRadius: 1800, foodXpMultiplier: 1, foodXp: {} };
export interface AbilityCfg { enabled: boolean; cooldownMul: number; durationMul: number }

export interface Entity { /** dragon fire state */ burnUntil?: number; burnOwner?: number; fireReadyTick?: number; firing?: boolean; fireEnergy?: number; /** Black Dragon APEX KILLS wheel: victims killed per wheel animal id (reset on respawn) */ apex?: Map<number, number>; /** ability slots (decoded modern cooldown/duration table), reset when the animal changes */ ab?: AbState[]; abAnimal?: string; /** equipped shop skin item id for the current animal (account-linked players only) */ skin?: string | null; /** Dec-2020 rare form of the current animal (delta #41) */ form?: string | null; formAnimal?: string; /** coins earned by kill rewards this life */ bonusCoins?: number; bot?: BotBehavior; /** heading in degrees (0 = +x), updated while moving */ angle: number; /** Sandbox admin state (Task 22): hp is a display percentage (the original damage model is unknown, nothing lowers it in normal play), god = cannot be eaten, frozen = cannot move */ hp: number; god?: boolean; frozen?: boolean; id: number; name: string; prog: Progress; x: number; y: number; tx: number; ty: number; alive: boolean; spectating: boolean; kills: number; invulnUntilTick: number; keptXp: number; deathReason: number; upgradeQueuedTick: number }
export type GameEvent = { type: "ate"; id: number; food: string; xp: number } | { type: "killed"; killer: number; victim: number } | { type: "levelup"; id: number; choices: string[] };

export interface StaticObj { id: number; otype: number; x: number; y: number; rad: number; rect?: { w: number; h: number }; riverSpec?: number; biome: number }
/** 2018 client roster ids (animals-2018.json). Desert animals have provisional ids >= 1000 and cannot be shown by the 2018 client. */
export const clientAnimalId = (name: string): number | null => { const a = byName.get(canon(name)); return a && (a.id < 100 || canon(name) === "king dragon") ? a.id : null; };
export const KING_DRAGON_ID = 100;   // client animal id (the 2020 client's "King Dragon"); only reachable by completing the APEX KILLS wheel
/** Animals the 2018 client can show (its roster ends at id 61). The 2020 client also knows ids 68-100 (monsters, Phoenix, desert Giant Scorpion/Pterodactyl); King Dragon is earned, never offered. */
export const CLIENT_COMPATIBLE = (name: string) => { const id = clientAnimalId(name); return id !== null && id <= 61 && canon(name) !== "king dragon"; };
export const CLIENT_COMPATIBLE_2020 = (name: string) => clientAnimalId(name) !== null && canon(name) !== "king dragon";
/** Two Black Dragons are the same tier (so normally neutral) but the APEX wheel needs a Black Dragon kill: the one with more XP (ties: lower id) can eat the other. Invented rule; the wiki only says they hurt each other. */
export const dragonDuel = (a: Entity, b: Entity) => canon(a.prog.name) === "black dragon" && canon(b.prog.name) === "black dragon" && (a.prog.xp > b.prog.xp || (a.prog.xp === b.prog.xp && a.id < b.id));
/** The wheel's 13 slots in the order the client reads them from s2c 59 type 1 (46 Black Dragon, 71/73/70/72 monsters, 95, 68 Phoenix, 14 Dragon, 53 T-Rex, 24 Kraken, 61 King Crab, 32 Yeti, 96). */
export const APEX_WHEEL = [46, 71, 73, 70, 72, 95, 68, 14, 53, 24, 61, 32, 96] as const;
export const apexCounts = (e: Entity) => APEX_WHEEL.map(id => Math.min(255, e.apex?.get(id) ?? 0));
export const AI_CLIENT_ID: Record<string, number> = { snail: 45, lemming: 60, chipmunk_ai: 33, duck: 58, duckling: 59 };   // the 2018 client only knows ids <= 61
/** the 2020 client's own animal ids for every AI creature (food/ai-creatures-2020.json, written by tools/add_ai_animals.rb) */
export const AI_CLIENT_ID_2020: Record<string, number> = Object.fromEntries(AI_TYPES.map(t => [t.key, t.client2020AnimalId ?? AI_CLIENT_ID[t.key] ?? 45]));

/** numeric spatial-hash key (cell indices may be slightly negative near the map edge); avoids per-lookup string building */
const gridKey = (i: number, j: number) => (i + 1024) * 4096 + (j + 1024);
export class Game {
  readonly world: World; readonly mode: GameMode; rules: Rules = { ...DEFAULT_RULES }; env: Environment = { ...DEFAULT_ENV, biomeFoodMul: {} }; gameplay: Gameplay = { ...DEFAULT_GAMEPLAY, foodXp: {} };
  /** Per-ability settings keyed by ability id. Stored and exposed; the engine implements no abilities yet, so nothing reads them (documented limitation). */
  abilityCfg = new Map<number, AbilityCfg>(); abilities = new Abilities(); abilityEvents: { id: number; slot: number; ms: number }[] = []; tick = 0; events: GameEvent[] = [];
  readonly players = new Map<number, Entity>(); food = new Map<number, FoodItem>(); ai: AiCreature[];
  readonly statics: StaticObj[] = [];
  private nextId = 1; private rng: Rng; private foodRespawn: { atTick: number; type: string; biome: string }[] = []; private grid = new Map<number, number[]>();
  /** which animals this front end can show (the 2020 server sets CLIENT_COMPATIBLE_2020) */ compat: (name: string) => boolean = CLIENT_COMPATIBLE;
  constructor(cfg: Partial<WorldConfig> = {}, mode: GameMode = "normal") {
    this.mode = mode;
    this.world = generateWorld(cfg); this.rng = new Rng((cfg.seed ?? 1) ^ 0xabcdef);
    for (const f of spawnFood(this.world)) this.food.set(f.id, f); this.nextId = this.food.size + 1; this.ai = spawnAi(this.world); this.rebuildGrid(); this.buildStatics();
  }
  /** Sandbox per-animal overrides (Task 20). Empty in normal mode, so every value below reduces to the plain tier formulas. */
  animalMods = new Map<string, AnimalMods>();
  speedFor(e: Entity) { return speedOf(e.prog.tier) * (this.animalMods.get(modKey(e.prog.name))?.speedMul ?? 1); }
  radiusFor(e: Entity) { return radiusOf(e.prog.tier) * (this.animalMods.get(modKey(e.prog.name))?.radiusMul ?? 1); }
  /** A server-controlled animal (sandbox): same Entity as a player, no connection. Auto-evolves, is removed when killed. */
  spawnBot(animal: string, x: number, y: number, behavior: BotBehavior = "wander"): Entity {
    const e = this.join(animal, false), a = byName.get(canon(animal))!; e.prog = { name: a.name, tier: a.tier!, xp: progOf.get(canon(animal))?.xpToEnter ?? 0, pendingChoices: null };
    e.x = e.tx = x; e.y = e.ty = y; e.bot = behavior; e.name = a.name; return e;
  }
  private pendingEvents: GameEvent[] = [];
  readonly fire = new DragonFire(this);
  pushEvent(ev: GameEvent) { this.pendingEvents.push(ev); }
  /** Kill an entity out of band (admin); the death packet goes out with the next tick. */
  killEntity(id: number, killer = 0): boolean {
    const e = this.players.get(id); if (!e || !e.alive) return false;
    e.alive = false; e.deathReason = 1; e.keptXp = respawn(e.prog).xp; this.pendingEvents.push({ type: "killed", killer, victim: id }); return true;
  }
  // ---- world administration primitives (Task 21; used by the sandbox, harmless otherwise) ----
  addFood(type: string, x: number, y: number): FoodItem {
    if (!SPAWNABLE_FOOD(type)) throw new Error("unknown_food"); const f: FoodItem = { id: this.nextId++, type, x, y }; this.food.set(f.id, f); this.rebuildGrid(); return f;
  }
  removeFoodWhere(pred: (f: FoodItem) => boolean): number { let n = 0; for (const f of [...this.food.values()]) if (pred(f)) { this.food.delete(f.id); n++; } if (n) this.rebuildGrid(); return n; }
  /** Throw away all food and scatter a fresh set using the biome multipliers; all food gets new ids. */
  rescatterFood(): number {
    this.food.clear(); this.foodRespawn = [];
    for (const f of spawnFood(this.world, this.world.config.seed ^ this.tick, b => this.env.biomeFoodMul[b] ?? 1)) { f.id = this.nextId++; this.food.set(f.id, f); }
    this.rebuildGrid(); return this.food.size;
  }
  setAi(perBiome: Record<string, number>) { this.ai = spawnAi(this.world, perBiome, this.world.config.seed ^ this.tick); }
  get playerCount() { return [...this.players.values()].filter(p => p.alive).length; }

  join(name: string, spectating: boolean): Entity {
    const sp = this.world.spawn.land, id = this.nextId++;
    const e: Entity = { id, name: name.replace(/[<>]/g, "").slice(0, 20) || "Mope", prog: spawnAnimal("Mouse"), x: this.rng.range(sp.x - sp.w / 2, sp.x + sp.w / 2), y: this.rng.range(sp.y - sp.h / 2, sp.y + sp.h / 2), tx: 0, ty: 0, alive: !spectating, spectating, kills: 0, invulnUntilTick: this.tick + Math.round(this.gameplay.spawnInvulnSeconds * TICK_HZ), keptXp: 0, hp: 100, angle: 0, deathReason: 0, upgradeQueuedTick: -1 };
    e.tx = e.x; e.ty = e.y; this.players.set(id, e); return e;
  }
  /** A spectator who presses Play becomes a live Mouse. */
  /** (Re)roll the rare form whenever the animal changes. Uses the game rng so worlds stay seed-deterministic. */
  /** own stream so rare-form rolls never perturb the world/spawn rng sequence */ private formRng = new Rng(0x2020d3c);
  private syncForm(p: Entity) { if (p.formAnimal !== p.prog.name) { p.formAnimal = p.prog.name; p.form = rollForm(p.prog.name, () => this.formRng.next()); } }
  play(id: number, name: string) { const e = this.players.get(id); if (!e) return; if (e.spectating || !e.alive) { e.spectating = false; e.alive = true; e.apex = undefined; e.hp = 100; e.kills = 0; e.bonusCoins = 0; e.name = name.replace(/[<>]/g, "").slice(0, 20) || e.name; e.prog = e.keptXp > 0 ? respawnWithXp(e.keptXp, "Mouse", this.compat) : spawnAnimal("Mouse"); e.keptXp = 0; const sp = this.world.spawn.land; e.x = e.tx = this.rng.range(sp.x - sp.w / 2, sp.x + sp.w / 2); e.y = e.ty = this.rng.range(sp.y - sp.h / 2, sp.y + sp.h / 2); e.invulnUntilTick = this.tick + TICK_HZ * 3; } }
  leave(id: number) { this.players.delete(id); }
  setTarget(id: number, x: number, y: number) { const e = this.players.get(id); if (e?.alive) { e.tx = x; e.ty = y; } }
  mapBlock() { return encodeMapInfo(this.world); }

  reindex() { this.rebuildGrid(); }
  private rebuildGrid() { this.grid.clear(); for (const f of this.food.values()) { const k = gridKey(f.x / 200 | 0, f.y / 200 | 0); (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(f.id); } }
  foodNear(x: number, y: number, r: number): FoodItem[] { return this.nearbyFood(x, y, r); }
  private nearbyFood(x: number, y: number, r: number): FoodItem[] {
    const out: FoodItem[] = []; const cx = x / 200 | 0, cy = y / 200 | 0, n = Math.ceil(r / 200), r2 = r * r;
    for (let i = cx - n; i <= cx + n; i++) for (let j = cy - n; j <= cy + n; j++) { const cell = this.grid.get(gridKey(i, j)); if (!cell) continue; for (let k = 0; k < cell.length; k++) { const f = this.food.get(cell[k]); if (f && (f.x - x) ** 2 + (f.y - y) ** 2 <= r2) out.push(f); } }
    return out;
  }
  private inWater(x: number, y: number) { const w = this.world; return w.rivers.some(r => Math.abs(x - r.x) <= r.w / 2 && Math.abs(y - r.y) <= r.h / 2) || w.lakes.some(l => (l.x - x) ** 2 + (l.y - y) ** 2 <= l.r * l.r); }
  /** ability timing for living animals; (re)initialised when the animal changes */
  stepAbilities(live: Entity[]) {
    const now = this.tick * 1000 / TICK_HZ;
    for (const p of live) {
      this.syncForm(p); if (p.abAnimal !== p.prog.name) { p.abAnimal = p.prog.name; p.ab = this.abilities.fresh(); }
      const defs = this.abilities.defs(p.prog.name);
      for (let i = 0; i < 2; i++) { const d = defs[i]; if (!d) continue; const ms = this.abilities.tick(d, p.ab![i], now); if (ms) this.abilityEvents.push({ id: p.id, slot: i, ms }); }
    }
  }
  /** c2s 21 (slot 0) / 20 (slot 1) */
  abilityInput(id: number, slot: 0 | 1, pressed: boolean) {
    const e = this.players.get(id); if (!e?.alive || this.rules.paused) return; if (e.abAnimal !== e.prog.name) { e.abAnimal = e.prog.name; e.ab = this.abilities.fresh(); }
    this.fire.input(e, slot, pressed); const d = this.abilities.defs(e.prog.name)[slot]; if (!d) return; const ms = this.abilities.input(d, e.ab![slot], pressed, this.tick * 1000 / TICK_HZ); if (ms) this.abilityEvents.push({ id, slot, ms });
  }
  /** HUD view for the owner: `possible` per slot + usable/recharging/active */
  abilityHud(e: Entity) {
    const defs = this.abilities.defs(e.prog.name), now = this.tick * 1000 / TICK_HZ, st = e.abAnimal === e.prog.name ? e.ab! : this.abilities.fresh();
    return defs.map((d, i) => d ? { possible: true, usable: this.abilities.ready(st[i], now), recharging: !st[i].active && now < st[i].cdEnd, active: st[i].active } : { possible: false, usable: false, recharging: false, active: false });
  }
  step(): void {
    this.tick++; this.events = this.pendingEvents; this.pendingEvents = []; if (this.rules.paused) return; const { width: W, height: H } = this.world.config;
    const live = [...this.players.values()].filter(p => p.alive);
    for (const p of live) if (p.bot === "wander" && (this.tick + p.id) % 75 === 0) { const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(200, 900); p.tx = Math.min(W, Math.max(0, p.x + Math.cos(a) * d)); p.ty = Math.min(H, Math.max(0, p.y + Math.sin(a) * d)); }
    for (const p of live) if (!p.frozen) {                     // movement toward the mouse target, clamped to the map
      const inMud = this.world.mud.some(m => (m.x - p.x) ** 2 + (m.y - p.y) ** 2 <= m.r * m.r);
      const terr = inMud ? "mud" : this.inWater(p.x, p.y) ? "water" : "land", cm = this.abilities.terrainMul(p.prog.name, terr);   // decoded per-species overrides (crab, elephant, bear ...)
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), s = Math.min(d, this.speedFor(p) * (cm ?? (inMud ? this.env.mudSpeed : 1)));
      if (d > 1) { p.angle = Math.atan2(dy, dx) * 180 / Math.PI; p.x = Math.min(W, Math.max(0, p.x + (dx / d) * s)); p.y = Math.min(H, Math.max(0, p.y + (dy / d) * s)); }
    }
    this.stepAbilities(live); this.fire.step(live);
    this.collide(live, W, H);
    for (const p of live) {                                    // eat food
      const R = this.radiusFor(p) + PHYS.foodRadius;
      for (const f of this.nearbyFood(p.x, p.y, R)) {
        const t = FOOD.find(x => x.key === f.type)!; if (!canEat(t, p.prog.tier)) continue;
        const xp = xpFor(t, p.prog.tier) * this.gameplay.foodXpMultiplier * (this.gameplay.foodXp[f.type] ?? 1); this.eatFood(f); this.award(p, xp); this.events.push({ type: "ate", id: p.id, food: f.type, xp });
      }
    }
    for (const c of this.ai) {                                 // AI creatures wander/flee, can be eaten
      stepAi(c, this.world, live.map(p => ({ x: p.x, y: p.y, tier: p.prog.tier })), this.rng);
      const t = AI_TYPES.find(a => a.key === c.type)!;
      for (const p of live) if (canEat(t, p.prog.tier) && (p.x - c.x) ** 2 + (p.y - c.y) ** 2 <= (this.radiusFor(p) + PHYS.aiRadius) ** 2) {
        this.award(p, xpFor(t, p.prog.tier)); this.events.push({ type: "ate", id: p.id, food: c.type, xp: xpFor(t, p.prog.tier) });
        const sp = this.world.biomes.find(b => b.biome === t.biomes[0])!; c.x = this.rng.range(sp.x - sp.w / 2, sp.x + sp.w / 2); c.y = this.rng.range(sp.y - sp.h / 2, sp.y + sp.h / 2); break;
      }
    }
    for (const a of live) for (const b of live) {              // predator eats prey on contact (tail-bites/HP: Task 14+)
      if (this.rules.peaceful || a === b || !a.alive || !b.alive || this.rules.invulnerable || b.god || b.invulnUntilTick > this.tick || a.invulnUntilTick > this.tick) continue;
      if ((relation(a.prog.tier, b.prog.tier) === "prey" || dragonDuel(a, b)) && Math.hypot(a.x - b.x, a.y - b.y) < (this.radiusFor(a) * 0.8 + this.radiusFor(b) * 0.2) * this.gameplay.predationRange) {
        this.award(a, killReward(b.prog)); a.kills++; this.apexKill(a, b); a.bonusCoins = (a.bonusCoins ?? 0) + formCoins(b.form); b.alive = false; b.deathReason = 1; b.keptXp = respawn(b.prog).xp; this.events.push({ type: "killed", killer: a.id, victim: b.id });
      }
    }
    for (const p of [...this.players.values()]) if (p.bot && !p.alive) this.players.delete(p.id);   // dead bots vanish
    this.foodRespawn = this.foodRespawn.filter(r => { if (r.atTick > this.tick) return true; this.spawnOne(r.type, r.biome); return false; });
  }
  /** Server-authoritative collisions; clients only ever see the resulting positions (the 2018 protocol has no client prediction). */
  private collide(live: Entity[], W: number, H: number) {
    const clamp = (p: Entity) => { p.x = Math.min(W, Math.max(0, p.x)); p.y = Math.min(H, Math.max(0, p.y)); };
    for (const p of live) for (const h of this.world.hills) {          // hills: push out to the rim
      let dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy); const min = h.r + this.radiusFor(p) * 0.5;
      if (d < 1e-6) { dx = 1; dy = 0; d = 1; }                              // dead centre: push out along +x
      if (d < min) { p.x = h.x + (dx / d) * min; p.y = h.y + (dy / d) * min; }
    }
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j]; if (relation(a.prog.tier, b.prog.tier) !== "neutral") continue;
      let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d < 1e-6) { dx = 1; dy = 0; d = 1e-6; } const min = (this.radiusFor(a) + this.radiusFor(b)) * this.gameplay.bodyOverlap;
      if (d < min) { const k = (min - d) / 2 / d; a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k; }
    }
    for (const p of live) clamp(p);
  }
  private buildStatics() {
    const add = (o: Omit<StaticObj, "id" | "biome"> & { biome?: number }) => this.statics.push({ id: this.nextId++, biome: 0, ...o });
    const kind = { land: OTYPE.land, ocean: OTYPE.ocean, arctic: OTYPE.arctic, desert: OTYPE.desert } as Record<string, number>;   // desert = reconstructed object type 70, drawn by client patches C7/C8 (delta #37)
    for (const b of this.world.biomes) if (kind[b.biome]) add({ otype: kind[b.biome], x: b.x, y: b.y, rad: 1, rect: { w: b.w, h: b.h } });
    for (const b of this.world.beaches) add({ otype: OTYPE.beach, x: b.x, y: b.y, rad: 1, rect: { w: b.w, h: b.h } });
    for (const r of this.world.rivers) add({ otype: OTYPE.river, x: r.x, y: r.y, rad: 1, rect: { w: r.w, h: r.h }, riverSpec: r.spec });
    for (const c of this.world.hills) add({ otype: OTYPE.hill, x: c.x, y: c.y, rad: c.r });
    for (const c of this.world.mud) add({ otype: OTYPE.mud, x: c.x, y: c.y, rad: c.r });
    for (const c of this.world.lakes) add({ otype: OTYPE.lake, x: c.x, y: c.y, rad: c.r });
  }
  /** Black Dragon only: record the victim on the APEX wheel; once every slot has a kill the player becomes a King Dragon. */
  apexKill(hunter: Entity, victim: Entity) {
    if (canon(hunter.prog.name) !== "black dragon") return;
    const id = clientAnimalId(victim.prog.name); if (id !== null) this.apexRecord(hunter, id);
  }
  /** Count one kill of wheel animal `id` for a Black Dragon (ids outside the wheel are ignored). */
  apexRecord(hunter: Entity, id: number) {
    if (canon(hunter.prog.name) !== "black dragon" || !(APEX_WHEEL as readonly number[]).includes(id)) return;
    (hunter.apex ??= new Map()).set(id, (hunter.apex.get(id) ?? 0) + 1);
    if (apexCounts(hunter).every(n => n > 0)) { hunter.prog.name = byName.get(canon("King Dragon"))!.name; hunter.apex = undefined; hunter.invulnUntilTick = this.tick + TICK_HZ * 2; }
  }
  /** Pick upgrade choice `index` from the pending menu (client c2s 24). Returns the new animal name or null. */
  pickUpgrade(id: number, index: number): string | null {
    const e = this.players.get(id); const c = e?.prog.pendingChoices?.filter(this.compat); if (!e || !e.alive || !c || index < 0 || index >= c.length) return null;
    chooseUpgrade(e.prog, c[index]); e.invulnUntilTick = this.tick + TICK_HZ * 2; return e.prog.name;
  }
  /** After death the client sees the death screen; pressing Play calls play(). The kept-XP rule lives in gameplay `respawn`. */
  respawnPreview(id: number) { const e = this.players.get(id); return e ? respawn(e.prog) : null; }

  award(p: Entity, xp: number, raw = false) { if (!raw) xp *= this.rules.xpMultiplier; const before = p.prog.pendingChoices; gainXp(p.prog, xp); if (p.bot && p.prog.pendingChoices) { const c = p.prog.pendingChoices.find(this.compat) ?? p.prog.pendingChoices[0]; chooseUpgrade(p.prog, c); p.name = p.prog.name; return; } if (!before && p.prog.pendingChoices) this.events.push({ type: "levelup", id: p.id, choices: p.prog.pendingChoices }); }
  private eatFood(f: FoodItem) { this.food.delete(f.id); const biome = biomeAt(this.world, f.x, f.y) ?? "land"; if (this.env.foodEnabled && (this.env.biomeFoodMul[biome] ?? 1) > 0) this.foodRespawn.push({ atTick: this.tick + Math.round(this.env.foodRespawnSeconds * TICK_HZ), type: f.type, biome }); const k = gridKey(f.x / 200 | 0, f.y / 200 | 0); this.grid.set(k, (this.grid.get(k) ?? []).filter(i => i !== f.id)); }
  private spawnOne(type: string, biome: string) {
    const b = this.world.biomes.find(x => x.biome === biome); if (!b) return;
    const f: FoodItem = { id: this.nextId++, type, x: this.rng.range(b.x - b.w / 2, b.x + b.w / 2), y: this.rng.range(b.y - b.h / 2, b.y + b.h / 2) };
    this.food.set(f.id, f); const k = gridKey(f.x / 200 | 0, f.y / 200 | 0); (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(f.id);
  }
}
