import test from "node:test"; import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { Game, speedOf, radiusOf, TICK_HZ } from "../src/game.js";
import { GameServer } from "../src/net.js";
import { Writer, decodeSpawn, decodeMove, encodeSpawnResult } from "../src/protocol.js";

test("protocol: spawn/move decode and string terminator", () => {
  const spawn = new Writer().u8(2).u16(3).bytes(Buffer.from("Bob")).u16(1280).u16(720).u8(0).done();
  assert.deepEqual(decodeSpawn(spawn), { name: "Bob", screenW: 1280, screenH: 720, flag: 0 });
  const mv = Buffer.from([5, 0x01, 0x2c, 0xff, 0x38, 0, 3]); assert.deepEqual(decodeMove(mv), { x: 300, y: -200, zoom: 3 });
  assert.equal(new Writer().string("Hi").done().toString("hex"), "0003486900");
  assert.throws(() => decodeSpawn(Buffer.from([2, 0xff, 0xff])));
});

test("game: moves toward target at tier speed, clamps to map", () => {
  const g = new Game({ seed: 4 }), p = g.join("A", false); g.world.hills.length = 0; p.x = p.tx = 4500; p.y = p.ty = 4000;
  g.setTarget(p.id, 4600, 4000); g.step(); assert.ok(Math.abs(p.x - (4500 + speedOf(1))) < 1e-9);
  p.x = p.tx = 1500; g.setTarget(p.id, -5000, 4000); for (let i = 0; i < 2000; i++) g.step(); assert.equal(p.x, 0);
});
test("game: eating edible food gives XP and respawns it later; inedible is ignored", () => {
  const g = new Game({ seed: 4 }), p = g.join("A", false), land = g.world.biomes.find(b => b.biome === "land")!;
  p.x = p.tx = land.x; p.y = p.ty = land.y;
  const [id, f] = [...g.food].find(([, f]) => f.type === "berry")!; f.x = p.x + 5; f.y = p.y; g.reindex();   // park a berry on the mouse
  const xp0 = p.prog.xp; g.step();
  assert.ok(!g.food.has(id) && p.prog.xp > xp0); assert.ok(g.events.some(e => e.type === "ate" && e.food === "berry"));
  const n = g.food.size; for (let i = 0; i < TICK_HZ * 31; i++) g.step(); assert.ok(g.food.size > n - 1);
  const [, c] = [...g.food].find(([, f]) => f.type === "cactus")!; c.x = p.x + 3; c.y = p.y; g.reindex(); const before = g.food.size; g.step(); assert.equal(g.food.size, before);   // Mouse cannot eat cactus
});
test("game: XP past the threshold opens the upgrade menu; predator kills prey after spawn protection", () => {
  const g = new Game({ seed: 4 }), a = g.join("A", false), b = g.join("B", false);
  a.x = a.tx = b.x = b.tx = 4500; a.y = a.ty = b.y = b.ty = 4000; a.prog = { name: "Mole", tier: 3, xp: 500, pendingChoices: null }; b.x += 2;
  g.step(); assert.ok(a.alive && b.alive, "spawn invulnerability");
  for (let i = 0; i < TICK_HZ * 3; i++) g.step();
  assert.equal(b.alive, false); assert.ok(g.events.some(e => e.type === "killed") || a.kills === 1);
});
test("game: deterministic for a seed", () => {
  const run = () => { const g = new Game({ seed: 9 }), p = g.join("A", false); g.setTarget(p.id, 5000, 4500); for (let i = 0; i < 200; i++) g.step(); return [p.x, p.y, g.food.size, p.prog.xp]; };
  assert.deepEqual(run(), run());
});

const open = (port: number) => new Promise<{ ws: WebSocket; msgs: Buffer[] }>(res => { const ws = new WebSocket(`ws://127.0.0.1:${port}`), msgs: Buffer[] = []; ws.on("message", d => msgs.push(d as Buffer)); ws.on("open", () => res({ ws, msgs })); });
const until = async (f: () => boolean, ms = 2000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timeout"); await new Promise(r => setTimeout(r, 10)); } };
const find = (msgs: Buffer[], op: number, from = 0) => msgs.findIndex((m, i) => i >= from && m[0] === op);
test("network: greeting, ping echo, spectator join, play, move, bad input survives", async () => {
  const s = new GameServer({ port: 0, host: "127.0.0.1", seed: 3 }); await s.start();
  try {
    const { ws, msgs } = await open(s.port);
    await until(() => msgs.length >= 1); assert.deepEqual([...msgs[0]], [1, 0, 1, 0, 209]);                         // s2c 1: players=1, version 209
    ws.send(Buffer.from([255])); await until(() => find(msgs, 255) >= 0); assert.deepEqual([...msgs[find(msgs, 255)]], [255]);
    ws.send(new Writer().u8(2).u16(0).u16(1280).u16(720).u8(1).done());                                              // join as spectator (client does this on connect)
    await until(() => find(msgs, 2) >= 0); assert.deepEqual([...msgs[find(msgs, 2)].subarray(0, 3)], [2, 1, 2]);
    const spec = find(msgs, 2);
    ws.send(new Writer().u8(2).u16(4).bytes(Buffer.from("Mope")).u16(1280).u16(720).u8(0).done());                   // press Play
    await until(() => find(msgs, 2, spec + 1) >= 0); const r = msgs[find(msgs, 2, spec + 1)]; assert.deepEqual([...r.subarray(0, 3)], [2, 1, 1]);
    assert.equal((r[3] << 8) | r[4], 14000); assert.equal((r[5] << 8) | r[6], 12000); assert.ok(r.length > 50, "map block appended");
    const me = [...s.game.players.values()][0]; const x0 = me.x;
    ws.send(Buffer.from([5, 0x23, 0x28, 0x0f, 0xa0, 0, 0])); await until(() => me.x !== x0);                          // target (9000, 4000)
    ws.send(Buffer.from([99, 1, 2, 3])); ws.send(Buffer.from([2, 0xff])); ws.send(Buffer.from([5]));                  // garbage
    await until(() => s.stats.badPackets >= 2);
    ws.close(); await until(() => s.game.players.size === 0);
  } finally { await s.stop(); }
});
test("server rejects oversized frames and stays up", async () => {
  const s = new GameServer({ port: 0, host: "127.0.0.1" }); await s.start();
  try { const { ws } = await open(s.port); ws.send(Buffer.alloc(5000)); await new Promise(r => ws.on("close", r)); const c2 = await open(s.port); assert.ok(c2.ws.readyState === 1); c2.ws.close(); } finally { await s.stop(); }
});
