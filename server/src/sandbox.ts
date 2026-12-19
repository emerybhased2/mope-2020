/** Sandbox command layer (Task 19). It does NOT contain a second game: every command mutates the same `Game` engine instance
 *  that normal servers run, through `game.rules` and the public Game API. Tasks 20-23 add spawning/world/player/config commands here. */
import { Game, DEFAULT_RULES, DEFAULT_ENV, CLIENT_COMPATIBLE, modKey, type Rules, type BotBehavior, type Entity } from "./game.js";
import { byName, canon, progOf } from "../../gameplay/src/data.js";
import { FOOD, AI_TYPES } from "../../food/src/data.js";
import { SPAWNABLE_FOOD } from "../../food/src/food.js";
import { biomeAt, DEFAULT_CONFIG, type Biome, type WorldConfig } from "../../world-generation/src/index.js";
import { choicesFor, chooseUpgrade } from "../../gameplay/src/rules.js";
import type { GameServer } from "./net.js";
import * as St from "./settings.js";
import { SettingsError, type SettingsDoc, SettingsStore } from "./settings.js";

export class SandboxError extends Error { constructor(public status: number, m: string) { super(m); } }
const RULE_KEYS: Record<keyof Rules, "boolean" | "number"> = { paused: "boolean", peaceful: "boolean", xpMultiplier: "number", invulnerable: "boolean" };

