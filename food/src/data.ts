import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const repoRoot = (() => { let d = dirname(fileURLToPath(import.meta.url)); while (!existsSync(join(d, "PROGRESS.md"))) { const p = dirname(d); if (p === d) throw new Error("repo root not found"); d = p; } return d; })();
import type { Biome } from "../../world-generation/src/index.js";
export interface FoodType { key: string; name: string; xp: { min: number; max: number }; eaterTiers: { min: number; max: number }; biomes: Biome[]; client2018TypeId: number | null; hitPoints: number | null }
export interface AiType { key: string; name: string; biomes: Biome[]; xp: { min: number; max: number }; eaterTiers: { min: number; max: number }; flees: boolean; client2018AnimalId: number | null; client2020AnimalId?: number | null }
const read = (f: string) => JSON.parse(readFileSync(join(repoRoot, "food", f), "utf8"));
export const FOOD: FoodType[] = read("food-2020.json").food;
export const AI_TYPES: AiType[] = read("ai-creatures-2020.json").creatures;
