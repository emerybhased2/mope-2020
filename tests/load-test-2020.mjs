// Load test for the 2020 protocol: N bots (hello + spawn + steer + occasional chat/ability keys) against GameServer2020 (TS, in-process, tick timed)
// or the Java server (TARGET=java, separate process). Reports bytes out, world-update cadence seen by the bots and, for TS, tick cost vs the 40 ms budget.
// usage: [TARGET=java] node tests/load-test-2020.mjs [bots=60] [seconds=15]
import { createRequire } from "node:module"; import path from "node:path"; import { spawn } from "node:child_process"; import assert from "node:assert/strict";
const repo = path.resolve(new URL("..", import.meta.url).pathname), require = createRequire(import.meta.url), WebSocket = require(path.join(repo, "server/node_modules/ws"));
const N = Number(process.argv[2] ?? 60), SECS = Number(process.argv[3] ?? 15), PORT = 17920, java = process.env.TARGET === "java";
let srv, proc; const tick = { n: 0, total: 0, max: 0, over: 0 };
if (java) {
  proc = spawn("java", ["-cp", path.join(repo, "java/server/target/server-0.1.0.jar"), "io.mope2020.server.p2020.Main2020"], { env: { ...process.env, PORT: String(PORT), MAX_PLAYERS: String(N + 5) }, stdio: "ignore" });
  await new Promise(r => setTimeout(r, 3000));
} else {
  const { GameServer2020 } = await import(path.join(repo, "server/dist/server/src/p2020/game-server.js"));
  srv = new GameServer2020({ port: PORT, host: "127.0.0.1", seed: 3, maxPlayers: N + 5 }); await srv.start();
  const orig = srv.tick.bind(srv); srv.tick = () => { const t = performance.now(); orig(); const d = performance.now() - t; tick.n++; tick.total += d; if (d > tick.max) tick.max = d; if (d > 40) tick.over++; };
}
const w16 = n => [n >> 8, n & 255]; let bytes = 0, worlds = 0, open = 0, alive = 0, chats = 0; const socks = [], gaps = []; let last = 0;
for (let i = 0; i < N; i++) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`); ws.binaryType = "nodebuffer"; socks.push(ws); ws.on("error", () => {});
  ws.on("message", d => { bytes += d.length; if (d[0] === 6) alive++; if (d[0] === 19) chats++; if (d[0] === 4) { worlds++; if (i === 0) { const t = performance.now(); if (last) gaps.push(t - last); last = t; } } });
  ws.on("open", () => { open++; ws.send(Buffer.from([1, 0, 0, 0, 1, 5, 66, 186, 55, 0, 0]));
    const nick = Buffer.from("bot" + i); ws.send(Buffer.from([2, 0, ...w16(nick.length), ...nick, ...w16(1280), ...w16(720), 0]));
    ws.timer = setInterval(() => { if (ws.readyState !== 1) return; ws.send(Buffer.from([5, ...w16((Math.random() * 1200 - 600) & 0xffff), ...w16((Math.random() * 700 - 350) & 0xffff)]));
      const r = Math.random(); if (r < 0.03) { const t = Buffer.from("hi " + i); ws.send(Buffer.from([19, ...w16(t.length), ...t])); } else if (r < 0.1) { ws.send(Buffer.from([21, 1])); ws.send(Buffer.from([21, 0])); } }, 100 + (i % 7) * 20); });
}
await new Promise(r => setTimeout(r, 2500)); const b0 = bytes, w0 = worlds; gaps.length = 0; tick.n = tick.total = tick.max = tick.over = 0;
await new Promise(r => setTimeout(r, SECS * 1000));
gaps.sort((a, b) => a - b); const p = q => gaps.length ? +gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))].toFixed(1) : 0;
const res = { target: java ? "java" : "ts", bots: N, connected: open, spawned: alive, seconds: SECS, worldPerSecPerBot: +((worlds - w0) / N / SECS).toFixed(1), kbPerSecPerBot: +((bytes - b0) / 1024 / N / SECS).toFixed(1), chatsRelayed: chats,
  worldGapMs: { p50: p(0.5), p95: p(0.95), max: p(1) }, ...(java ? {} : { ticks: tick.n, avgTickMs: +(tick.total / tick.n).toFixed(2), maxTickMs: +tick.max.toFixed(1), overruns: tick.over }) };
console.log(JSON.stringify(res));
for (const s of socks) { clearInterval(s.timer); s.terminate(); } if (srv) await srv.stop(); if (proc) proc.kill();
assert.equal(res.connected, N, "all bots connected"); assert.equal(res.spawned, N, "every bot received op 6 (alive)");
assert.ok(res.worldPerSecPerBot > 10, "world updates keep flowing"); assert.ok(res.worldGapMs.p95 < 150, "p95 world-update gap under 150 ms");
if (!java) { assert.ok(res.avgTickMs < 30, "average tick under 75% of the 40 ms budget (bots share this process, which inflates it)"); assert.ok(res.overruns / res.ticks < 0.08, "<8% of ticks overrun (the strict check is the 30 ms average; single spikes come from CPU noise with 60 in-process bots)"); }
console.log("load-test-2020 OK (" + res.target + ")"); process.exit(0);
