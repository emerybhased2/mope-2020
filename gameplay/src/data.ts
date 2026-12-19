import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const read = (f: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../${f}`, import.meta.url)), "utf8"));
export interface Prog { animal: string; tier: number; xpToEnter: number | null; xpToEvolve: number | null; evolvesInto: string[] | null; upgradesFrom: string[] | null }
export interface RosterAnimal { id: number; name: string; tier: number | null; biome: string; aiCreature?: boolean }
const prog = read("shared/data/progression-2020.json");
export const WINDOWS: Record<string, { prey: [number, number] | null; predators: [number, number] | null }> = prog.tierWindows;
export const PROGRESSION: Prog[] = prog.animals;
export const ROSTER: RosterAnimal[] = read("shared/data/roster-2020.json").animals;
const norm = (s: string) => s.toLowerCase();
const alias: Record<string, string> = { croc: "crocodile", stringray: "stingray", "sea-horse": "seahorse", "the kraken": "kraken", "the yeti!": "yeti", "t-rex": "t-rex" };
export const canon = (n: string) => alias[norm(n)] ?? norm(n);
export const byName = new Map(ROSTER.filter(a => !a.aiCreature).map(a => [canon(a.name), a]));
export const progOf = new Map(PROGRESSION.map(p => [canon(p.animal), p]));
