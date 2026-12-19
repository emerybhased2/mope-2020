import { Rng, biomeAt, type World } from "../../world-generation/src/index.js";
import { AI_TYPES, type AiType } from "./data.js";
import { canEat } from "./food.js";

/** Reconstructed AI constants (NOT sourced). */
export const AI_DEFAULTS = { wanderSpeed: 1.2, fleeSpeed: 3.2, fleeRadius: 350, turnRate: 0.15, respawnSeconds: 20 } as const;
export interface Threat { x: number; y: number; tier: number }
export interface AiCreature { id: number; type: string; x: number; y: number; angle: number; fleeing: boolean }
export const aiType = (k: string): AiType => AI_TYPES.find(a => a.key === k)!;

export function spawnAi(world: World, perBiome = { ocean: 30, arctic: 40, land: 25, desert: 0 } as Record<string, number>, seed = world.config.seed): AiCreature[] {
  const rng = new Rng(seed ^ 0x51ed270b), out: AiCreature[] = []; let id = 1;
  for (const t of AI_TYPES) for (const biome of t.biomes) {
    const rects = world.biomes.filter(b => b.biome === biome);
    const share = Math.round((perBiome[biome] ?? 0) / AI_TYPES.filter(a => a.biomes.includes(biome)).length);
    for (let i = 0; i < share; i++) { const r = rects[0]; out.push({ id: id++, type: t.key, x: rng.range(r.x - r.w / 2, r.x + r.w / 2), y: rng.range(r.y - r.h / 2, r.y + r.h / 2), angle: rng.range(0, Math.PI * 2), fleeing: false }); }
  }
  return out;
}
/** One tick (dt in ticks of 1/25 s). Stays inside its biome; flees from threats that can eat it. Deterministic given rng. */
export function stepAi(c: AiCreature, world: World, threats: Threat[], rng: Rng, dt = 1): void {
  const t = aiType(c.type), D = AI_DEFAULTS; let nearest: Threat | null = null, best = D.fleeRadius ** 2;
  if (t.flees) for (const th of threats) { if (!canEat(t, th.tier)) continue; const d = (th.x - c.x) ** 2 + (th.y - c.y) ** 2; if (d < best) { best = d; nearest = th; } }
  c.fleeing = nearest !== null;
  if (nearest) c.angle = Math.atan2(c.y - nearest.y, c.x - nearest.x); else c.angle += rng.range(-D.turnRate, D.turnRate);
  const sp = (c.fleeing ? D.fleeSpeed : D.wanderSpeed) * dt, nx = c.x + Math.cos(c.angle) * sp, ny = c.y + Math.sin(c.angle) * sp;
  const home = biomeAt(world, c.x, c.y);
  if (biomeAt(world, nx, ny) === home) { c.x = nx; c.y = ny; } else c.angle += Math.PI;   // turn back at biome edge
}
