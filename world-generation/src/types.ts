export type Biome = "land" | "ocean" | "arctic" | "desert";
/** Axis-aligned rectangle given by its CENTRE (x,y) and size, in world units (same convention as the 2018 client / universalmope). */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Circle { x: number; y: number; r: number }
export interface BiomeRect extends Rect { biome: Biome }
export interface River extends Rect { /** 0/1: which side the crossing/bridge bias lies (universalmope `specType`; semantics unverified) */ spec: 0 | 1 }
export interface WorldConfig {
  seed: number; width: number; height: number;
  /** Desert biome exists in 2020 but its position is NOT archived: reconstructed as a bottom band mirroring the arctic. */
  desert: boolean;
  /** "original": this project's own proportions and features (default). "reconstructed": the earlier 2018/universalmope-derived proportions, kept for comparison. */
  layout: "original" | "reconstructed";
  counts: { hills: number; mud: number; lakes: number; arcticLakes: number; berrySpots: number };
}
export interface World {
  config: WorldConfig;
  biomes: BiomeRect[]; beaches: Rect[]; rivers: River[];
  lakes: Circle[]; mud: Circle[]; hills: Circle[]; berrySpots: Circle[];
  /** Where each biome's players spawn (centre of biome, inset). */
  spawn: Record<Biome, Rect>;
}
