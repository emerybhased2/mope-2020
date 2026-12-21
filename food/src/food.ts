import { Rng, biomeAt, type Biome, type World } from "../../world-generation/src/index.js";
import { FOOD, type FoodType } from "./data.js";

export const canEat = (f: { eaterTiers: { min: number; max: number } }, tier: number) => tier >= f.eaterTiers.min && tier <= f.eaterTiers.max;
/** XP granted to a tier-`tier` eater. ASSUMPTION: linear between the wiki's min (lowest eater tier) and max (highest). */
export function xpFor(f: { xp: { min: number; max: number }; eaterTiers: { min: number; max: number } }, tier: number): number {
  if (!canEat(f, tier)) return 0;
  const span = f.eaterTiers.max - f.eaterTiers.min;
  return Math.round(f.xp.min + (span === 0 ? 0 : ((tier - f.eaterTiers.min) / span) * (f.xp.max - f.xp.min)));
}
export interface FoodItem { id: number; type: string; x: number; y: number }
/** Reconstructed per-biome density (items per 1M world-unit²). NOT sourced; tune in Task 25 against play feel. */
export const DENSITY: Record<string, number> = { berry: 90, arctic_berry: 60, plankton: 120, date: 25, raspberry: 8, seaweed: 25, starfish: 6, carrot: 4, brown_mushroom: 5, red_mushroom: 2, pear: 6, cloudberry: 6, kelp: 8, clam: 4, conch: 2, lilypad: 4, coconut: 6 / 8, banana: 4 / 8, arctic_nut: 5, orange: 5, cactus_pear: 10, melon: 3, melon_slice: 2, aloevera_leaf: 5, aloevera: 1, cactus: 1, mushroom_bush: 1, red_mushroom_: 0 };
/** floor for each food type per biome rect so rare foods (aloe, cactus, bushes) are never rounded away */
export const MIN_PER_BIOME = 8;
const SPAWNABLE = new Set(Object.keys(DENSITY));   // meat/carcass/eggs are created by gameplay, not spawned
/** Scatter static food over each food type's biomes; deterministic per (world, seed). */
/** `mul(biome, type)` scales the density (default 1 = the reconstructed table); used by the sandbox world tools. */
export function spawnFood(world: World, seed = world.config.seed, mul: (biome: string, type: string) => number = () => 1): FoodItem[] {
  const rng = new Rng(seed ^ 0x9e3779b9), items: FoodItem[] = []; let id = 1;
  for (const b of world.biomes) for (const f of FOOD as FoodType[]) {
    if (!SPAWNABLE.has(f.key) || !f.biomes.includes(b.biome as Biome)) continue;
    const m = mul(b.biome, f.key), n = m <= 0 ? 0 : Math.max(MIN_PER_BIOME, Math.round((DENSITY[f.key] * m * b.w * b.h) / 1e6));   // every food of a biome always exists there (at least MIN_PER_BIOME), unless a sandbox multiplier of 0 removes it
    for (let i = 0; i < n; i++) items.push({ id: id++, type: f.key, x: rng.range(b.x - b.w / 2, b.x + b.w / 2), y: rng.range(b.y - b.h / 2, b.y + b.h / 2) });
  }
  return items;
}
export const SPAWNABLE_FOOD = (k: string) => SPAWNABLE.has(k);
export { biomeAt };
