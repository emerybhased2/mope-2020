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
