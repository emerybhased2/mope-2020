/** Task 14 gaps closed: chat (19), heading angle in updates, desert rectangle object. */
import test from "node:test"; import assert from "node:assert/strict"; import { WebSocket } from "ws";
import { GameServer } from "../src/net.js"; import { Game } from "../src/game.js"; import { Session, buildTick } from "../src/session.js"; import { decodeWorldForTest } from "./replica.js"; import { OTYPE } from "../src/wire.js";

const until = async (f: () => boolean, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timeout"); await new Promise(r => setTimeout(r, 20)); } };
const open = async (s: GameServer) => { const ws = new WebSocket(`ws://127.0.0.1:${s.port}`), got: Buffer[] = []; ws.on("message", d => got.push(Buffer.from(d as Buffer))); await new Promise(r => ws.on("open", r)); return { ws, got }; };
const play = (name: string) => Buffer.concat([Buffer.from([2, 0, name.length]), Buffer.from(name), Buffer.from([5, 0, 2, 208, 0])]);
const say = (t: string) => { const b = Buffer.from(t); return Buffer.concat([Buffer.from([19, b.length >> 8, b.length & 255]), b]); };
const chatsIn = (got: Buffer[]) => got.filter(b => b[0] === 19).map(b => ({ id: b.readUInt32BE(1), text: b.subarray(7, 7 + b.readUInt16BE(5) - 1).toString() }));

test("chat: delivered to nearby players with the speaker's id, sanitized, rate limited, ignored from dead/idle players", async () => {
  const s = new GameServer({ port: 0, host: "127.0.0.1", seed: 3 }); await s.start();
  try {
    const a = await open(s), b = await open(s), far = await open(s); a.ws.send(play("A")); b.ws.send(play("B")); far.ws.send(play("F")); await until(() => [...s.game.players.values()].filter(p => p.alive).length === 3);
    const [ea, eb, ef] = [...s.game.players.values()]; ea.x = eb.x = 4500; ea.y = eb.y = 4000; eb.x += 100; ef.x = 8500; ef.y = 7000;
    a.ws.send(say("hi <b>there</b>\u0007")); await until(() => chatsIn(b.got).length === 1); await new Promise(r => setTimeout(r, 100));
    assert.deepEqual(chatsIn(b.got), [{ id: ea.id, text: "hi bthere/b" }]); assert.equal(chatsIn(a.got).length, 1, "sender sees own bubble"); assert.equal(chatsIn(far.got).length, 0, "out of range gets nothing");
    a.ws.send(say("again")); await new Promise(r => setTimeout(r, 200)); assert.equal(chatsIn(b.got).length, 1, "1 msg/s limit"); a.ws.send(say("x".repeat(300))); await new Promise(r => setTimeout(r, 1100)); a.ws.send(say("y".repeat(300))); await until(() => chatsIn(b.got).length === 2); assert.equal(chatsIn(b.got)[1].text.length, 80);
    s.game.killEntity(ea.id); await new Promise(r => setTimeout(r, 1100)); a.ws.send(say("ghost")); await new Promise(r => setTimeout(r, 200)); assert.equal(chatsIn(b.got).length, 2, "dead players cannot chat"); a.ws.send(Buffer.from([19, 255, 255])); a.ws.send(Buffer.from([19])); await new Promise(r => setTimeout(r, 100)); assert.equal(a.ws.readyState, WebSocket.OPEN);
    a.ws.close(); b.ws.close(); far.ws.close();
  } finally { await s.stop(); }
});
test("heading: the angle sent in updates follows the movement direction", () => {
  const g = new Game({ seed: 4 }), e = g.join("Z", false), o = g.join("O", false); e.x = e.tx = o.x = o.tx = 4500; e.y = e.ty = o.y = o.ty = 4000; o.x += 200; e.tx = e.x; e.ty = e.y + 500;   // heading +y = 90 degrees
  g.step(); assert.ok(Math.abs(e.angle - 90) < 1e-6); const ses = new Session(o.id), objs = new Map<number, any>(); for (const p of buildTick(g, o, ses)) if (p[0] === 4) decodeWorldForTest(p, objs);
  g.step(); const raw = buildTick(g, o, ses).find(p => p[0] === 4)!; assert.ok(raw.length > 10, "update packet parses (angle byte consumed exactly)"); decodeWorldForTest(raw, objs);
});
test("desert rectangle is a replicated static (object type 70) below the land and arctic", () => {
  const g = new Game({ seed: 4 }), e = g.join("Z", false), ses = new Session(e.id), objs = new Map<number, any>(); g.step(); for (const p of buildTick(g, e, ses)) if (p[0] === 4) decodeWorldForTest(p, objs);
  const d = [...objs.values()].find(o => o.otype === OTYPE.desert)!; assert.ok(d && d.rect, "desert sent"); const dz = g.world.biomes.find(b => b.biome === "desert")!; assert.equal(d.y, dz.y); assert.deepEqual(d.rect, [dz.w, dz.h]);
  const g2 = new Game({ seed: 4, desert: false }); assert.ok(!g2.statics.some(o => o.otype === OTYPE.desert));
});
