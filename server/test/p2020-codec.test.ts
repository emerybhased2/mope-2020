import { test } from "node:test"; import assert from "node:assert/strict";
import { GameServer2020 } from "../src/p2020/game-server.js";
import { ANIMAL_EXTRA_NEW, ANIMAL_EXTRA_UPD } from "../src/p2020/codec.js";
import { parseWorld } from "./p2020-reader.js";
import WebSocket from "ws";

test("every op 4 the 2020 game server sends parses with an independent reader (no desync, no trailing bytes)", async () => {
  const gs = new GameServer2020({ port: 0, host: "127.0.0.1" }); await gs.start();
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`); const known = new Map(); let worlds = 0, other = new Set<number>(); const errs: string[] = [];
  ws.on("message", (d: Buffer) => { const b = new Uint8Array(d); if (b[0] === 4) { try { parseWorld(b, ANIMAL_EXTRA_NEW, ANIMAL_EXTRA_UPD, known); worlds++; } catch (e) { errs.push((e as Error).message); } } else other.add(b[0]); });
  await new Promise(r => ws.on("open", r));
  const w16 = (n: number) => [n >> 8, n & 255];
  ws.send(Buffer.from([1, 0, 0, 0, 1, 5, 66, 186, 55, 0, 0]));
  ws.send(Buffer.from([2, 0, ...w16(7), ...[...Buffer.from("tester")], ...w16(1280), ...w16(720), 0]));   // play
  ws.send(Buffer.from([5, ...w16(300), ...w16(100)]));
  await new Promise(r => setTimeout(r, 2500));
  ws.close(); await gs.stop();
  assert.deepEqual(errs.slice(0, 3), []); assert.ok(worlds > 20, "world updates seen: " + worlds); assert.ok(other.has(3) && other.has(6) && other.has(18) && other.has(2));
});

test("2020 chat (c2s 19 -> s2c 19) reaches nearby players, is sanitised and rate limited; ability key ops are accepted", async () => {
  const gs = new GameServer2020({ port: 0, host: "127.0.0.1" }); await gs.start();
  const w16 = (n: number) => [n >> 8, n & 255];
  const mk = async (name: string) => { const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`); const chats: { id: number; text: string }[] = [];
    ws.on("message", (d: Buffer) => { const b = new Uint8Array(d); if (b[0] === 19) { const n = (b[5] << 8) | b[6]; chats.push({ id: ((b[1] << 24) | (b[2] << 16) | (b[3] << 8) | b[4]) >>> 0, text: Buffer.from(b.subarray(7, 7 + n - 1)).toString() }); } });
    await new Promise(r => ws.on("open", r)); ws.send(Buffer.from([1, 0, 0, 0, 1, 5, 66, 186, 55, 0, 0]));
    ws.send(Buffer.from([2, 0, ...w16(name.length), ...Buffer.from(name), ...w16(1280), ...w16(720), 0])); return { ws, chats }; };
  const a = await mk("alice"), b = await mk("bobby"); await new Promise(r => setTimeout(r, 500));
  const ents = [...gs.game.players.values()]; const ea = ents.find(p => p.name === "alice")!, eb = ents.find(p => p.name === "bobby")!; eb.x = ea.x + 100; eb.y = ea.y;
  const say = (t: string) => { const bytes = Buffer.from(t); a.ws.send(Buffer.from([19, ...w16(bytes.length), ...bytes])); };
  say("hi <b>there</b>\u0007"); say("second too fast"); a.ws.send(Buffer.from([28, 1])); a.ws.send(Buffer.from([26]));
  await new Promise(r => setTimeout(r, 400));
  const aliceId = [...gs.game.players.values()].find(p => p.name === "alice")!.id;
  assert.deepEqual(a.chats, [{ id: aliceId, text: "hi bthere/b" }]); assert.deepEqual(b.chats.map(c => c.text), ["hi bthere/b"]);
  a.ws.close(); b.ws.close(); await gs.stop();
});