export interface AuditEntry { at: number; action: string; args: unknown; ok: boolean; result?: unknown; error?: string }
export class Sandbox {
  audit: AuditEntry[] = [];
  /** Run an admin action and record it (last 200 kept). */
  private run<T>(action: string, args: unknown, f: () => T): T {
    const rec: AuditEntry = { at: Date.now(), action, args, ok: true };
    try { const r = f(); rec.result = r; return r; } catch (e) { rec.ok = false; rec.error = (e as Error).message; throw e; } finally { this.audit.push(rec); if (this.audit.length > 200) this.audit.shift(); }
  }
  store?: SettingsStore;
  constructor(private srv: GameServer, dataDir?: string) { if (dataDir) this.store = new SettingsStore(dataDir); if (srv.game.mode !== "sandbox") throw new SandboxError(403, "not_a_sandbox_server"); }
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
  /** New world (optionally new seed), same generation config. Connected clients are disconnected and reconnect into the fresh world. */
  resetWorld(seed?: number) {
    if (seed !== undefined && !Number.isInteger(seed)) throw new SandboxError(400, "bad_seed");
    const r = this.generate(seed === undefined ? {} : { seed }); return { seed: r.config.seed, ...r };
  }
  /** Rebuild the world from a (partial) generation config; rules, per-animal config and environment settings carry over. */
  generate(patch: Record<string, unknown>) {
    const cur = this.game.world.config, next: WorldConfig = { ...cur, counts: { ...cur.counts } };
    for (const [k, v] of Object.entries(patch)) {
      if (k === "seed") { if (!Number.isInteger(v)) throw new SandboxError(400, "bad_seed"); next.seed = v as number; }
      else if (k === "width" || k === "height") { if (!Number.isInteger(v) || (v as number) < 3000 || (v as number) > 20000) throw new SandboxError(400, `bad_value:${k}`); next[k] = v as number; }
      else if (k === "desert") { if (typeof v !== "boolean") throw new SandboxError(400, "bad_value:desert"); next.desert = v; }
      else if (k === "counts") {
        if (!v || typeof v !== "object") throw new SandboxError(400, "bad_value:counts");
        for (const [c, n] of Object.entries(v as object)) { if (!(c in DEFAULT_CONFIG.counts)) throw new SandboxError(400, `unknown_count:${c}`); if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > 2000) throw new SandboxError(400, `bad_value:counts.${c}`); (next.counts as any)[c] = n; }
      } else throw new SandboxError(400, `unknown_setting:${k}`);
    }
    const old = this.game, g = new Game(next, "sandbox"); g.rules = old.rules; g.animalMods = old.animalMods; g.env = old.env; g.gameplay = old.gameplay; g.abilityCfg = old.abilityCfg; if (Object.keys(g.env.biomeFoodMul).length) g.rescatterFood();
    this.srv.kickAll(); this.srv.game = g; return { config: next };
  }
  // ---- Task 21: world administration ----
  worldInfo() {
    const g = this.game, w = g.world, foodBy: Record<string, Record<string, number>> = {}, aiBy: Record<string, number> = {};
    for (const f of g.food.values()) { const b = biomeAt(w, f.x, f.y) ?? "none"; ((foodBy[b] ??= {})[f.type] = (foodBy[b][f.type] ?? 0) + 1); }
    for (const c of g.ai) aiBy[c.type] = (aiBy[c.type] ?? 0) + 1;
    return { config: w.config, biomes: w.biomes, counts: { hills: w.hills.length, mud: w.mud.length, lakes: w.lakes.length, rivers: w.rivers.length, beaches: w.beaches.length, berrySpots: w.berrySpots.length },
      environment: g.env, food: { total: g.food.size, byBiome: foodBy, types: FOOD.filter(f => SPAWNABLE_FOOD(f.key)).map(f => ({ key: f.key, biomes: f.biomes })) }, ai: { total: g.ai.length, byType: aiBy, types: AI_TYPES.map(a => ({ key: a.key, biomes: a.biomes })) } };
  }
  setEnvironment(patch: Record<string, unknown>) {
    const e = { ...this.game.env, biomeFoodMul: { ...this.game.env.biomeFoodMul } };
    for (const [k, v] of Object.entries(patch)) {
      if (k === "foodRespawnSeconds") e.foodRespawnSeconds = this.num(v, 1, 3600, k);
      else if (k === "mudSpeed") e.mudSpeed = this.num(v, 0.05, 2, k);
      else if (k === "foodEnabled") { if (typeof v !== "boolean") throw new SandboxError(400, "bad_value:foodEnabled"); e.foodEnabled = v; }
      else throw new SandboxError(400, `unknown_setting:${k}`);
    }
    this.game.env = e; return e;
  }
  resetEnvironment() { this.game.env = { ...DEFAULT_ENV, biomeFoodMul: {} }; return this.game.env; }
  private biomeName(b: unknown): Biome { if (typeof b !== "string" || !this.game.world.biomes.some(x => x.biome === b)) throw new SandboxError(400, "unknown_biome"); return b as Biome; }
  /** Per-biome food density multiplier (0 = no food and no respawn there). Re-scatters ALL food, so manually placed food is lost. */
  setBiomeFood(biome: unknown, multiplier: unknown) {
    const b = this.biomeName(biome), m = this.num(multiplier, 0, 10, "multiplier"); const e = this.game.env; e.biomeFoodMul = { ...e.biomeFoodMul, [b]: m }; if (m === 1) delete e.biomeFoodMul[b];
    return { biome: b, multiplier: m, food: this.game.rescatterFood() };
  }
  rescatterFood() { return { food: this.game.rescatterFood() }; }
  /** Place food: `count` items of `type` at (x,y) ± radius, or uniformly over `biome`. */
  spawnFood(o: { type?: unknown; count?: unknown; x?: unknown; y?: unknown; radius?: unknown; biome?: unknown }) {
    if (typeof o.type !== "string" || !SPAWNABLE_FOOD(o.type)) throw new SandboxError(400, "unknown_food");
    const n = this.num(o.count, 1, 500, "count", 1), { width: W, height: H } = this.game.world.config, rng = (a: number, b: number) => a + Math.random() * (b - a), ids: number[] = [];
    if (o.biome !== undefined) { const bs = this.game.world.biomes.filter(x => x.biome === this.biomeName(o.biome)); for (let i = 0; i < n; i++) { const r = bs[i % bs.length]; ids.push(this.game.addFood(o.type, rng(r.x - r.w / 2, r.x + r.w / 2), rng(r.y - r.h / 2, r.y + r.h / 2)).id); } }
    else { const x = this.num(o.x, 0, W, "x"), y = this.num(o.y, 0, H, "y"), rad = this.num(o.radius, 0, 3000, "radius", n > 1 ? 150 : 0);
      for (let i = 0; i < n; i++) { const a = rng(0, Math.PI * 2), d = Math.sqrt(Math.random()) * rad; ids.push(this.game.addFood(o.type, Math.min(W, Math.max(0, x + Math.cos(a) * d)), Math.min(H, Math.max(0, y + Math.sin(a) * d))).id); } }
    return { spawned: ids.length, ids: ids.slice(0, 50) };
  }
  clearFood(o: { type?: unknown; biome?: unknown }) {
    const w = this.game.world, t = o.type === undefined ? undefined : String(o.type), b = o.biome === undefined ? undefined : this.biomeName(o.biome);
    if (t !== undefined && !SPAWNABLE_FOOD(t)) throw new SandboxError(400, "unknown_food");
    return { removed: this.game.removeFoodWhere(f => (t === undefined || f.type === t) && (b === undefined || biomeAt(w, f.x, f.y) === b)) };
  }
  /** Replace the AI creature population: creatures per biome (0-200 each). */
  setAiPopulation(perBiome: unknown) {
    if (!perBiome || typeof perBiome !== "object") throw new SandboxError(400, "bad_value:perBiome");
    const out: Record<string, number> = { ocean: 0, arctic: 0, land: 0, desert: 0 };
    for (const [k, v] of Object.entries(perBiome as object)) { if (!(k in out)) throw new SandboxError(400, "unknown_biome"); out[k] = this.num(v, 0, 200, `perBiome.${k}`); }
    this.game.setAi(out); return { ai: this.game.ai.length, perBiome: out };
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

  // ---- Task 22: player administration ----
  playerInfo(id: unknown) {
    const e = this.entity(id), p = progOf.get(canon(e.prog.name));
    return { id: e.id, name: e.name, bot: !!e.bot, alive: e.alive, spectating: e.spectating, animal: e.prog.name, tier: e.prog.tier, xp: Math.floor(e.prog.xp), xpToEvolve: p?.xpToEvolve ?? null, pendingChoices: e.prog.pendingChoices,
      hp: e.hp, god: !!e.god, frozen: !!e.frozen, kills: e.kills, x: Math.round(e.x), y: Math.round(e.y), connected: !e.bot && this.srv.isConnected(e.id) };
  }
  /** Set (xp) or change (delta) XP of a player/bot. Crossing the evolve threshold opens the normal upgrade menu; lowering XP never devolves. 0..10,000,000. */
  setXp(id: unknown, o: { xp?: unknown; delta?: unknown }) {
    return this.run("xp", { id, ...o }, () => {
      const e = this.entity(id); if ((o.xp === undefined) === (o.delta === undefined)) throw new SandboxError(400, "give_xp_or_delta");
      const next = o.xp !== undefined ? this.num(o.xp, 0, 10_000_000, "xp") : e.prog.xp + this.num(o.delta, -10_000_000, 10_000_000, "delta");
      e.prog.xp = Math.min(10_000_000, Math.max(0, next)); this.game.award(e, 0, true); return { id: e.id, xp: Math.floor(e.prog.xp), pendingChoices: e.prog.pendingChoices };
    });
  }
  /** Health is a display percentage in this reconstruction (damage model unrecovered): 0 kills. */
  setHealth(id: unknown, pct: unknown) {
    return this.run("health", { id, pct }, () => { const e = this.entity(id), v = this.num(pct, 0, 100, "health"); e.hp = v; if (v === 0) this.game.killEntity(e.id); return { id: e.id, hp: e.hp, alive: e.alive }; });
  }
  heal(id: unknown) { return this.setHealth(id, 100); }
  kill(id: unknown) { return this.run("kill", { id }, () => { const e = this.entity(id); if (!this.game.killEntity(e.id)) throw new SandboxError(409, "not_alive"); return { id: e.id, alive: false }; }); }
  /** Bring a dead player/bot back with the normal respawn rule (kept XP). */
  revive(id: unknown) { return this.run("revive", { id }, () => { const e = this.entity(id); if (e.alive) throw new SandboxError(409, "already_alive"); this.game.play(e.id, e.name); e.invulnUntilTick = this.game.tick + 75; return { id: e.id, alive: e.alive, xp: Math.floor(e.prog.xp), animal: e.prog.name }; }); }
  setGod(id: unknown, on: unknown) { return this.run("god", { id, on }, () => { const e = this.entity(id); if (typeof on !== "boolean") throw new SandboxError(400, "bad_value:on"); e.god = on; return { id: e.id, god: on }; }); }
  setFrozen(id: unknown, on: unknown) { return this.run("freeze", { id, on }, () => { const e = this.entity(id); if (typeof on !== "boolean") throw new SandboxError(400, "bad_value:on"); e.frozen = on; e.tx = e.x; e.ty = e.y; return { id: e.id, frozen: on }; }); }
  /** Teleport to (x,y) or next to another entity (`to`). The movement target is reset so the animal stays there. */
  teleport(id: unknown, o: { x?: unknown; y?: unknown; to?: unknown }) {
    return this.run("teleport", { id, ...o }, () => {
      const e = this.entity(id), { width: W, height: H } = this.game.world.config; let x: number, y: number;
      if (o.to !== undefined) { const t = this.entity(o.to); x = t.x + 60; y = t.y; } else { x = this.num(o.x, 0, W, "x"); y = this.num(o.y, 0, H, "y"); }
      e.x = e.tx = Math.min(W, Math.max(0, x)); e.y = e.ty = Math.min(H, Math.max(0, y)); return { id: e.id, x: Math.round(e.x), y: Math.round(e.y) };
    });
  }
  kick(id: unknown) { return this.run("kick", { id }, () => { const e = this.entity(id); if (e.bot) throw new SandboxError(409, "is_bot"); if (!this.srv.kickPlayer(e.id)) throw new SandboxError(409, "not_connected"); return { id: e.id, kicked: true }; }); }
  /** Text command front-end for the same actions: `xp 5 +100`, `xp 5 =2000`, `tp 5 100 200`, `tp 5 @7`, `hp 5 50`, `heal 5`, `kill 5`, `revive 5`, `god 5 on`, `freeze 5 off`, `kick 5`, `evolve 5`, `animal 5 Fox`. */
  command(line: unknown) {
    if (typeof line !== "string" || line.length > 200) throw new SandboxError(400, "bad_command");
    const [cmd, ...a] = line.trim().split(/\s+/), id = a[0] === undefined ? undefined : Number(a[0]); const flag = (v?: string) => v === "on" ? true : v === "off" ? false : undefined;
    if (!cmd) throw new SandboxError(400, "bad_command");
    if (cmd === "players") return { players: this.status().players };
    if (id === undefined || !Number.isInteger(id)) throw new SandboxError(400, "usage:id_required");
    switch (cmd) {
      case "info": return this.playerInfo(id);
      case "xp": { const v = a[1] ?? ""; if (!/^[+=-]?\d+(\.\d+)?$/.test(v)) throw new SandboxError(400, "usage:xp <id> <n|+n|-n|=n>"); return this.setXp(id, v[0] === "+" || v[0] === "-" ? { delta: Number(v) } : { xp: Number(v.replace("=", "")) }); }
      case "tp": return this.teleport(id, a[1]?.startsWith("@") ? { to: Number(a[1].slice(1)) } : { x: Number(a[1]), y: Number(a[2]) });
      case "hp": return this.setHealth(id, Number(a[1]));
      case "heal": return this.heal(id); case "kill": return this.kill(id); case "revive": return this.revive(id); case "kick": return this.kick(id);
      case "god": return this.setGod(id, flag(a[1])); case "freeze": return this.setFrozen(id, flag(a[1]));
      case "evolve": return this.evolve(id, a.slice(1).join(" ") || undefined); case "animal": return this.select(id, a.slice(1).join(" "));
      default: throw new SandboxError(400, `unknown_command:${cmd}`);
    }
  }

  // ---- Task 23: unified settings ----
  private biomes() { return this.game.world.biomes.map(b => b.biome as string); }
  private wrap<T>(f: () => T): T { try { return f(); } catch (e) { if (e instanceof SettingsError) throw new SandboxError(e.status, e.message); throw e; } }
  getSettings() { return { settings: St.current(this.game, this.srv), defaults: St.defaults(), abilities: St.abilityList(), enforcedAbilities: false }; }
  /** Validate the whole patch first (nothing changes on error), apply, autosave as "current". */
  applySettings(patch: unknown) {
    return this.run("settings", patch, () => this.wrap(() => {
      const next = St.merge(St.current(this.game, this.srv), patch, this.biomes()); const biomeChanged = JSON.stringify(next.environment.biomeFoodMul) !== JSON.stringify(this.game.env.biomeFoodMul);
      St.apply(next, this.game, this.srv); if (biomeChanged) this.game.rescatterFood(); this.store?.save("current", next); return next;
    }));
  }
  resetSettings() { return this.run("settings.reset", {}, () => { const d = St.defaults(); const had = Object.keys(this.game.env.biomeFoodMul).length > 0; St.apply(d, this.game, this.srv); if (had) this.game.rescatterFood(); this.store?.save("current", d); return d; }); }
  private presets() { if (!this.store) throw new SandboxError(501, "no_data_dir"); return this.store; }
  listPresets() { return { presets: this.presets().list() }; }
  savePreset(name: unknown) { return this.run("preset.save", { name }, () => this.wrap(() => { this.presets().save(String(name), St.current(this.game, this.srv)); return { saved: name }; })); }
  /** Presets are applied as a full document: anything not in the preset returns to its default. */
  loadPreset(name: unknown) { return this.run("preset.load", { name }, () => this.wrap(() => { const doc = this.presets().load(String(name)); const next = St.merge(St.defaults(), doc, this.biomes()); const had = JSON.stringify(next.environment.biomeFoodMul) !== JSON.stringify(this.game.env.biomeFoodMul); St.apply(next, this.game, this.srv); if (had) this.game.rescatterFood(); this.store?.save("current", next); return next; })); }
  deletePreset(name: unknown) { return this.run("preset.delete", { name }, () => this.wrap(() => { this.presets().delete(String(name)); return { deleted: name }; })); }
  /** Called at server start: re-apply the autosaved settings. */
  restoreSettings(): boolean { if (!this.store?.has("current")) return false; try { const next = St.merge(St.defaults(), this.store.load("current"), this.biomes()); St.apply(next, this.game, this.srv); if (Object.keys(next.environment.biomeFoodMul).length) this.game.rescatterFood(); return true; } catch { return false; } }
}
