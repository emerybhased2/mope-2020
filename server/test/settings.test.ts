/** Task 23: unified sandbox settings. */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { GameServer } from "../src/net.js"; import { Sandbox, SandboxError } from "../src/sandbox.js"; import { Game } from "../src/game.js"; import { Session, buildTick } from "../src/session.js"; import { decodeWorldForTest } from "./replica.js"; import { defaults } from "../src/settings.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "sbset-"));
const mk = (dir?: string) => { const s = new GameServer({ port: 0, seed: 6, mode: "sandbox" }); return { s, sb: new Sandbox(s, dir) }; };
const code = (f: () => unknown) => { try { f(); } catch (x) { return (x as SandboxError).message; } return "no error"; };

test("defaults document equals the live engine defaults (so a normal server and a default sandbox behave identically)", () => {
  const { sb } = mk(), r = sb.getSettings(); assert.deepEqual(r.settings, r.defaults); assert.deepEqual(r.defaults, defaults()); assert.equal(r.abilities.length, 37); assert.equal(r.settings.gameplay.spawnInvulnSeconds, 3);
});
test("apply merges across sections and reaches the engine", () => {
  const { s, sb } = mk(); const g = s.game;
  sb.applySettings({ rules: { xpMultiplier: 2 }, environment: { mudSpeed: 0.3, foodRespawnSeconds: 10 }, gameplay: { predationRange: 2, viewRadius: 1000, foodXpMultiplier: 3, foodXp: { berry: 10 }, spawnInvulnSeconds: 0 }, animals: { Mouse: { speedMul: 2 } }, abilities: { "1": { enabled: false, cooldownMul: 0.5 } }, server: { netEvery: 2, maxPlayers: 7 } });
  assert.equal(g.rules.xpMultiplier, 2); assert.equal(g.env.mudSpeed, 0.3); assert.equal(g.gameplay.viewRadius, 1000); assert.equal(g.animalMods.get("mouse")!.speedMul, 2); assert.deepEqual(g.abilityCfg.get(1), { enabled: false, cooldownMul: 0.5, durationMul: 1 }); assert.deepEqual(s.netSettings, { netEvery: 2, maxPlayers: 7 });
  const e = g.join("X", false); assert.equal(e.invulnUntilTick, g.tick, "spawnInvulnSeconds 0");
  const berry = [...g.food.values()].find(f => f.type === "berry")!; e.x = e.tx = berry.x; e.y = e.ty = berry.y; e.prog.xp = 0; sb.applySettings({ rules: { xpMultiplier: 1 } }); const before = e.prog.xp; g.step(); const gained = e.prog.xp - before; assert.ok(gained >= 10 * 3, `berry XP x3 x10 applied (${gained})`);
  const ses = new Session(e.id), objs = new Map<number, any>(); const far = g.join("F", false); far.x = far.tx = e.x + 1200; far.y = far.ty = e.y; for (const p of buildTick(g, e, ses)) if (p[0] === 4) decodeWorldForTest(p, objs); assert.ok(!objs.has(far.id), "viewRadius 1000 hides a player 1200 away");
  assert.deepEqual(sb.getSettings().settings.animals, { Mouse: { speedMul: 2, radiusMul: 1 } });
});
test("null removes map entries, neutral values are dropped, partial patches keep the rest", () => {
  const { sb } = mk(); sb.applySettings({ animals: { Mouse: { speedMul: 2 }, Fox: { radiusMul: 2 } }, gameplay: { foodXp: { berry: 2 } } });
  const d = sb.applySettings({ animals: { Mouse: null }, gameplay: { foodXp: { berry: null } } }); assert.deepEqual(Object.keys(d.animals), ["Fox"]); assert.deepEqual(d.gameplay.foodXp, {});
  assert.deepEqual(sb.applySettings({ animals: { Fox: { radiusMul: 1 } } }).animals, {});
});
test("validation is strict and atomic: any bad key leaves everything unchanged", () => {
  const { s, sb } = mk(); const before = JSON.stringify(sb.getSettings().settings);
  const cases: [unknown, string][] = [[{ rules: { xpMultiplier: -1 } }, "bad_value:rules.xpMultiplier"], [{ rules: { god: true } }, "unknown_setting:rules.god"], [{ nope: 1 }, "unknown_setting:settings.nope"], [{ animals: { Nope: {} } }, "unknown_animal:Nope"], [{ animals: { Mouse: { speedMul: 0 } } }, "bad_value:animals.Mouse.speedMul"],
    [{ abilities: { "999": {} } }, "unknown_ability:999"], [{ abilities: { "1": { enabled: "no" } } }, "bad_value:abilities.1.enabled"], [{ server: { netEvery: 0 } }, "bad_value:server.netEvery"], [{ server: { maxPlayers: 1.5 } }, "bad_value:server.maxPlayers"], [{ gameplay: { foodXp: { moon: 2 } } }, "unknown_food:moon"],
    [{ gameplay: { viewRadius: 10 } }, "bad_value:gameplay.viewRadius"], [{ environment: { biomeFoodMul: { moon: 1 } } }, "unknown_biome:moon"], [{ version: 2 }, "bad_value:version"]];
  for (const [patch, e] of cases) assert.equal(code(() => sb.applySettings({ rules: { peaceful: true }, ...(patch as object) })), e); assert.equal(code(() => sb.applySettings([])), "bad_value:settings"); assert.equal(code(() => sb.applySettings(null)), "bad_value:settings"); assert.equal(JSON.stringify(sb.getSettings().settings), before); assert.equal(s.game.rules.peaceful, false);
});
test("biome food multiplier via settings rescatters; reset restores defaults", () => {
  const { s, sb } = mk(); const arcticH = s.game.world.biomes.find(b => b.biome === "arctic")!.h, arctic = () => [...s.game.food.values()].filter(f => f.y < arcticH).length; assert.ok(arctic() > 0);
  sb.applySettings({ environment: { biomeFoodMul: { arctic: 0 } } }); assert.equal(arctic(), 0); sb.resetSettings(); assert.ok(arctic() > 0); assert.deepEqual(sb.getSettings().settings, sb.getSettings().defaults);
});
test("presets: save/list/load/delete, load replaces everything, names validated, needs a data dir", () => {
  const dir = tmp(), { sb } = mk(dir); sb.applySettings({ rules: { peaceful: true }, animals: { Mouse: { speedMul: 3 } } }); sb.savePreset("fast-mouse"); sb.applySettings({ gameplay: { viewRadius: 900 } });
  assert.deepEqual(sb.listPresets().presets, ["fast-mouse"]); const d = sb.loadPreset("fast-mouse"); assert.equal(d.gameplay.viewRadius, 1800, "settings not in the preset return to defaults"); assert.equal(d.rules.peaceful, true);
  assert.equal(code(() => sb.loadPreset("nope")), "unknown_preset"); assert.equal(code(() => sb.savePreset("../evil")), "bad_preset_name"); assert.equal(code(() => sb.deletePreset("current")), "bad_preset_name"); sb.deletePreset("fast-mouse"); assert.deepEqual(sb.listPresets().presets, []);
  assert.equal(code(() => mk().sb.listPresets()), "no_data_dir");
});
test("autosave: settings survive a restart (restoreSettings), corrupt file is ignored", () => {
  const dir = tmp(); { const { sb } = mk(dir); sb.applySettings({ rules: { xpMultiplier: 4 }, server: { maxPlayers: 9 }, environment: { biomeFoodMul: { arctic: 0 } } }); }
  const { s, sb } = mk(dir); assert.equal(sb.restoreSettings(), true); assert.equal(s.game.rules.xpMultiplier, 4); assert.equal(s.netSettings.maxPlayers, 9); assert.ok([...s.game.food.values()].every(f => f.y >= s.game.world.biomes.find(b => b.biome === "arctic")!.h), "biome food setting restored");
  fs.writeFileSync(path.join(dir, "current.json"), "{bad"); const o = mk(dir); assert.equal(o.sb.restoreSettings(), false); assert.equal(o.s.game.rules.xpMultiplier, 1);
});
test("settings survive generate()/reset and are audited", () => {
  const { s, sb } = mk(); sb.applySettings({ gameplay: { viewRadius: 1200 }, abilities: { "2": { enabled: false } } }); sb.generate({ seed: 5 }); assert.equal(s.game.gameplay.viewRadius, 1200); assert.equal(s.game.abilityCfg.get(2)!.enabled, false); assert.ok(sb.audit.some(a => a.action === "settings" && a.ok));
});
