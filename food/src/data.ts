import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Biome } from "../../world-generation/src/index.js";
export interface FoodType { key: string; name: string; xp: { min: number; max: number }; eaterTiers: { min: number; max: number }; biomes: Biome[]; client2018TypeId: number | null; hitPoints: number | null }
export interface AiType { key: string; name: string; biomes: Biome[]; xp: { min: number; max: number }; eaterTiers: { min: number; max: number }; flees: boolean; client2018AnimalId: number | null }
const read = (f: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../${f}`, import.meta.url)), "utf8"));
export const FOOD: FoodType[] = read("food-2020.json").food;
export const AI_TYPES: AiType[] = read("ai-creatures-2020.json").creatures;
