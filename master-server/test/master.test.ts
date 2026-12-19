import test from "node:test"; import assert from "node:assert/strict";
import type { AddressInfo } from "node:net"; import { WebSocketServer, WebSocket } from "ws";
import { Registry, TTL_MS, PURGE_MS, UNKNOWN_COUNT } from "../src/registry.js";
import { encodeMasterReply } from "../src/binary.js";
import { createMasterHttp } from "../src/http.js";

const mk = () => { let t = 1_000_000; const clock = { now: () => t, adv: (ms: number) => (t += ms) };
  const reg = new Registry(clock.now, async h => (h === "eu.example" ? "203.0.113.9" : null)); return { reg, clock }; };
const srv = (id: string, extra: any = {}) => ({ id, name: id, region: "USA-East", host: "10.0.0.1", capacity: 10, ...extra });

test("register validates input, resolves hostnames to IPv4", async () => {
  const { reg } = mk();
  assert.equal((await reg.register(srv("a"))).ipv4, "10.0.0.1");
  assert.equal((await reg.register(srv("b", { host: "eu.example" }))).ipv4, "203.0.113.9");
  assert.equal((await reg.register(srv("c", { host: "nowhere.invalid" }))).ipv4, null);
  await assert.rejects(reg.register(srv("bad id!")), /bad_id/);
  await assert.rejects(reg.register(srv("x", { port: 99999 })), /bad_port/);
  await assert.rejects(reg.register(srv("x", { region: "<script>" })), /bad_region/);
});

test("heartbeat, TTL expiry to offline, revival, purge", async () => {
  const { reg, clock } = mk(); await reg.register(srv("a")); reg.heartbeat("a", 3);
  clock.adv(TTL_MS + 1); reg.sweep(); assert.equal(reg.servers.get("a")!.status, "offline");
  assert.equal(reg.totalPlayers(), 0, "offline servers do not count");
  reg.heartbeat("a", 4); assert.equal(reg.servers.get("a")!.status, "online");
  clock.adv(PURGE_MS + 1); reg.sweep(); assert.equal(reg.servers.size, 0);
  assert.throws(() => reg.heartbeat("a", 1), /unknown_server/);
});

test("matchmaking: joinable only, region preference, fill-warm policy, drain, full", async () => {
  const { reg } = mk();
  await reg.register(srv("us1")); await reg.register(srv("us2")); await reg.register(srv("eu1", { region: "Europe" }));
  reg.heartbeat("us1", 2); reg.heartbeat("us2", 5); reg.heartbeat("eu1", 0);
  assert.equal(reg.matchmake("USA-East")!.id, "us2", "busiest below 80%");
  assert.equal(reg.matchmake("Europe")!.id, "eu1");
  reg.heartbeat("us2", 9); assert.equal(reg.matchmake("USA-East")!.id, "us1", "us2 is past 80% so the warm one wins");
  reg.heartbeat("us2", 10); reg.heartbeat("us1", 10); assert.equal(reg.matchmake("USA-East")!.id, "eu1", "region full -> other region");
  reg.setDraining("eu1", true); assert.equal(reg.matchmake("USA-East"), null, "nothing joinable");
  reg.setDraining("eu1", false); assert.equal(reg.matchmake("USA-East", ["eu1"]), null, "exclude list honoured");
});

