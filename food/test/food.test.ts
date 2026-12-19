import test from "node:test"; import assert from "node:assert/strict";
import { generateWorld, biomeAt, Rng } from "../../world-generation/src/index.js";
import { FOOD, AI_TYPES } from "../src/data.js"; import { canEat, xpFor, spawnFood } from "../src/food.js"; import { spawnAi, stepAi } from "../src/ai.js";
const f = (k: string) => FOOD.find(x => x.key === k)!;
test("eater tier bounds come from named animals", () => {
  assert.deepEqual(f("berry").eaterTiers, { min: 1, max: 7 });            // Mouse..Zebra
  assert.equal(canEat(f("berry"), 8), false); assert.equal(canEat(f("banana"), 8), true); assert.equal(canEat(f("banana"), 7), false);
  assert.equal(f("cactus").eaterTiers.min, 12);                            // Rhino+
});
test("xp interpolation hits the wiki endpoints and 0 when not edible", () => {
  assert.equal(xpFor(f("berry"), 1), 1); assert.equal(xpFor(f("berry"), 7), 6); assert.equal(xpFor(f("berry"), 9), 0);
  assert.equal(xpFor(f("pear"), 10), 1200);
});
test("spawnFood is deterministic and stays in the right biome", () => {
  const w = generateWorld({ seed: 5 }), a = spawnFood(w), b = spawnFood(w);
  assert.deepEqual(a, b); assert.ok(a.length > 1000);
  for (const it of a.slice(0, 3000)) assert.ok(FOOD.find(x => x.key === it.type)!.biomes.includes(biomeAt(w, it.x, it.y)!), it.type);
  assert.ok(a.some(i => i.type === "plankton") && a.some(i => i.type === "date") && !a.some(i => i.type === "carcass"));
});
test("AI creatures: Snail/Lemming/Duck are AI, flee only from things that can eat them, never leave their biome", () => {
  assert.deepEqual(AI_TYPES.map(t => t.key).sort(), ["chipmunk_ai", "duck", "duckling", "lemming", "snail"]);
  const w = generateWorld({ seed: 2 }), crowd = spawnAi(w), rng = new Rng(9);
  const lem = crowd.find(c => c.type === "lemming")!, home = biomeAt(w, lem.x, lem.y);
  stepAi(lem, w, [{ x: lem.x - 100, y: lem.y, tier: 6 }], rng); assert.equal(lem.fleeing, false);                                        // tier 6 is above the eater range (2..5): ignores it
  stepAi(lem, w, [{ x: lem.x - 100, y: lem.y, tier: 3 }], rng); assert.equal(lem.fleeing, true); assert.ok(Math.cos(lem.angle) > 0.99);   // tier 3 can eat it: runs away (+x)
  for (const c of crowd) { for (let i = 0; i < 200; i++) stepAi(c, w, [], rng); }
  assert.equal(biomeAt(w, lem.x, lem.y), home);
});
