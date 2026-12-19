/** Sandbox command layer (Task 19). It does NOT contain a second game: every command mutates the same `Game` engine instance
 *  that normal servers run, through `game.rules` and the public Game API. Tasks 20-23 add spawning/world/player/config commands here. */
import { Game, DEFAULT_RULES, CLIENT_COMPATIBLE, modKey, type Rules, type BotBehavior, type Entity } from "./game.js";
import { byName, canon, progOf } from "../../gameplay/src/data.js";
import { choicesFor, chooseUpgrade } from "../../gameplay/src/rules.js";
import type { GameServer } from "./net.js";

export class SandboxError extends Error { constructor(public status: number, m: string) { super(m); } }
const RULE_KEYS: Record<keyof Rules, "boolean" | "number"> = { paused: "boolean", peaceful: "boolean", xpMultiplier: "number", invulnerable: "boolean" };

export class Sandbox {
  constructor(private srv: GameServer) { if (srv.game.mode !== "sandbox") throw new SandboxError(403, "not_a_sandbox_server"); }
  private get game(): Game { return this.srv.game; }
  status() {
    const g = this.game;
    return { mode: g.mode, tick: g.tick, seed: g.world.config.seed, world: { width: g.world.config.width, height: g.world.config.height }, rules: { ...g.rules },
      players: [...g.players.values()].map(p => ({ id: p.id, bot: !!p.bot, name: p.name, alive: p.alive, animal: p.prog.name, tier: p.prog.tier, xp: Math.floor(p.prog.xp), x: Math.round(p.x), y: Math.round(p.y) })),
      food: g.food.size, ai: g.ai.length, connections: this.srv.connectionCount };
  }
  setRules(patch: Record<string, unknown>) {
    const next: Rules = { ...this.game.rules };
    for (const [k, v] of Object.entries(patch)) {
      const t = RULE_KEYS[k as keyof Rules]; if (!t) throw new SandboxError(400, `unknown_rule:${k}`);
      if (typeof v !== t || (t === "number" && !(Number.isFinite(v as number) && (v as number) >= 0 && (v as number) <= 1000))) throw new SandboxError(400, `bad_value:${k}`);
      (next as any)[k] = v;
    }
    this.game.rules = next; return next;
  }
  resetRules() { this.game.rules = { ...DEFAULT_RULES }; return this.game.rules; }
  /** New world (optionally new seed). Connected clients are disconnected and reconnect into the fresh world. */
  resetWorld(seed?: number) {
    if (seed !== undefined && !Number.isInteger(seed)) throw new SandboxError(400, "bad_seed");
    const s = seed ?? this.game.world.config.seed, rules = this.game.rules, mods = this.game.animalMods;
    this.srv.kickAll(); this.srv.game = new Game({ seed: s }, "sandbox"); this.srv.game.rules = rules; this.srv.game.animalMods = mods; return { seed: s };
  }

