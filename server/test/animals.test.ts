/** Task 20: sandbox animal spawning / selection / evolution / per-animal config, all on the shared engine. */
import test from "node:test"; import assert from "node:assert/strict";
import { GameServer } from "../src/net.js"; import { Sandbox, SandboxError } from "../src/sandbox.js"; import { Session, buildTick, broadcastInfo } from "../src/session.js"; import { speedOf, radiusOf } from "../src/game.js";
import { decodeWorldForTest } from "./replica.js";

const mk = () => { const s = new GameServer({ port: 0, seed: 6, mode: "sandbox" }); const sb = new Sandbox(s); s.game.world.hills.length = 0; /* geometry-agnostic: no solid hills near the fixed test coordinates */ const e = s.game.join("P", false); return { s, sb, g: s.game, e }; };
const code = (f: () => unknown) => { try { f(); } catch (x) { return (x as SandboxError).message; } return "no error"; };

test("animals(): roster with tiers, thresholds, evolutions and client visibility", () => {
  const { sb } = mk(), l = sb.animals(), mouse = l.find(a => a.name === "Mouse")!;
  assert.equal(mouse.tier, 1); assert.equal(mouse.xpToEvolve, 150); assert.equal(l.find(a => a.name === "Rabbit")!.xpToEnter, 150, "entry XP derived from the parent's threshold"); assert.ok(mouse.evolvesInto.length >= 1); assert.equal(mouse.clientVisible, true);
  assert.ok(l.length > 40); assert.ok(l.every((a, i) => i === 0 || a.tier! >= l[i - 1].tier!), "sorted by tier"); assert.ok(l.some(a => !a.clientVisible), "desert animals flagged as not drawable by the 2018 client");
});
test("spawn bots: validation, placement near a player, replicated like players, not counted as players", () => {
  const { sb, g, e } = mk(); e.x = e.tx = 4500; e.y = e.ty = 4000;
  assert.equal(code(() => sb.spawn({ animal: "Nope" })), "unknown_animal"); assert.equal(code(() => sb.spawn({ animal: "Mouse", count: 0 })), "bad_value:count"); assert.equal(code(() => sb.spawn({ animal: "Mouse", count: 51 })), "bad_value:count");
  assert.equal(code(() => sb.spawn({ animal: "Mouse", x: -5, y: 1 })), "bad_value:x"); assert.equal(code(() => sb.spawn({ animal: "Mouse", behavior: "dance" })), "bad_value:behavior"); assert.equal(code(() => sb.spawn({ animal: "Mouse", near: 999 })), "unknown_player");
  const { spawned } = sb.spawn({ animal: "Rabbit", count: 3, near: e.id, behavior: "idle" }); assert.equal(spawned.length, 3);
  for (const id of spawned) { const b = g.players.get(id)!; assert.equal(b.prog.name, "Rabbit"); assert.ok(Math.hypot(b.x - e.x, b.y - e.y) < 400); assert.equal(b.bot, "idle"); }
  const s = new Session(e.id), objs = new Map<number, any>(); for (const p of buildTick(g, e, s)) if (p[0] === 4) decodeWorldForTest(p, objs);
  assert.ok(spawned.every(id => objs.get(id)?.name === "Rabbit"), "client replica sees the bots");
  assert.equal(broadcastInfo(g)[0].readUInt16BE(1), 1, "player count excludes bots");
  const x0 = g.players.get(spawned[0])!.x; for (let i = 0; i < 20; i++) g.step(); assert.equal(g.players.get(spawned[0])!.x, x0, "idle bots stay");
  assert.deepEqual(sb.despawn({ all: true }), { removed: 3 }); assert.ok(g.players.has(e.id)); assert.equal(code(() => sb.despawn({ id: 12345 })), "unknown_bot");
});
test("wandering bots move; killed bots disappear", () => {
  const { sb, g } = mk(); const id = sb.spawn({ animal: "Mouse", x: 4500, y: 4000 }).spawned[0], b = g.players.get(id)!, x0 = b.x, y0 = b.y;
  for (let i = 0; i < 200; i++) g.step(); assert.ok(Math.hypot(b.x - x0, b.y - y0) > 50, "wandered");
  const big = sb.spawn({ animal: "Dragon", x: 4500, y: 4000, behavior: "idle" }).spawned[0]; const v = g.players.get(sb.spawn({ animal: "Elephant", x: 4500, y: 4000, behavior: "idle" }).spawned[0])!; g.players.get(big)!.invulnUntilTick = v.invulnUntilTick = 0; b.alive = false; g.step(); g.step();
  assert.ok(!g.players.has(v.id) && !g.players.has(id), "dead bots removed");
});
test("select / evolve / devolve change the animal and the packets the client gets", () => {
  const { sb, g, e } = mk(), s = new Session(e.id); g.step(); buildTick(g, e, s);
  assert.equal(sb.select(e.id, "Rabbit").animal, "Rabbit"); assert.equal(e.prog.tier, 2); const pk = buildTick(g, e, s); assert.ok(pk.some(p => p[0] === 18), "animalChanged sent after select");
  const ev = sb.evolve(e.id); assert.ok((e.prog.tier as number) === 3, JSON.stringify(ev)); assert.equal(code(() => sb.evolve(e.id, "Mouse")), "not_an_evolution"); assert.equal(sb.evolve(e.id, "Mouse", true).animal, "Mouse");
  assert.equal(sb.select(e.id, "Mouse").tier, 1); assert.equal(code(() => sb.devolve(e.id)), "min_tier");
  sb.select(e.id, "Rabbit"); assert.equal(sb.devolve(e.id).animal, "Mouse");
  const top = sb.animals().filter(a => a.evolvesInto.length === 0 && a.clientVisible).pop()!; sb.select(e.id, top.name); assert.equal(code(() => sb.evolve(e.id)), "max_tier", top.name); assert.equal(code(() => sb.select(777, "Mouse")), "unknown_player");
});
test("per-animal config: speed/size multipliers reach movement, replication and collisions; reset restores", () => {
  const { sb, g, e } = mk(); e.x = e.tx = 4500; e.y = e.ty = 4000; e.tx = 5500;
  g.step(); const base = e.x - 4500; assert.ok(Math.abs(base - speedOf(1)) < 1e-9); e.x = 4500;
  sb.setAnimalConfig("Mouse", { speedMul: 2, radiusMul: 3 }); g.step(); assert.ok(Math.abs(e.x - 4500 - 2 * speedOf(1)) < 1e-9, "2x speed"); assert.ok(Math.abs(g.radiusFor(e) - 3 * radiusOf(1)) < 1e-9);
  const s = new Session(e.id), objs = new Map<number, any>(); for (const p of buildTick(g, e, s)) if (p[0] === 4) decodeWorldForTest(p, objs); assert.ok(Math.abs(objs.get(e.id).rad - 3 * radiusOf(1)) < 0.5, "client sees the bigger body");
  assert.equal(code(() => sb.setAnimalConfig("Mouse", { speedMul: 0 })), "bad_value:speedMul"); assert.equal(code(() => sb.setAnimalConfig("Mouse", { radiusMul: 99 })), "bad_value:radiusMul");
  sb.setAnimalConfig("Mouse", { speedMul: 1, radiusMul: 1 }); assert.equal(g.animalMods.size, 0, "neutral config removes the override"); sb.setAnimalConfig("Mouse", { speedMul: 2 }); sb.resetAnimalConfig(); assert.equal(g.animalMods.size, 0);
  assert.ok(sb.animals().find(a => a.name === "Mouse")!.mods === null);
});
test("config survives a world reset", () => { const { sb, s } = mk(); sb.setAnimalConfig("Mouse", { speedMul: 2 }); sb.resetWorld(9); assert.equal(s.game.animalMods.size, 1); assert.equal([...s.game.animalMods.values()][0].speedMul, 2); });
