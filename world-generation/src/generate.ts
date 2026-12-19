import { Rng } from "./rng.js";
import type { Biome, BiomeRect, Circle, Rect, River, World, WorldConfig } from "./types.js";

/** Defaults: 9000x8000 from universalmope (2021 hobbyist server; the 2018 client takes size from the server). */
export const DEFAULT_CONFIG: WorldConfig = {
  seed: 1, width: 9000, height: 8000, desert: true,
  counts: { hills: 300, mud: 15, lakes: 5, arcticLakes: 3, berrySpots: 300 },
};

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
  const config: WorldConfig = { ...DEFAULT_CONFIG, ...partial, counts: { ...DEFAULT_CONFIG.counts, ...partial.counts } };
  const { width: W, height: H } = config, rng = new Rng(config.seed);
  const oceanW = Math.round(W / (W / 1000)) * 2;                       // 2000 on a 9000 map (universalmope: (W/(W/1000))*2)
  const arcticH = H / 4, desertH = config.desert ? H / 4 : 0;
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

  const beaches: Rect[] = [0, 1].map(i => ({ x: i ? oceanW + 150 : W - oceanW - 150, y: (landTop + landBottom) / 2, w: 300, h: landBottom - landTop }));

  const riverY = [landTop + (landBottom - landTop) * 0.25, landTop + (landBottom - landTop) * 0.75];
  const rivers: River[] = riverY.map((y, i) => ({ x: W / 2, y, w: W / 2 + 600, h: 300, spec: i as 0 | 1 }));

  const inLand = (m: number): Circle & { } => ({ x: rng.range(land.x - land.w / 2 + m, land.x + land.w / 2 - m), y: rng.range(land.y - land.h / 2 + m, land.y + land.h / 2 - m), r: 0 });
  const clampY = (y: number) => Math.min(land.y + land.h / 2 - 300, Math.max(land.y - land.h / 2 + 300, y));
  const nearRiver = (): number => { const k = rng.int(0, 4); return clampY(k === 1 ? rng.range(riverY[0] - 1250, riverY[0] - 500) : k === 2 ? rng.range(riverY[1] + 500, riverY[1] + 1250) : rng.range(land.y - 1000, land.y + 1000)); };
  const mud: Circle[] = Array.from({ length: config.counts.mud }, () => ({ ...inLand(500), y: nearRiver(), r: rng.range(60, 140) }));
  const lakes: Circle[] = Array.from({ length: config.counts.lakes }, () => ({ ...inLand(500), y: nearRiver(), r: rng.range(150, 300) }));
  for (let i = 0; i < config.counts.arcticLakes; i++) lakes.push({ x: (i + 1) * 2000 % W, y: rng.range(0, arcticH - 300), r: rng.range(150, 300) });
  const hills: Circle[] = Array.from({ length: config.counts.hills }, () => ({ x: rng.range(0, W), y: rng.range(0, H), r: rng.range(40, 120) }));
  const berrySpots: Circle[] = Array.from({ length: config.counts.berrySpots }, () => ({ ...inLand(300), r: 60 }));

  const spawn = {} as Record<Biome, Rect>;
  for (const b of biomes) spawn[b.biome] ??= { x: b.x, y: b.y, w: Math.max(0, b.w - 600), h: Math.max(0, b.h - 600) };
  return { config, biomes, beaches, rivers, lakes, mud, hills, berrySpots, spawn };
}

/** Which biome a point lies in (first match; ocean/arctic/desert/land are disjoint by construction). */
export function biomeAt(w: World, x: number, y: number): Biome | null {
  for (const b of w.biomes) if (inside(b, x, y)) return b.biome;
  return null;
}
