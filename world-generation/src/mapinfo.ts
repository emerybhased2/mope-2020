import type { World } from "./types.js";

/**
 * Encode the map-layout block the 2018 client reads in its spawn-result handler (function H in the beautified client,
 * after opcode 2 / sub-code 1 header). Big-endian. Layout, verified by reading the client:
 *   u16 oceanWidth, u16 arcticWidth, u16 arcticHeight,
 *   u16 n + n x (u16 w, u16 h, u16 x, u16 y)        water rectangles (rivers)       [minimap colour #5e69a0]
 *   u16 n + n x (u8 r/5, u16 x, u16 y)              lava circles (world units)
 *   then 5 lists of  u16 n + n x (u8 x*200/W, u8 y*200/H, u8 r/5)  — blue water, mud, ice, green, sand circles
 *   u16 n + n x (u8 x, u8 y)  red fixed r=40 markers, u16 n + n x (u8 x, u8 y) blue fixed r=50 markers.
 * The 2018 format has NO desert and no per-biome rects: the desert is therefore NOT representable here (see delta #23).
 */
export function encodeMapInfo(w: World): Uint8Array {
  const { width: W, height: H } = w.config, out: number[] = [];
  const u8 = (v: number) => out.push(Math.max(0, Math.min(255, Math.round(v))));
  const u16 = (v: number) => { v = Math.max(0, Math.min(65535, Math.round(v))); out.push(v >> 8, v & 255); };
  const arctic = w.biomes.find(b => b.biome === "arctic")!, ocean = w.biomes.find(b => b.biome === "ocean")!;
  u16(ocean.w); u16(arctic.w); u16(arctic.h);
  u16(w.rivers.length); for (const r of w.rivers) { u16(r.w); u16(r.h); u16(r.x); u16(r.y); }
  u16(0);                                                                      // lava: none in the 2020 roster scope
  const circles = (cs: { x: number; y: number; r: number }[]) => { u16(cs.length); for (const c of cs) { u8(c.x * 200 / W); u8(c.y * 200 / H); u8(c.r / 5); } };
  circles(w.lakes); circles(w.mud); circles([]); circles([]); circles([]);   // lakes(blue), mud, ice/green/sand unused
  u16(0); u16(0);
  return Uint8Array.from(out);
}
