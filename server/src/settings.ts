/** Task 23: one validated settings document for a sandbox server: rules, environment, gameplay, per-animal, per-ability and server behaviour.
 *  `merge()` is pure and strict (unknown keys / bad values throw, nothing is applied); `apply()` writes the result into the one engine. */
import fs from "node:fs"; import path from "node:path";
import { FOOD } from "../../food/src/data.js"; import { SPAWNABLE_FOOD } from "../../food/src/food.js";
import { byName, canon } from "../../gameplay/src/data.js";
import { DEFAULT_ENV, DEFAULT_GAMEPLAY, DEFAULT_RULES, modKey, type AbilityCfg, type AnimalMods, type Environment, type Gameplay, type Rules, type Game } from "./game.js";
import type { GameServer } from "./net.js";
const repoRoot = (() => { let d = path.dirname(new URL(import.meta.url).pathname); while (!fs.existsSync(path.join(d, "PROGRESS.md"))) { const p = path.dirname(d); if (p === d) throw new Error("repo root not found"); d = p; } return d; })();
const ABILITIES: { id: number; name: string }[] = JSON.parse(fs.readFileSync(path.join(repoRoot, "abilities/abilities-2018.json"), "utf8"));

export class SettingsError extends Error { constructor(public status: number, m: string) { super(m); } }
export interface SettingsDoc {
  version: 1; rules: Rules; environment: Environment; gameplay: Gameplay;
  animals: Record<string, AnimalMods>; abilities: Record<string, AbilityCfg>; server: { netEvery: number; maxPlayers: number };
}
export const DEFAULT_ABILITY: AbilityCfg = { enabled: true, cooldownMul: 1, durationMul: 1 };
const bad = (m: string): never => { throw new SettingsError(400, m); };
const obj = (v: unknown, where: string): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : bad(`bad_value:${where}`));
const num = (v: unknown, lo: number, hi: number, where: string) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : bad(`bad_value:${where}`));
const int = (v: unknown, lo: number, hi: number, where: string) => (Number.isInteger(v) ? num(v, lo, hi, where) : bad(`bad_value:${where}`));
const bool = (v: unknown, where: string) => (typeof v === "boolean" ? v : bad(`bad_value:${where}`));
const only = (o: Record<string, unknown>, keys: string[], where: string) => { for (const k of Object.keys(o)) if (!keys.includes(k)) bad(`unknown_setting:${where}.${k}`); };

