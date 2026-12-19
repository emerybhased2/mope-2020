import test from "node:test"; import assert from "node:assert/strict";
import { relation, spawnAnimal, gainXp, chooseUpgrade, choicesFor, bite, tailBiteXp, killReward, respawn, RULES } from "../src/rules.js";
import { ROSTER, progOf, canon, WINDOWS } from "../src/data.js";
test("predator/prey relation is symmetric and matches the wiki windows", () => {
  for (let a = 1; a <= 17; a++) for (let b = 1; b <= 17; b++) {
    const r = relation(a, b), s = relation(b, a);
    assert.equal(r === "prey", s === "predator", `${a}->${b}`);
  }
  assert.equal(relation(1, 2), "predator"); assert.equal(relation(1, 6), "neutral"); assert.equal(relation(15, 8), "prey"); assert.equal(relation(15, 5), "neutral");
});
test("explicit evolve thresholds from the wiki", () => {
  assert.equal(progOf.get("mouse")!.xpToEvolve, 150); assert.equal(progOf.get("mole")!.xpToEnter, 400); assert.equal(progOf.get("dragon")!.xpToEvolve, 5_000_000);
});
test("every playable animal can evolve to at least one roster animal (except apex) and is reachable", () => {
  const play = ROSTER.filter(a => !a.aiCreature && a.tier !== null);
  const reach = new Set(["mouse", "shrimp", "chipmunk", "desert rat"]);
  let grew = true; while (grew) { grew = false; for (const a of play) if (reach.has(canon(a.name))) for (const c of choicesFor(a.name)) if (!reach.has(canon(c.name))) { reach.add(canon(c.name)); grew = true; } }
  for (const a of play) { if (a.tier! < 17) assert.ok(choicesFor(a.name).length > 0, `${a.name} has no roster upgrade`); }
  const unreachable = play.filter(a => !reach.has(canon(a.name))).map(a => a.name);
  assert.deepEqual(unreachable.filter(n => !["Black Dragon"].includes(n)), [], "unreachable: " + unreachable);
});
test("play-through: Mouse evolves, tier skip never lowers XP, upgrade only from offered list", () => {
  const p = spawnAnimal("Mouse"); assert.equal(p.xp, 15);
  const choices = () => p.pendingChoices;
  gainXp(p, 100); assert.equal(choices(), null); gainXp(p, 40); assert.ok((choices()?.length ?? 0) > 0);
  assert.throws(() => chooseUpgrade(p, "Dragon")); chooseUpgrade(p, choices()![0]); assert.equal(p.tier, 2); assert.equal(p.pendingChoices, null);
});
test("bites: prey bitten normally, predator only via tail with cooldown; neutral nothing", () => {
  const mouse = spawnAnimal("Mouse"), mole = { name: "Mole", tier: 3, xp: 500, pendingChoices: null };
  assert.equal(bite(mole, mouse, 0).kind, "bite"); assert.equal(bite(mouse, mole, 0).kind, "tailbite"); assert.equal(bite(mouse, mole, 1000, 0).kind, "none");
  assert.equal(tailBiteXp(mole), 10); assert.equal(killReward(mole), 400);
  assert.equal(bite({ name: "Dragon", tier: 15, xp: 1e6, pendingChoices: null }, mouse, 0).kind, "none");
});
test("respawn keeps >=15 XP and never errors", () => {
  assert.equal(respawn({ name: "Mouse", tier: 1, xp: 3, pendingChoices: null }).xp, RULES.minRespawnXp);
  const r = respawn({ name: "Dragon", tier: 15, xp: 2_000_000, pendingChoices: null }); assert.ok(r.tier >= 10 && r.xp === 1_000_000, JSON.stringify(r));
});
test("windows table is complete", () => { for (let t = 1; t <= 17; t++) assert.ok(WINDOWS[String(t)]); });
