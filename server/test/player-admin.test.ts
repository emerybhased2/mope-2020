/** Task 22: sandbox player administration. */
import test from "node:test"; import assert from "node:assert/strict"; import { WebSocket } from "ws";
import { GameServer } from "../src/net.js"; import { Sandbox, SandboxError } from "../src/sandbox.js"; import { Session, buildTick } from "../src/session.js"; import { decodeWorldForTest } from "./replica.js";

const mk = () => { const s = new GameServer({ port: 0, host: "127.0.0.1", seed: 6, mode: "sandbox" }); const sb = new Sandbox(s); s.game.world.hills.length = 0; const e = s.game.join("P", false); e.x = e.tx = 4500; e.y = e.ty = 4000; return { s, sb, g: s.game, e }; };
const code = (f: () => unknown) => { try { f(); } catch (x) { return (x as SandboxError).message; } return "no error"; };

test("xp: set, add, subtract, clamp; crossing the threshold opens the normal upgrade menu; validation", () => {
  const { sb, e, g } = mk(); assert.equal(sb.setXp(e.id, { xp: 100 }).xp, 100); assert.equal(sb.setXp(e.id, { delta: 20 }).xp, 120); assert.equal(sb.setXp(e.id, { delta: -500 }).xp, 0);
  const r = sb.setXp(e.id, { xp: 150 }); assert.ok(r.pendingChoices && r.pendingChoices.length >= 1, "150 XP offers evolutions");
  const ses = new Session(e.id); g.step(); assert.ok(buildTick(g, e, ses).some(p => p[0] === 24), "upgrade menu packet sent");
  assert.equal(code(() => sb.setXp(e.id, {})), "give_xp_or_delta"); assert.equal(code(() => sb.setXp(e.id, { xp: 1, delta: 1 })), "give_xp_or_delta"); assert.equal(code(() => sb.setXp(e.id, { xp: -1 })), "bad_value:xp"); assert.equal(code(() => sb.setXp(e.id, { xp: 1e9 })), "bad_value:xp"); assert.equal(code(() => sb.setXp(999, { xp: 1 })), "unknown_player");
});
test("xp multiplier does not affect admin XP changes", () => { const { sb, e } = mk(); sb.setXp(e.id, { xp: 0 }); sb.setRules({ xpMultiplier: 5 }); assert.equal(sb.setXp(e.id, { delta: 10 }).xp, 10); });
test("health: shown to clients below 100%, 0 kills, heal restores, revive keeps the death rule", () => {
  const { sb, e, g } = mk(), o = g.join("Obs", false); o.x = o.tx = 4600; o.y = o.ty = 4000; const ses = new Session(o.id), objs = new Map<number, any>();
  g.step(); for (const p of buildTick(g, o, ses)) if (p[0] === 4) decodeWorldForTest(p, objs);
  sb.setHealth(e.id, 40); g.step(); for (const p of buildTick(g, o, ses)) if (p[0] === 4) decodeWorldForTest(p, objs); assert.equal(sb.playerInfo(e.id).hp, 40);
  sb.heal(e.id); assert.equal(e.hp, 100); sb.setXp(e.id, { xp: 100 }); sb.setHealth(e.id, 0); assert.equal(e.alive, false); assert.equal(e.keptXp, 50, "normal death rule: half XP kept");
  g.step(); assert.ok(g.events.some(x => x.type === "killed" && x.victim === e.id), "death event reaches the next tick");
  assert.equal(code(() => sb.kill(e.id)), "not_alive"); const r = sb.revive(e.id); assert.equal(r.alive, true); assert.equal(r.xp, 50); assert.equal(e.hp, 100); assert.equal(code(() => sb.revive(e.id)), "already_alive"); assert.equal(code(() => sb.setHealth(e.id, 101)), "bad_value:health");
});
test("god and freeze", () => {
  const { sb, g, e } = mk(), big = g.join("Big", false); big.prog = { name: "Dragon", tier: 15, xp: 1_200_000, pendingChoices: null }; e.prog = { name: "Elephant", tier: 14, xp: 900_000, pendingChoices: null };
  big.x = big.tx = e.x = e.tx = 4500; big.y = big.ty = e.y = e.ty = 4000; big.invulnUntilTick = e.invulnUntilTick = 0; sb.setGod(e.id, true); g.step(); assert.ok(e.alive, "god cannot be eaten"); sb.setGod(e.id, false); g.step(); assert.equal(e.alive, false);
  const p = g.join("F", false); p.x = p.tx = 2000; p.y = p.ty = 2000; sb.setFrozen(p.id, true); p.tx = 3000; for (let i = 0; i < 10; i++) g.step(); assert.equal(p.x, 2000, "frozen"); sb.setFrozen(p.id, false); p.tx = 3000; g.step(); assert.ok(p.x > 2000);
  assert.equal(code(() => sb.setGod(p.id, "yes")), "bad_value:on");
});
test("teleport: coordinates, to-player, clamped, no glide back, validated; client replica follows", () => {
  const { sb, g, e } = mk(), o = g.join("O", false); o.x = o.tx = 1000; o.y = o.ty = 1000;
  sb.teleport(e.id, { x: 3000, y: 2500 }); for (let i = 0; i < 5; i++) g.step(); assert.deepEqual([Math.round(e.x), Math.round(e.y)], [3000, 2500]);
  sb.teleport(e.id, { to: o.id }); assert.ok(Math.hypot(e.x - o.x, e.y - o.y) < 100); sb.teleport(e.id, { x: 0, y: 8000 }); assert.deepEqual([e.x, e.y], [0, 8000]);
  assert.equal(code(() => sb.teleport(e.id, { x: -1, y: 0 })), "bad_value:x"); assert.equal(code(() => sb.teleport(e.id, { x: 99999, y: 0 })), "bad_value:x"); assert.equal(code(() => sb.teleport(e.id, { x: 1 })), "bad_value:y"); assert.equal(code(() => sb.teleport(e.id, { to: 9999 })), "unknown_player");
  const ses = new Session(e.id), objs = new Map<number, any>(); g.step(); for (const p of buildTick(g, e, ses)) if (p[0] === 4) decodeWorldForTest(p, objs); assert.ok(Math.abs(objs.get(e.id).x - e.x) < 1);
});
test("kick: disconnects a real player, refuses bots; text commands drive the same actions; audit log", async () => {
  const { s, sb, g, e: me } = mk(); await s.start();
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}`); await new Promise(r => ws.on("open", r)); await new Promise(r => setTimeout(r, 100)); const id = [...g.players.values()].find(p => !p.bot && p.id !== me.id)!.id;
    assert.equal(sb.playerInfo(id).connected, true); const closed = new Promise(r => ws.on("close", r)); assert.deepEqual(sb.command(`kick ${id}`), { id, kicked: true }); await closed; await new Promise(r => setTimeout(r, 100)); assert.equal(code(() => sb.kick(id)), "unknown_player");
    const bot = sb.spawn({ animal: "Mouse", x: 100, y: 100, behavior: "idle" }).spawned[0]; assert.equal(code(() => sb.kick(bot)), "is_bot");
    assert.equal((sb.command(`xp ${bot} +40`) as any).xp, 40); assert.equal((sb.command(`xp ${bot} =7`) as any).xp, 7); assert.equal((sb.command(`xp ${bot} -3`) as any).xp, 4); assert.deepEqual(sb.command(`tp ${bot} 500 600`), { id: bot, x: 500, y: 600 }); assert.equal((sb.command(`god ${bot} on`) as any).god, true); assert.equal((sb.command(`hp ${bot} 30`) as any).hp, 30);
    assert.equal((sb.command(`animal ${bot} Fox`) as any).animal, "Fox"); assert.equal((sb.command("players") as any).players.length >= 1, true);
    for (const [line, e] of [["", "bad_command"], ["xp", "usage:id_required"], [`xp ${bot} abc`, "usage:xp <id> <n|+n|-n|=n>"], [`dance ${bot}`, "unknown_command:dance"], [`god ${bot} maybe`, "bad_value:on"], ["x".repeat(300), "bad_command"]] as const) assert.equal(code(() => sb.command(line)), e);
    assert.ok(sb.audit.length >= 8 && sb.audit.some(a => a.action === "kick" && a.ok) && sb.audit.some(a => !a.ok && a.error === "is_bot"));
    for (let i = 0; i < 250; i++) try { sb.heal(bot); } catch {} assert.equal(sb.audit.length, 200, "audit log capped");
  } finally { await s.stop(); }
});