export function current(g: Game, srv: GameServer): SettingsDoc {
  const animals: Record<string, AnimalMods> = {}; for (const [k, v] of g.animalMods) animals[byName.get(k)?.name ?? k] = { ...v };
  const abilities: Record<string, AbilityCfg> = {}; for (const [k, v] of g.abilityCfg) abilities[String(k)] = { ...v };
  return { version: 1, rules: { ...g.rules }, environment: { ...g.env, biomeFoodMul: { ...g.env.biomeFoodMul } }, gameplay: { ...g.gameplay, foodXp: { ...g.gameplay.foodXp } }, animals, abilities, server: { ...srv.netSettings } };
}
export function defaults(): SettingsDoc {
  return { version: 1, rules: { ...DEFAULT_RULES }, environment: { ...DEFAULT_ENV, biomeFoodMul: {} }, gameplay: { ...DEFAULT_GAMEPLAY, foodXp: {} }, animals: {}, abilities: {}, server: { netEvery: 4, maxPlayers: 50 } };
}
/** Deep-merge `patch` over `cur`. Map-like sections (animals, abilities, biomeFoodMul, foodXp): a null value removes the entry. */
export function merge(cur: SettingsDoc, patchIn: unknown, biomes: string[]): SettingsDoc {
  const patch = obj(patchIn, "settings"); only(patch, ["version", "rules", "environment", "gameplay", "animals", "abilities", "server"], "settings");
  if (patch.version !== undefined && patch.version !== 1) bad("bad_value:version");
  const d: SettingsDoc = JSON.parse(JSON.stringify(cur));
  if (patch.rules !== undefined) { const r = obj(patch.rules, "rules"); only(r, ["paused", "peaceful", "xpMultiplier", "invulnerable"], "rules");
    for (const [k, v] of Object.entries(r)) (d.rules as any)[k] = k === "xpMultiplier" ? num(v, 0, 1000, "rules.xpMultiplier") : bool(v, `rules.${k}`); }
  if (patch.environment !== undefined) { const e = obj(patch.environment, "environment"); only(e, ["foodRespawnSeconds", "mudSpeed", "foodEnabled", "biomeFoodMul"], "environment");
    if (e.foodRespawnSeconds !== undefined) d.environment.foodRespawnSeconds = num(e.foodRespawnSeconds, 1, 3600, "environment.foodRespawnSeconds");
    if (e.mudSpeed !== undefined) d.environment.mudSpeed = num(e.mudSpeed, 0.05, 2, "environment.mudSpeed");
    if (e.foodEnabled !== undefined) d.environment.foodEnabled = bool(e.foodEnabled, "environment.foodEnabled");
    if (e.biomeFoodMul !== undefined) for (const [b, v] of Object.entries(obj(e.biomeFoodMul, "environment.biomeFoodMul"))) { if (!biomes.includes(b)) bad(`unknown_biome:${b}`); if (v === null || v === 1) delete d.environment.biomeFoodMul[b]; else d.environment.biomeFoodMul[b] = num(v, 0, 10, `environment.biomeFoodMul.${b}`); } }
  if (patch.gameplay !== undefined) { const g = obj(patch.gameplay, "gameplay"); only(g, ["spawnInvulnSeconds", "predationRange", "bodyOverlap", "viewRadius", "foodXpMultiplier", "foodXp"], "gameplay");
    if (g.spawnInvulnSeconds !== undefined) d.gameplay.spawnInvulnSeconds = num(g.spawnInvulnSeconds, 0, 60, "gameplay.spawnInvulnSeconds");
    if (g.predationRange !== undefined) d.gameplay.predationRange = num(g.predationRange, 0.1, 3, "gameplay.predationRange");
    if (g.bodyOverlap !== undefined) d.gameplay.bodyOverlap = num(g.bodyOverlap, 0, 1.5, "gameplay.bodyOverlap");
    if (g.viewRadius !== undefined) d.gameplay.viewRadius = num(g.viewRadius, 600, 4000, "gameplay.viewRadius");
    if (g.foodXpMultiplier !== undefined) d.gameplay.foodXpMultiplier = num(g.foodXpMultiplier, 0, 100, "gameplay.foodXpMultiplier");
    if (g.foodXp !== undefined) for (const [t, v] of Object.entries(obj(g.foodXp, "gameplay.foodXp"))) { if (!SPAWNABLE_FOOD(t) && !FOOD.some(f => f.key === t)) bad(`unknown_food:${t}`); if (v === null || v === 1) delete d.gameplay.foodXp[t]; else d.gameplay.foodXp[t] = num(v, 0, 100, `gameplay.foodXp.${t}`); } }
  if (patch.animals !== undefined) for (const [n, v] of Object.entries(obj(patch.animals, "animals"))) {
    const a = byName.get(canon(n)); if (!a || a.tier === null || a.aiCreature) bad(`unknown_animal:${n}`);
    if (v === null) { delete d.animals[a!.name]; continue; } const m = obj(v, `animals.${n}`); only(m, ["speedMul", "radiusMul"], `animals.${n}`);
    const prev = d.animals[a!.name] ?? { speedMul: 1, radiusMul: 1 }, next = { speedMul: m.speedMul === undefined ? prev.speedMul : num(m.speedMul, 0.1, 10, `animals.${n}.speedMul`), radiusMul: m.radiusMul === undefined ? prev.radiusMul : num(m.radiusMul, 0.25, 8, `animals.${n}.radiusMul`) };
    if (next.speedMul === 1 && next.radiusMul === 1) delete d.animals[a!.name]; else d.animals[a!.name] = next; }
  if (patch.abilities !== undefined) for (const [k, v] of Object.entries(obj(patch.abilities, "abilities"))) {
    if (!ABILITIES.some(a => String(a.id) === k)) bad(`unknown_ability:${k}`); if (v === null) { delete d.abilities[k]; continue; } const m = obj(v, `abilities.${k}`); only(m, ["enabled", "cooldownMul", "durationMul"], `abilities.${k}`);
    const prev = d.abilities[k] ?? DEFAULT_ABILITY, next = { enabled: m.enabled === undefined ? prev.enabled : bool(m.enabled, `abilities.${k}.enabled`), cooldownMul: m.cooldownMul === undefined ? prev.cooldownMul : num(m.cooldownMul, 0, 100, `abilities.${k}.cooldownMul`), durationMul: m.durationMul === undefined ? prev.durationMul : num(m.durationMul, 0, 100, `abilities.${k}.durationMul`) };
    if (next.enabled && next.cooldownMul === 1 && next.durationMul === 1) delete d.abilities[k]; else d.abilities[k] = next; }
  if (patch.server !== undefined) { const s = obj(patch.server, "server"); only(s, ["netEvery", "maxPlayers"], "server");
    if (s.netEvery !== undefined) d.server.netEvery = int(s.netEvery, 1, 25, "server.netEvery"); if (s.maxPlayers !== undefined) d.server.maxPlayers = int(s.maxPlayers, 1, 1000, "server.maxPlayers"); }
  return d;
}
export function apply(d: SettingsDoc, g: Game, srv: GameServer) {
  g.rules = { ...d.rules }; g.env = { ...d.environment, biomeFoodMul: { ...d.environment.biomeFoodMul } }; g.gameplay = { ...d.gameplay, foodXp: { ...d.gameplay.foodXp } };
  g.animalMods.clear(); for (const [n, m] of Object.entries(d.animals)) g.animalMods.set(modKey(n), { ...m });
  g.abilityCfg.clear(); for (const [k, v] of Object.entries(d.abilities)) g.abilityCfg.set(Number(k), { ...v });
  srv.setNetSettings(d.server);
}
export const abilityList = () => ABILITIES.map(a => ({ id: a.id, name: a.name }));

/** Named presets + the "current" autosave, as JSON files in a directory (env SANDBOX_DATA). */
export class SettingsStore {
  constructor(private dir: string) { fs.mkdirSync(dir, { recursive: true }); }
  private file(name: string) { if (!/^[\w-]{1,40}$/.test(name)) bad("bad_preset_name"); return path.join(this.dir, name === "current" ? "current.json" : `preset-${name}.json`); }
  save(name: string, d: SettingsDoc) { const f = this.file(name), tmp = f + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(d, null, 2)); fs.renameSync(tmp, f); }
  load(name: string): unknown { const f = this.file(name); if (!fs.existsSync(f)) throw new SettingsError(404, "unknown_preset"); return JSON.parse(fs.readFileSync(f, "utf8")); }
  has(name: string) { return fs.existsSync(this.file(name)); }
  delete(name: string) { if (name === "current") bad("bad_preset_name"); const f = this.file(name); if (!fs.existsSync(f)) throw new SettingsError(404, "unknown_preset"); fs.unlinkSync(f); }
  list(): string[] { return fs.readdirSync(this.dir).filter(f => /^preset-[\w-]+\.json$/.test(f)).map(f => f.slice(7, -5)).sort(); }
}
