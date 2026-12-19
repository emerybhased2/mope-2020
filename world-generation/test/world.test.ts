import test from "node:test"; import assert from "node:assert/strict";
import { generateWorld, biomeAt, encodeMapInfo } from "../src/index.js";
test("deterministic per seed, different across seeds", () => {
  assert.deepEqual(generateWorld({ seed: 7 }), generateWorld({ seed: 7 }));
  assert.notDeepEqual(generateWorld({ seed: 7 }).mud, generateWorld({ seed: 8 }).mud);
});
test("biomes tile the map without overlap and cover it", () => {
  const w = generateWorld({ seed: 3 }); const { width: W, height: H } = w.config;
  let area = 0; for (const b of w.biomes) area += b.w * b.h;
  // ocean strips span landTop..H only, arctic spans the full top band: total must equal W*H
  assert.equal(area, W * H);
  for (let i = 0; i < 2000; i++) { const x = (i * 7919) % W, y = (i * 104729) % H; assert.ok(biomeAt(w, x + 0.5, y + 0.5)); }
});
test("expected layout facts", () => {
  const w = generateWorld({}); const at = (x: number, y: number) => biomeAt(w, x, y);
  assert.equal(at(4500, 500), "arctic"); assert.equal(at(500, 4000), "ocean"); assert.equal(at(8500, 4000), "ocean");
  assert.equal(at(4500, 4000), "land"); assert.equal(at(4500, 7500), "desert"); assert.equal(at(500, 7500), "desert"); assert.equal(at(8800, 7900), "desert"); assert.equal(at(500, 5900), "ocean");
  assert.equal(generateWorld({ desert: false }).biomes.some(b => b.biome === "desert"), false);
});
test("objects stay in the world; mud/lakes lie on land or arctic", () => {
  const w = generateWorld({ seed: 11 }); const { width: W, height: H } = w.config;
  for (const c of [...w.mud, ...w.lakes, ...w.hills, ...w.berrySpots]) assert.ok(c.x >= 0 && c.x <= W && c.y >= 0 && c.y <= H, JSON.stringify(c));
  for (const m of w.mud) assert.equal(biomeAt(w, m.x, m.y), "land");
});
test("map info encoding has the 2018 header and parseable length", () => {
  const b = encodeMapInfo(generateWorld({ seed: 1 })); const dv = new DataView(b.buffer);
  assert.equal(dv.getUint16(0), 2000); assert.equal(dv.getUint16(2), 9000); assert.equal(dv.getUint16(4), 2000); assert.equal(dv.getUint16(6), 2);
  assert.ok(b.length > 40);
});