  // ---- Task 20: animals ----
  private animal(name: unknown) {
    const a = typeof name === "string" ? byName.get(canon(name)) : undefined;
    if (!a || a.tier === null || a.aiCreature) throw new SandboxError(400, "unknown_animal"); return a;
  }
  private entity(id: unknown): Entity {
    const e = this.game.players.get(Number(id)); if (!e) throw new SandboxError(404, "unknown_player"); return e;
  }
  private num(v: unknown, lo: number, hi: number, field: string, dflt?: number) {
    if (v === undefined && dflt !== undefined) return dflt; if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw new SandboxError(400, `bad_value:${field}`); return v;
  }
  /** Parents of an animal: `upgradesFrom` is null for the low tiers in the recovered data, so also search the evolvesInto lists. */
  private parents(name: string): string[] { const c = canon(name); return [...progOf.values()].filter(p => p.evolvesInto?.some(n => canon(n) === c)).map(p => p.animal); }
  private enterXp(name: string): number {
    const p = progOf.get(canon(name)); if (p?.xpToEnter != null) return p.xpToEnter;
    const th = this.parents(name).map(n => progOf.get(canon(n))?.xpToEvolve).filter((x): x is number => typeof x === "number"); return th.length ? Math.min(...th) : 0;
  }
  animals() {
    return [...byName.values()].filter(a => a.tier !== null && !a.aiCreature).sort((a, b) => a.tier! - b.tier! || a.name.localeCompare(b.name)).map(a => {
      const p = progOf.get(canon(a.name)), m = this.game.animalMods.get(modKey(a.name));
      return { name: a.name, tier: a.tier, biome: a.biome, xpToEnter: p ? this.enterXp(a.name) : null, xpToEvolve: p?.xpToEvolve ?? null, evolvesInto: p?.evolvesInto ?? [], clientVisible: CLIENT_COMPATIBLE(a.name), mods: m ?? null };
    });
  }
  /** Spawn server-controlled animals (bots). `near` = player id to place them around, else x/y, else random on land. */
  spawn(o: { animal?: unknown; count?: unknown; x?: unknown; y?: unknown; near?: unknown; behavior?: unknown }) {
    const a = this.animal(o.animal), count = this.num(o.count, 1, 50, "count", 1), beh = (o.behavior ?? "wander") as BotBehavior;
    if (beh !== "idle" && beh !== "wander") throw new SandboxError(400, "bad_value:behavior");
    if (this.game.players.size + count > 400) throw new SandboxError(409, "too_many_entities");
    const { width: W, height: H } = this.game.world.config; let cx: number, cy: number;
    if (o.near !== undefined) { const e = this.entity(o.near); cx = e.x; cy = e.y; }
    else if (o.x !== undefined || o.y !== undefined) { cx = this.num(o.x, 0, W, "x"); cy = this.num(o.y, 0, H, "y"); }
    else { const l = this.game.world.spawn.land; cx = l.x; cy = l.y; }
    const ids: number[] = [];
    for (let i = 0; i < count; i++) { const ang = (i / count) * Math.PI * 2, r = count > 1 ? 120 + 40 * Math.floor(i / 8) : 0;
      ids.push(this.game.spawnBot(a.name, Math.min(W, Math.max(0, cx + Math.cos(ang) * r)), Math.min(H, Math.max(0, cy + Math.sin(ang) * r)), beh).id); }
    return { spawned: ids };
  }
  despawn(o: { id?: unknown; all?: unknown }) {
    const bots = [...this.game.players.values()].filter(p => p.bot); let n = 0;
    for (const b of bots) if (o.all === true || b.id === o.id) { this.game.leave(b.id); n++; }
    if (!n && o.all !== true) throw new SandboxError(404, "unknown_bot"); return { removed: n };
  }
  /** Make player `id` the chosen animal at the start of its tier (XP set to the threshold for entering it). */
  select(id: unknown, animal: unknown) {
    const e = this.entity(id), a = this.animal(animal); e.prog = { name: a.name, tier: a.tier!, xp: this.enterXp(a.name), pendingChoices: null };
    if (e.bot) e.name = a.name; e.invulnUntilTick = this.game.tick + 50; return { id: e.id, animal: e.prog.name, tier: e.prog.tier, xp: e.prog.xp, clientVisible: CLIENT_COMPATIBLE(a.name) };
  }
  /** Evolve one step now (ignores the XP threshold). `animal` must be a legal evolution unless force:true. */
  evolve(id: unknown, animal?: unknown, force = false) {
    const e = this.entity(id), opts = choicesFor(e.prog.name);
    if (animal === undefined) { if (!opts.length) throw new SandboxError(409, "max_tier"); return this.select(id, (opts.find(o => CLIENT_COMPATIBLE(o.name)) ?? opts[0]).name); }
    const a = this.animal(animal); if (!force && !opts.some(o => canon(o.name) === canon(a.name))) throw new SandboxError(409, "not_an_evolution");
    return this.select(id, a.name);
  }
  devolve(id: unknown) {
    const e = this.entity(id), from = this.parents(e.prog.name); if (!from.length) throw new SandboxError(409, "min_tier"); return this.select(id, from[0]);
  }
  /** Per-animal customisation read by the engine (speed / body size multipliers). */
  setAnimalConfig(animal: unknown, cfg: { speedMul?: unknown; radiusMul?: unknown }) {
    const a = this.animal(animal), prev = this.game.animalMods.get(modKey(a.name)) ?? { speedMul: 1, radiusMul: 1 };
    const next = { speedMul: this.num(cfg.speedMul, 0.1, 10, "speedMul", prev.speedMul), radiusMul: this.num(cfg.radiusMul, 0.25, 8, "radiusMul", prev.radiusMul) };
    if (next.speedMul === 1 && next.radiusMul === 1) this.game.animalMods.delete(modKey(a.name)); else this.game.animalMods.set(modKey(a.name), next); return { animal: a.name, mods: next };
  }
  resetAnimalConfig(animal?: unknown) { if (animal === undefined) this.game.animalMods.clear(); else this.game.animalMods.delete(modKey(this.animal(animal).name)); return { ok: true }; }
}
