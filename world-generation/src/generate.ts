import { Rng } from "./rng.js";
import type { Biome, BiomeRect, Circle, Rect, River, World, WorldConfig } from "./types.js";

/** Defaults: 9000x8000 from universalmope (2021 hobbyist server; the 2018 client takes size from the server). */
export const DEFAULT_CONFIG: WorldConfig = {
  seed: 1, width: 14000, height: 12000, desert: true, layout: "original",
  counts: { hills: 700, mud: 36, lakes: 12, arcticLakes: 6, berrySpots: 700 },
};
/** the earlier, smaller reconstructed layout keeps its own size and object counts */
export const RECONSTRUCTED_DEFAULTS = { width: 9000, height: 8000, counts: { hills: 300, mud: 15, lakes: 5, arcticLakes: 3, berrySpots: 300 } };

const inside = (r: Rect, x: number, y: number, m = 0) => Math.abs(x - r.x) <= r.w / 2 - m && Math.abs(y - r.y) <= r.h / 2 - m;

/**
 * Layout (RECONSTRUCTED, see docs/TASK-10-WORLD.md):
 *  - ocean: two strips (2000 wide) at the left/right edges between arctic and desert [2018 client minimap + universalmope]
 *  - arctic: top band, height H/4                                            [universalmope arcticbiome.js]
 *  - land: centre; spans between the oceans, below arctic                    [universalmope landbiome.js]
 *  - desert: full-width bottom band, height H/4 — position CONFIRMED by the project owner ("covered the bottom of the map"); exact height/width unsourced
 *  - two horizontal rivers crossing the land; mud/lakes/hills scattered       [universalmope map.js, positions re-fitted for desert]
 */
