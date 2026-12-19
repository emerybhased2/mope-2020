/** Task 15: game server <-> account server link (fake account server via injected fetch) + packet rate limit. */
import test from "node:test"; import assert from "node:assert/strict"; import { WebSocket } from "ws";
import { GameServer } from "../src/net.js"; import { AccountLink } from "../src/accounts-link.js";

const until = async (f: () => boolean, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timeout"); await new Promise(r => setTimeout(r, 20)); } };
function fakeAccounts() {
  const calls: { path: string; body: any; auth: string }[] = [];
  const f = (async (url: string, init: any) => {
    const path = new URL(url).pathname, body = JSON.parse(init.body); calls.push({ path, body, auth: init.headers.authorization });
    if (path === "/internal/verify") return body.token === "good-token" ? new Response(JSON.stringify({ account: { id: "acc-1", nickname: "Alice", skin: "default" } })) : new Response("{}", { status: 401 });
    return new Response("{}");
  }) as unknown as typeof fetch;
  return { calls, link: new AccountLink({ url: "http://acc", secret: "S", fetch: f }) };
}
const auth = (t: string) => { const b = Buffer.from(t); return Buffer.concat([Buffer.from([250, b.length >> 8, b.length & 255]), b]); };
const play = (name = "") => Buffer.concat([Buffer.from([2, 0, name.length]), Buffer.from(name), Buffer.from([5, 0, 2, 208, 0])]);

test("verified token links the connection; empty nickname falls back to the account nickname; death is recorded once", async () => {
  const { link, calls } = fakeAccounts(), s = new GameServer({ port: 0, host: "127.0.0.1", seed: 3, accounts: link }); await s.start();
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}`); await new Promise(r => ws.on("open", r)); ws.send(auth("good-token")); await until(() => calls.length === 1);
    assert.equal(calls[0].path, "/internal/verify"); assert.equal(calls[0].auth, "Bearer S"); await new Promise(r => setTimeout(r, 50)); ws.send(play("")); await until(() => [...s.game.players.values()].some(p => p.alive));
    const e = [...s.game.players.values()].find(p => p.alive)!; assert.equal(e.name, "Alice"); e.prog.xp = 321; s.game.killEntity(e.id); await until(() => calls.some(c => c.path === "/internal/record"));
    const rec = calls.find(c => c.path === "/internal/record")!; assert.deepEqual(rec.body, { accountId: "acc-1", xp: 321, kills: 0, died: true, tier: 1, bonusCoins: 0 });
    ws.close(); await until(() => s.game.players.size === 0); await new Promise(r => setTimeout(r, 100)); assert.equal(calls.filter(c => c.path === "/internal/record").length, 1, "no double report on disconnect");
  } finally { await s.stop(); }
});
test("leaving alive reports died:false; bad token and anonymous play are not recorded", async () => {
  const { link, calls } = fakeAccounts(), s = new GameServer({ port: 0, host: "127.0.0.1", accounts: link }); await s.start();
  try {
    const a = new WebSocket(`ws://127.0.0.1:${s.port}`); await new Promise(r => a.on("open", r)); a.send(auth("good-token")); await until(() => calls.length === 1); await new Promise(r => setTimeout(r, 50)); a.send(play("Zed")); await until(() => [...s.game.players.values()].some(p => p.alive)); a.close();
    await until(() => calls.some(c => c.path === "/internal/record")); assert.equal(calls.at(-1)!.body.died, false); assert.equal(calls.at(-1)!.body.accountId, "acc-1");
    const n = calls.length, b = new WebSocket(`ws://127.0.0.1:${s.port}`); await new Promise(r => b.on("open", r)); b.send(auth("forged")); await until(() => calls.length === n + 1); const c = new WebSocket(`ws://127.0.0.1:${s.port}`); await new Promise(r => c.on("open", r)); c.send(play("Anon"));
    await new Promise(r => setTimeout(r, 200)); b.close(); c.close(); await new Promise(r => setTimeout(r, 300)); assert.equal(calls.length, n + 1, "only the verify attempt: nothing recorded for forged/anonymous");
  } finally { await s.stop(); }
});
test("account server down: play continues anonymously", async () => {
  const link = new AccountLink({ url: "http://acc", secret: "S", fetch: (async () => { throw new Error("down"); }) as any }), s = new GameServer({ port: 0, host: "127.0.0.1", accounts: link }); await s.start();
  try { const ws = new WebSocket(`ws://127.0.0.1:${s.port}`); await new Promise(r => ws.on("open", r)); ws.send(auth("good-token")); ws.send(play("Bob")); await until(() => [...s.game.players.values()].some(p => p.alive && p.name === "Bob")); ws.close(); } finally { await s.stop(); }
});
test("malformed auth packets are ignored; flooding closes the connection (rate limit)", async () => {
  const { link } = fakeAccounts(), s = new GameServer({ port: 0, host: "127.0.0.1", accounts: link, maxPacketsPerSecond: 50 }); await s.start();
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}`); await new Promise(r => ws.on("open", r)); ws.send(Buffer.from([250])); ws.send(Buffer.from([250, 255, 255, 1])); await new Promise(r => setTimeout(r, 100)); assert.equal(ws.readyState, WebSocket.OPEN);
    const closed = new Promise<number>(r => ws.on("close", c => r(c))); for (let i = 0; i < 200; i++) ws.send(Buffer.from([255])); assert.equal(await closed, 1008); assert.ok(s.stats.rateLimited >= 1);
  } finally { await s.stop(); }
});