// Decode a master reply exactly as the 2018 client does (client.js masterWs.onmessage)
function client2018(buf: Uint8Array) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); let o = 0; const out: any = { rows: [] as [string, number][], named: [] as [string, number][] };
  const op = dv.getUint8(o++);
  if (op === 100) { out.total = dv.getUint32(o); o += 4; const n = dv.getUint16(o); o += 2;
    for (let i = 0; i < n; i++) { let ip = dv.getUint32(o); o += 4; let s: any = ip % 256; for (let r = 3; r > 0; r--) { ip = Math.floor(ip / 256); s = (ip % 256) + "." + s; } const c = dv.getUint16(o); o += 2; out.rows.push([s, c === 60000 ? -1 : c]); } }
  if (op === 101) { const n = dv.getUint16(o); o += 2; for (let i = 0; i < n; i++) { const l = dv.getUint8(o++); const h = new TextDecoder().decode(buf.subarray(o, o + l)); o += l; const c = dv.getUint16(o); o += 2; out.named.push([h, c === 60000 ? -1 : c]); } }
  return { op, ...out };
}
test("2018 master packet: IPv4 rows (60000 = unknown) + hostname extension", async () => {
  const { reg, clock } = mk();
  await reg.register(srv("a", { host: "192.168.1.5" })); await reg.register(srv("b", { host: "eu.example" })); await reg.register(srv("c", { host: "10.9.8.7" }));
  reg.heartbeat("a", 7); reg.heartbeat("b", 12); reg.heartbeat("c", 1);
  const [p100, p101] = encodeMasterReply(reg).map(client2018);
  assert.equal(p100.total, 20);
  assert.deepEqual(p100.rows.sort(), [["10.9.8.7", 1], ["192.168.1.5", 7], ["203.0.113.9", 12]].sort(), "hostnames resolved to IPv4 also appear as IPv4 rows");
  assert.deepEqual(p101.named, [["eu.example", 12]], "named server matched by hostname");
  clock.adv(TTL_MS + 1); reg.sweep(); reg.heartbeat("a", 7);
  const after = encodeMasterReply(reg).map(client2018);
  assert.deepEqual(after[1].named, [["eu.example", -1]]); assert.ok(after[0].rows.some((r: any) => r[0] === "10.9.8.7" && r[1] === -1));
});

test("http API: auth, register/heartbeat/matchmake/config.js/drain; ws master protocol", async () => {
  const { reg } = mk(); const http = createMasterHttp(reg, { secret: "s", adminSecret: "adm", allowedOrigins: ["*"], clientConfig: { gamePort: 7020 } });
  await new Promise<void>(r => http.listen(0, "127.0.0.1", r)); const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const call = async (m: string, p: string, b?: unknown, tok?: string) => { const r = await fetch(base + p, { method: m, headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); return { status: r.status, text: t, json: (() => { try { return JSON.parse(t); } catch { return null; } })() }; };
  assert.equal((await call("POST", "/register", srv("g1"))).status, 401);
  assert.equal((await call("POST", "/register", srv("g1"), "nope")).status, 401);
  assert.equal((await call("POST", "/register", srv("g1"), "s")).status, 200);
  assert.equal((await call("POST", "/heartbeat", { id: "g1", players: 3 }, "s")).json.server.players, 3);
  assert.equal((await call("POST", "/heartbeat", { id: "zz", players: 3 }, "s")).status, 404);
  assert.equal((await call("GET", "/matchmake?region=USA-East")).json.server.id, "g1");
  const cfg = (await call("GET", "/config.js")).text; assert.match(cfg, /^window\.MOPE_CONFIG=/); assert.match(cfg, /"servers":\[\{"name":"g1","host":"10.0.0.1","region":"USA-East"\}\]/);
  assert.equal((await call("POST", "/admin/drain", { id: "g1" }, "s")).status, 401, "game-server secret cannot drain");
  assert.equal((await call("POST", "/admin/drain", { id: "g1" }, "adm")).json.server.status, "draining");
  assert.equal((await call("GET", "/matchmake")).status, 503);
  // binary client protocol over a real WebSocket
  const wss = new WebSocketServer({ port: 0 }); wss.on("connection", ws => ws.on("message", () => { for (const m of encodeMasterReply(reg)) ws.send(m); }));
  const ws = new WebSocket(`ws://127.0.0.1:${(wss.address() as AddressInfo).port}`); ws.binaryType = "arraybuffer";
  const got: Uint8Array[] = []; await new Promise<void>(r => { ws.on("open", () => ws.send(new Uint8Array([200]))); ws.on("message", d => { got.push(new Uint8Array(d as ArrayBuffer)); r(); }); });
  assert.equal(client2018(got[0]).op, 100); ws.close(); wss.close(); http.close(); http.closeAllConnections();
});

test("sandbox servers are only matched when requested, and are reported with their mode", async () => {
  const { reg } = mk(); await reg.register(srv("n1")); await reg.register(srv("sb", { mode: "sandbox", players: 0 }));
  assert.equal(reg.matchmake("USA-East")!.id, "n1"); assert.equal(reg.matchmake("USA-East", [], "sandbox")!.id, "sb");
  await reg.setDraining?.("n1", true); assert.equal(reg.matchmake("USA-East"), null, "a sandbox is never a fallback for normal play");
  assert.equal(reg.list().find(s => s.id === "sb")!.mode, "sandbox");
});
