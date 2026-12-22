/** Sandbox upgrading: milestone buffs, APEX wheel, upgrade choices, AI creatures, new content. */
import test from "node:test"; import assert from "node:assert/strict";
import { GameServer } from "../src/net.js"; import { Sandbox, SandboxError } from "../src/sandbox.js";

const mk = () => { const s = new GameServer({ port: 0, host: "127.0.0.1", seed: 6, mode: "sandbox" }); const sb = new Sandbox(s); const e = s.game.join("P", false); e.invulnUntilTick = 1e9; return { s, sb, g: s.game, e }; };
const code = (f: () => unknown) => { try { f(); } catch (x) { return (x as SandboxError).message; } return "no error"; };

test("upgrade: Black Dragon walks the fire levels, then max_level; info shows the buff; XP cap allows 100M", () => {
  const { sb, e } = mk(); sb.select(e.id, "Black Dragon");
  const seen: number[] = []; for (let i = 0; i < 5; i++) seen.push(sb.upgrade(e.id).xp);
  assert.deepEqual(seen, [20_000_000, 30_000_000, 40_000_000, 50_000_000, 60_000_000], "levels in order");
  assert.equal(code(() => sb.upgrade(e.id)), "max_level");
  assert.equal(sb.playerInfo(e.id).buff!.current && (sb.playerInfo(e.id).buff!.current as any).value, 11);
  assert.equal(sb.setXp(e.id, { xp: 99_000_000 }).xp, 99_000_000);
});
test("upgrade: tier 15 / 16 animals get their ability milestone at 3.5M / 7.5M XP; animals without one refuse", () => {
  const { sb, e } = mk(); sb.select(e.id, "Dragon"); const r = sb.upgrade(e.id); assert.equal(r.xp, 3_500_000);
  assert.equal((sb.playerInfo(e.id).buff!.current as any).active, true);
  sb.select(e.id, "Ice Monster"); assert.equal(sb.upgrade(e.id).xp, 7_500_000);
  sb.select(e.id, "Mouse"); assert.equal(code(() => sb.upgrade(e.id)), "no_milestones");
});
test("apex: fill makes a King Dragon, counts/clear work, others are refused", () => {
  const { sb, e } = mk(); assert.equal(code(() => sb.apex(e.id, { action: "fill" })), "not_a_black_dragon");
  sb.select(e.id, "Black Dragon"); assert.deepEqual(sb.apex(e.id, { action: "counts", counts: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }).wheel, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(sb.playerInfo(e.id).apex![46], 1); assert.deepEqual(sb.apex(e.id, { action: "clear" }).wheel, new Array(13).fill(0));
  assert.equal(code(() => sb.apex(e.id, { action: "counts", counts: [1] })), "bad_value:counts"); assert.equal(code(() => sb.apex(e.id, { action: "spin" })), "bad_value:action");
  const r = sb.apex(e.id, { action: "fill" }); assert.equal(r.kingDragon, true); assert.equal(e.prog.name, "King Dragon");
});
test("choices / choose: open menu by index or name; without a menu it is a normal evolution", () => {
  const { sb, e } = mk(); sb.select(e.id, "Mouse"); sb.setXp(e.id, { xp: 150 });
  const c = sb.choices(e.id); assert.equal(c.open, true); assert.ok(c.options.length >= 1);
  const r = sb.choose(e.id, c.options[0].index); assert.equal(r.animal, c.options[0].name); assert.equal(sb.choices(e.id).open, false);
  assert.equal(code(() => sb.choose(e.id, 5)), "no_such_choice");
  sb.select(e.id, "Mouse"); const o = sb.choices(e.id).options; assert.equal(sb.choose(e.id, o[0].name).animal, o[0].name);
});
test("AI creatures: every type listed and spawnable (incl. the 9 new ones); validation; text commands", () => {
  const { sb, g, e } = mk(); const types = sb.aiTypes().map(t => t.key); for (const k of ["snail", "deer", "frog", "ostrich", "baby_ostrich", "pelican", "falcon", "snowy_owl", "pigeon", "toucan"]) assert.ok(types.includes(k), k);
  const before = g.ai.length; const r = sb.spawnAi({ type: "toucan", count: 3, near: e.id }); assert.equal(r.spawned.length, 3); assert.equal(g.ai.length, before + 3);
  assert.equal(new Set(g.ai.map(c => c.id)).size, g.ai.length, "unique ids");
  assert.equal(code(() => sb.spawnAi({ type: "unicorn" })), "unknown_ai_type"); assert.equal(code(() => sb.spawnAi({ type: "deer", count: 99 })), "bad_value:count");
  assert.equal((sb.command(`ai pelican 2 ${e.id}`) as any).spawned.length, 2);
  sb.select(e.id, "Black Dragon"); assert.equal((sb.command(`upgrade ${e.id}`) as any).xp, 20_000_000); assert.equal((sb.command(`apex ${e.id} fill`) as any).kingDragon, true);
  assert.ok((sb.command(`choices ${e.id}`) as any).options); 
});
test("new content is selectable and the world reports its forest corner", () => {
  const { sb, e } = mk(); const names = sb.animals().map(a => a.name); for (const n of ["King Dragon", "Phoenix", "Sea Monster", "Lava Monster", "Ice Monster", "Dino Monster", "Giant Scorpion", "Pterodactyl"]) assert.ok(names.includes(n), n);
  assert.equal(sb.select(e.id, "King Dragon").animal, "King Dragon");
  assert.ok(["top-left", "top-right", "bottom-left", "bottom-right"].includes((sb.worldInfo() as any).forestCorner));
  assert.equal((sb.generate({ seed: 1 }) as any).config.seed, 1); assert.equal((sb.worldInfo() as any).forestCorner, "bottom-right");
});
