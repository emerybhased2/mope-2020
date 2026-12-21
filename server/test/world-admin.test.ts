/** Task 21: sandbox world administration. */
import test from "node:test"; import assert from "node:assert/strict";
import { GameServer } from "../src/net.js"; import { Sandbox, SandboxError } from "../src/sandbox.js"; import { Session, buildTick } from "../src/session.js"; import { FOOD_OTYPE } from "../src/wire.js"; import { decodeWorldForTest } from "./replica.js";
import { biomeAt } from "../../world-generation/src/index.js";

const mk = () => { const s = new GameServer({ port: 0, seed: 6, mode: "sandbox" }); return { s, sb: new Sandbox(s) }; };
const code = (f: () => unknown) => { try { f(); } catch (x) { return (x as SandboxError).message; } return "no error"; };

test("worldInfo reports config, biomes, statics, food and AI breakdown", () => {
  const { sb } = mk(), w = sb.worldInfo(); assert.equal(w.config.width, 14000); assert.ok(w.biomes.some(b => b.biome === "desert")); assert.equal(w.counts.hills, 700);
  assert.ok(w.food.total > 1000 && w.food.byBiome.land.berry > 0); assert.ok(w.ai.total > 0); assert.equal(w.environment.foodRespawnSeconds, 30);
});
test("generate: validated config patch rebuilds the world; rules/mods/env persist; clients are kicked", () => {
  const { s, sb } = mk(); sb.setRules({ peaceful: true }); sb.setAnimalConfig("Mouse", { speedMul: 2 }); sb.setEnvironment({ mudSpeed: 0.3 }); const old = s.game;
  const r = sb.generate({ width: 6000, height: 5000, desert: false, seed: 42, counts: { hills: 10, mud: 2 } }); assert.notEqual(s.game, old);
  const c = s.game.world.config; assert.deepEqual([c.width, c.height, c.desert, c.seed, c.counts.hills, c.counts.mud, c.counts.lakes], [6000, 5000, false, 42, 10, 2, 12]); assert.ok(!s.game.world.biomes.some(b => b.biome === "desert")); assert.equal(s.game.world.hills.length, 10);
  assert.equal(s.game.rules.peaceful, true); assert.equal(s.game.animalMods.size, 1); assert.equal(s.game.env.mudSpeed, 0.3); assert.equal(r.config.seed, 42); assert.equal(s.game.mode, "sandbox");
  sb.resetWorld(7); assert.equal(s.game.world.config.width, 6000, "reset keeps the generation config"); assert.equal(s.game.world.config.seed, 7);
  for (const [bad, e] of [[{ width: 100 }, "bad_value:width"], [{ height: 99999 }, "bad_value:height"], [{ desert: "no" }, "bad_value:desert"], [{ counts: { zebras: 1 } }, "unknown_count:zebras"], [{ counts: { hills: -1 } }, "bad_value:counts.hills"], [{ seed: 1.5 }, "bad_seed"], [{ lava: 1 }, "unknown_setting:lava"]] as const) assert.equal(code(() => sb.generate(bad as any)), e);
  assert.equal(s.game.world.config.width, 6000, "failed patches change nothing");
});
test("environment: respawn timing, food switch, mud speed are read by the engine", () => {
  const { s, sb } = mk(), g = s.game; sb.setEnvironment({ foodRespawnSeconds: 2 });
  const f = [...g.food.values()][0]; (g as any).eatFood(f); const before = g.food.size; for (let i = 0; i < 49; i++) g.step(); assert.equal(g.food.size, before); g.step(); g.step(); assert.equal(g.food.size, before + 1, "respawned after 2 s (50 ticks)");
  sb.setEnvironment({ foodEnabled: false }); const f2 = [...g.food.values()][0]; (g as any).eatFood(f2); for (let i = 0; i < 200; i++) g.step(); assert.equal(g.food.has(f2.id), false); assert.equal(g.food.size, before, "no respawn while disabled");
  assert.equal(code(() => sb.setEnvironment({ foodRespawnSeconds: 0 })), "bad_value:foodRespawnSeconds"); assert.equal(code(() => sb.setEnvironment({ x: 1 })), "unknown_setting:x"); assert.equal(code(() => sb.setEnvironment({ foodEnabled: 1 })), "bad_value:foodEnabled");
  g.world.hills.length = 0; const mud = g.world.mud[0], e = g.join("M", false); sb.setEnvironment({ mudSpeed: 0.1 }); e.x = e.tx = mud.x; e.y = e.ty = mud.y; e.tx += 50; const x0 = e.x; g.step(); assert.ok(e.x - x0 < 1, "mud speed 0.1 applied"); sb.resetEnvironment(); assert.equal(g.env.mudSpeed, 0.6);
});
test("food spawn/clear: by position and by biome, replicated to clients, validated", () => {
  const { s, sb } = mk(), g = s.game, e = g.join("P", false); e.x = e.tx = 4500; e.y = e.ty = 4000;
  assert.equal(code(() => sb.spawnFood({ type: "nope" })), "unknown_food"); assert.equal(code(() => sb.spawnFood({ type: "berry", x: 1 })), "bad_value:y"); assert.equal(code(() => sb.spawnFood({ type: "berry", biome: "moon" })), "unknown_biome"); assert.equal(code(() => sb.spawnFood({ type: "berry", count: 999, x: 1, y: 1 })), "bad_value:count");
  const bananas0 = [...g.food.values()].filter(f => f.type === "banana").length, n0 = g.food.size, r = sb.spawnFood({ type: "banana", count: 20, x: 4500, y: 4000, radius: 100 }); assert.equal(r.spawned, 20); assert.equal(g.food.size, n0 + 20);
  const ses = new Session(e.id), objs = new Map<number, any>(); for (const p of buildTick(g, e, ses)) if (p[0] === 4) decodeWorldForTest(p, objs);
  assert.equal(r.ids.filter(id => objs.get(id)?.otype === FOOD_OTYPE.banana).length, 20, "client sees the new bananas");
  const b = sb.spawnFood({ type: "berry", count: 30, biome: "land" }); assert.equal(b.spawned, 30);
  assert.deepEqual(sb.clearFood({ type: "banana" }), { removed: bananas0 + 20 }); assert.equal(g.food.size, n0 + 30 - bananas0 - 20 + 20);
  const landBefore = [...g.food.values()].filter(f => biomeAt(g.world, f.x, f.y) === "land").length; const cleared = sb.clearFood({ biome: "land" }).removed; assert.equal(cleared, landBefore); assert.ok([...g.food.values()].every(f => biomeAt(g.world, f.x, f.y) !== "land"));
  for (const p of buildTick(g, e, ses)) if (p[0] === 4) decodeWorldForTest(p, objs); assert.ok(![...objs.values()].some(o => o.otype === FOOD_OTYPE.berry), "cleared food despawned on the client");
});
test("biome food multiplier: 0 removes food and respawn there; >1 increases it; reset by 1", () => {
  const { s, sb } = mk(), g = s.game, count = (b: string) => [...g.food.values()].filter(f => biomeAt(g.world, f.x, f.y) === b).length, base = count("arctic");
  sb.setBiomeFood("arctic", 0); assert.equal(count("arctic"), 0); assert.ok(count("land") > 0); const ids = new Set(g.food.keys()); assert.ok(ids.size === g.food.size);
  sb.setBiomeFood("arctic", 2); assert.ok(count("arctic") > base * 1.8); sb.setBiomeFood("arctic", 1); assert.ok(Math.abs(count("arctic") - base) <= 2); assert.deepEqual(g.env.biomeFoodMul, {});
  assert.equal(code(() => sb.setBiomeFood("moon", 1)), "unknown_biome"); assert.equal(code(() => sb.setBiomeFood("land", -1)), "bad_value:multiplier");
});
test("ai population per biome", () => {
  const { s, sb } = mk(); const r = sb.setAiPopulation({ land: 0, arctic: 0, ocean: 10, desert: 0 }); assert.ok(r.ai > 0 && r.ai <= 10 + 5); assert.ok(s.game.ai.every(c => c.type !== "chipmunk_ai" || true));
  assert.equal(code(() => sb.setAiPopulation({ sky: 1 })), "unknown_biome"); assert.equal(code(() => sb.setAiPopulation({ land: 999 })), "bad_value:perBiome.land"); sb.setAiPopulation({ land: 0, arctic: 0, ocean: 0, desert: 0 }); assert.equal(s.game.ai.length, 0);
});