export function generateWorld(partial: Partial<WorldConfig> = {}): World {
  const d = partial.layout === "reconstructed" ? { ...DEFAULT_CONFIG, ...RECONSTRUCTED_DEFAULTS } : DEFAULT_CONFIG;
  const config: WorldConfig = { ...d, ...partial, counts: { ...d.counts, ...partial.counts } };
  const { width: W, height: H } = config, rng = new Rng(config.seed);
  // "original" layout = this project's own design in the same four-biome spirit: seas ~19% of the width, frozen cap and desert ~18% of the height each,
  // two thin rivers across the land and a central mere. "reconstructed" keeps the earlier derived proportions.
  const orig = config.layout === "original";
  const oceanW = orig ? Math.round(W * 0.19) : Math.round(W / (W / 1000)) * 2;   // reconstructed: 2000 on a 9000 map
  const arcticH = orig ? Math.round(H * 0.18) : H / 4, desertH = config.desert ? (orig ? Math.round(H * 0.18) : H / 4) : 0;
  const landTop = arcticH, landBottom = H - desertH;
  const landX0 = oceanW, landX1 = W - oceanW;

  const biomes: BiomeRect[] = [
    { biome: "arctic", x: W / 2, y: arcticH / 2, w: W, h: arcticH },
    { biome: "ocean", x: oceanW / 2, y: (landTop + landBottom) / 2, w: oceanW, h: landBottom - landTop },
    { biome: "ocean", x: W - oceanW / 2, y: (landTop + landBottom) / 2, w: oceanW, h: landBottom - landTop },
    { biome: "land", x: W / 2, y: (landTop + landBottom) / 2, w: landX1 - landX0, h: landBottom - landTop },
  ];
  if (config.desert) biomes.push({ biome: "desert", x: W / 2, y: H - desertH / 2, w: W, h: desertH });
  const land = biomes.find(b => b.biome === "land")!;

  const bw = orig ? 220 : 300;
  const beaches: Rect[] = [0, 1].map(i => ({ x: i ? oceanW + bw / 2 : W - oceanW - bw / 2, y: (landTop + landBottom) / 2, w: bw, h: landBottom - landTop }));

  const riverY = orig ? [0.31, 0.69].map(f => landTop + (landBottom - landTop) * f) : [landTop + (landBottom - landTop) * 0.25, landTop + (landBottom - landTop) * 0.75];
  const rivers: River[] = riverY.map((y, i) => ({ x: W / 2, y, w: orig ? Math.round((landX1 - landX0) * 0.96) : W / 2 + 600, h: orig ? 260 : 300, spec: (i % 2) as 0 | 1 }));

  const inLand = (m: number): Circle & { } => ({ x: rng.range(land.x - land.w / 2 + m, land.x + land.w / 2 - m), y: rng.range(land.y - land.h / 2 + m, land.y + land.h / 2 - m), r: 0 });
  const clampY = (y: number) => Math.min(land.y + land.h / 2 - 300, Math.max(land.y - land.h / 2 + 300, y));
  const nearRiver = (): number => { if (orig) return clampY(riverY[rng.int(0, riverY.length - 1)] + rng.range(-700, 700)); const k = rng.int(0, 4); return clampY(k === 1 ? rng.range(riverY[0] - 1250, riverY[0] - 500) : k === 2 ? rng.range(riverY[1] + 500, riverY[1] + 1250) : rng.range(land.y - 1000, land.y + 1000)); };
  const mud: Circle[] = Array.from({ length: config.counts.mud }, () => ({ ...inLand(500), y: nearRiver(), r: rng.range(60, 140) }));
  const lakes: Circle[] = Array.from({ length: config.counts.lakes }, () => ({ ...inLand(500), y: nearRiver(), r: rng.range(150, 300) }));
  if (orig) for (let i = 0; i < 3; i++) lakes.push({ x: land.x + (i - 1) * 520, y: land.y + (i === 1 ? -260 : 200), r: rng.range(380, 520) });   // the central mere
  for (let i = 0; i < config.counts.arcticLakes; i++) lakes.push({ x: (i + 1) * 2000 % W, y: rng.range(0, arcticH - 300), r: rng.range(150, 300) });
  const hillMaxY = orig && config.desert ? H - desertH : H;   // original layout: the desert has dunes and oases instead of green hills
  const hills: Circle[] = Array.from({ length: config.counts.hills }, () => ({ x: orig ? rng.range(landX0 + 200, landX1 - 200) : rng.range(0, W), y: rng.range(0, hillMaxY), r: orig ? rng.range(50, 140) : rng.range(40, 120) }));
  if (orig && config.desert) {
    const dz = H - desertH / 2;
    for (let i = 0; i < Math.round(config.counts.mud * 0.8); i++) mud.push({ x: rng.range(300, W - 300), y: rng.range(H - desertH + 250, H - 250), r: rng.range(120, 260) });   // dunes: slow sand
    for (let i = 0; i < 4; i++) lakes.push({ x: rng.range(W * 0.15, W * 0.85), y: rng.range(dz - desertH * 0.3, dz + desertH * 0.3), r: rng.range(160, 260) });                    // oases
  }
  const berrySpots: Circle[] = Array.from({ length: config.counts.berrySpots }, () => ({ ...inLand(300), r: 60 }));

  const spawn = {} as Record<Biome, Rect>;
  for (const b of biomes) spawn[b.biome] ??= { x: b.x, y: b.y, w: Math.max(0, b.w - 600), h: Math.max(0, b.h - 600) };
  return { config, biomes, beaches, rivers, lakes, mud, hills, berrySpots, spawn };
}

/** Which land corner holds the dense forest block (the minimap shows it): picked per region from the world seed; seed 1 = bottom-right like the live map. */
export const FOREST_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export const forestCornerIndex = (seed: number): number => (((seed + 2) % 4) + 4) % 4;

/** Which biome a point lies in (first match; ocean/arctic/desert/land are disjoint by construction). */
export function biomeAt(w: World, x: number, y: number): Biome | null {
  for (const b of w.biomes) if (inside(b, x, y)) return b.biome;
  return null;
}
