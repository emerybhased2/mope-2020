// Load test: N protocol-level bots (spawn + steering, real 2018 binary protocol) against an in-process GameServer.
// usage: node tests/load-test.mjs [bots=100] [seconds=20]   Reports tick cost vs the 40 ms (25 Hz) budget, bytes out, packet counts.
import { createRequire } from "node:module"; import path from "node:path"; import assert from "node:assert/strict";
const repo = path.resolve(new URL("..", import.meta.url).pathname), require = createRequire(import.meta.url), WebSocket = require(path.join(repo, "server/node_modules/ws"));
const { GameServer } = await import(path.join(repo, "server/dist/server/src/net.js"));
const N = Number(process.argv[2] ?? 100), SECS = Number(process.argv[3] ?? 20), PORT = 17900;
const srv = new GameServer({ port: PORT, seed: 3, maxPlayers: N + 5, maxPacketsPerSecond: 1000 }); await srv.start();
let bytes = 0, msgs = 0, open = 0, spawned = 0; const socks = [];
for (let i = 0; i < N; i++) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`); ws.binaryType = "nodebuffer"; socks.push(ws);
  ws.on("message", d => { bytes += d.length; msgs++; }); ws.on("error", () => {});
  ws.on("open", () => { open++; const nick = Buffer.from("bot" + i); ws.send(Buffer.concat([Buffer.from([2, 0, nick.length]), nick, Buffer.from([5, 0, 2, 208, 0])])); spawned++;
    ws.timer = setInterval(() => { if (ws.readyState === 1) { const a = Math.random() * 65535 | 0; ws.send(Buffer.from([5, a >> 8, a & 255, 255])); } }, 200 + (i % 7) * 20); });
}
await new Promise(r => setTimeout(r, 1500)); const f0 = { ...srv.perf }; const b0 = bytes, m0 = msgs; srv.perf.ticks = srv.perf.totalMs = srv.perf.maxMs = srv.perf.overruns = 0;
await new Promise(r => setTimeout(r, SECS * 1000));
const f = srv.perf, avg = f.totalMs / f.ticks, res = { bots: N, connected: open, seconds: SECS, ticks: f.ticks, avgTickMs: +avg.toFixed(2), maxTickMs: +f.maxMs.toFixed(1), budgetMs: 40, overruns: f.overruns, kbPerSecPerBot: +((bytes - b0) / SECS / N / 1024).toFixed(2), msgsPerSecPerBot: +((msgs - m0) / SECS / N).toFixed(1), rssMB: Math.round(process.memoryUsage().rss / 1048576) };
console.log(JSON.stringify(res));
for (const s of socks) { clearInterval(s.timer); s.terminate(); } await srv.stop();
assert.equal(res.connected, N, "all bots connected"); assert.ok(avg < 20, `average tick ${avg.toFixed(1)} ms must stay under half the 40 ms budget`); assert.ok(f.overruns / f.ticks < 0.02, "<2% of ticks may overrun the budget");
console.log("load-test OK"); process.exit(0);
