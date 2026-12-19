import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = (() => { let d = dirname(fileURLToPath(import.meta.url)); while (!existsSync(join(d, "PROGRESS.md"))) { const p = dirname(d); if (p === d) throw new Error("repo root not found"); d = p; } return d; })();
export interface Subspecies { form: string; base: string; name: string; chance: [number, number]; coins: number; art: string | null }
export const SEASONAL: { subspecies: Subspecies[]; treeFruitChance: [number, number] } = JSON.parse(readFileSync(join(root, "shared/data/seasonal-2020.json"), "utf8"));
/** Roll the Dec-2020 rare form for an animal that was just entered (rng() in [0,1)). Independent per-form odds, first hit wins, rarest-first. */
export function rollForm(animal: string, rng: () => number): string | null {
  const c = SEASONAL.subspecies.filter(s => s.base.toLowerCase() === animal.toLowerCase()).sort((a, b) => a.chance[0] / a.chance[1] - b.chance[0] / b.chance[1]);
  let r = rng(), acc = 0;
  for (const s of c) { acc += s.chance[0] / s.chance[1]; if (r < acc) return s.form; }
  return null;
}
export const formCoins = (form?: string | null) => (form ? SEASONAL.subspecies.find(s => s.form === form)?.coins ?? 0 : 0);
/** skin item id the client resolves to bundled 2020 art (client/src/store-ui.js); null when the form has no archived art */
export const formSkin = (form?: string | null) => { const a = form ? SEASONAL.subspecies.find(s => s.form === form)?.art : null; return !a ? null : a.startsWith("frame:") ? "frame_" + a.slice(6) : "y2020_" + a.replace(/\.png$/, ""); };
