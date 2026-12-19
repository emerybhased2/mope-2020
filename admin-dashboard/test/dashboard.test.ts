import test from "node:test"; import assert from "node:assert/strict"; import path from "node:path"; import type { AddressInfo } from "node:net";
import { createDashboard, type DashboardOpts } from "../src/server.js";

const publicDir = path.resolve(new URL("../../public", import.meta.url).pathname);
type Rec = { url: string; method: string; auth: string | null; body: unknown };
function boot(over: Partial<DashboardOpts> = {}, backend?: (r: Rec) => { status?: number; json: unknown } | undefined) {
  const log: Rec[] = [];
  const fake = (async (url: string, init: any) => {
    const r: Rec = { url, method: init.method, auth: init.headers.authorization, body: init.body ? JSON.parse(init.body) : undefined }; log.push(r);
    const o = backend?.(r) ?? defaults(r); return new Response(JSON.stringify(o.json), { status: o.status ?? 200 });
  }) as unknown as typeof fetch;
  const srv = createDashboard({ user: "admin", password: "correct horse battery", master: { url: "http://m", secret: "MSEC" }, region: { url: "http://r", secret: "RSEC" }, accounts: { url: "http://a", secret: "ASEC" }, sandboxHost: "sbhost", sandboxSecret: "SBSEC", publicDir, fetch: fake, ...over });
  return new Promise<{ base: string; log: Rec[]; close: () => void }>(res => srv.listen(0, "127.0.0.1", () => res({ base: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, log, close: () => { srv.close(); srv.closeAllConnections(); } })));
}
function defaults(r: Rec): { status?: number; json: any } {
  if (r.url === "http://m/servers") return { json: { servers: [{ id: "eu-1", name: "EU", region: "EU", mode: "normal", host: "h", port: 1, players: 3, capacity: 50, status: "online" }] } };
  if (r.url === "http://r/instances") return { json: { instances: [{ id: "eu-1", mode: "normal", state: "running", port: 7020 }, { id: "sb-1", mode: "sandbox", state: "running", controlPort: 7130, port: 7030 }] } };
  if (r.url === "http://a/admin/stats") return { json: { accounts: 4, banned: 1, activeLastDay: 2 } };
  if (r.url === "http://sbhost:7130/status") return { json: { tick: 9, seed: 1, rules: { paused: false }, players: [{}, {}], food: 5, ai: 2, connections: 1 } };
  return { json: { echoed: r.url } };
}
async function login(base: string, pw = "correct horse battery") {
  const r = await fetch(base + "/api/login", { method: "POST", body: JSON.stringify({ user: "admin", password: pw }) }); const j: any = await r.json();
  const sid = /sid=([\w-]+)/.exec(r.headers.get("set-cookie") ?? "")?.[1]; return { r, j, cookie: `sid=${sid}`, csrf: j.csrf as string, setCookie: r.headers.get("set-cookie") ?? "" };
}
const call = (base: string, s: { cookie: string; csrf: string }, method: string, p: string, body?: unknown, csrf = s.csrf) => fetch(base + "/api" + p, { method, headers: { cookie: s.cookie, "x-csrf-token": csrf }, body: body === undefined ? undefined : JSON.stringify(body) });

test("static UI is served with security headers; unknown paths 404", async () => {
  const s = await boot(); try {
    const r = await fetch(s.base + "/"); assert.equal(r.status, 200); assert.match(await r.text(), /mopeio-2020 admin/); assert.match(r.headers.get("content-security-policy")!, /default-src 'self'/); assert.equal(r.headers.get("x-frame-options"), "DENY");
    assert.equal((await fetch(s.base + "/app.js")).status, 200); assert.equal((await fetch(s.base + "/../package.json")).status, 404); assert.equal((await fetch(s.base + "/nope")).status, 404);
  } finally { s.close(); }
});
test("auth: no session -> 401; bad password; cookie flags; csrf required on writes; logout invalidates; expiry", async () => {
  let t = 1000; const s = await boot({ sessionMs: 5000, now: () => t, secureCookie: true }); try {
    assert.equal((await fetch(s.base + "/api/overview")).status, 401); assert.equal((await fetch(s.base + "/api/login", { method: "POST", body: JSON.stringify({ user: "admin", password: "x" }) })).status, 401);
    const a = await login(s.base); assert.match(a.setCookie, /HttpOnly/); assert.match(a.setCookie, /SameSite=Strict/); assert.match(a.setCookie, /Secure/);
    assert.equal((await call(s.base, a, "GET", "/session")).status, 200); assert.equal((await call(s.base, a, "POST", "/master/drain", { id: "eu-1", on: true }, "wrong")).status, 403); assert.equal((await call(s.base, a, "POST", "/master/drain", { id: "eu-1", on: true }, "")).status, 403);
    assert.equal((await call(s.base, a, "POST", "/master/drain", { id: "eu-1", on: true })).status, 200);
    t += 6000; assert.equal((await call(s.base, a, "GET", "/session")).status, 401, "expired"); const b = await login(s.base); await call(s.base, b, "POST", "/logout", {}); assert.equal((await call(s.base, b, "GET", "/session")).status, 401);
  } finally { s.close(); }
});
test("login is rate limited and refuses everything when no password is configured", async () => {
  const s = await boot(); try { for (let i = 0; i < 5; i++) assert.equal((await fetch(s.base + "/api/login", { method: "POST", body: JSON.stringify({ user: "admin", password: "no" + i }) })).status, 401); assert.equal((await fetch(s.base + "/api/login", { method: "POST", body: JSON.stringify({ user: "admin", password: "correct horse battery" }) })).status, 429); } finally { s.close(); }
  const n = await boot({ password: "" }); try { assert.equal((await fetch(n.base + "/api/login", { method: "POST", body: JSON.stringify({ user: "admin", password: "" }) })).status, 401); } finally { n.close(); }
});
test("overview aggregates all backends, isolates failures and never exposes secrets", async () => {
  const s = await boot({}, r => (r.url.startsWith("http://a/") ? { status: 502, json: { error: "backend_unreachable" } } : undefined)); try {
    const a = await login(s.base), r = await call(s.base, a, "GET", "/overview"), txt = await r.text(), j = JSON.parse(txt);
    assert.equal(j.master.ok, true); assert.equal(j.master.data[0].id, "eu-1"); assert.equal(j.instances.data.length, 2); assert.equal(j.accounts.ok, false); assert.equal(j.sandboxes[0].id, "sb-1"); assert.equal(j.sandboxes[0].status.players, 2);
    for (const sec of ["MSEC", "RSEC", "ASEC", "SBSEC", "correct horse"]) assert.ok(!txt.includes(sec), "no secret in response");
    assert.ok(s.log.some(x => x.url === "http://m/servers" && x.auth === "Bearer MSEC") && s.log.some(x => x.url === "http://sbhost:7130/status" && x.auth === "Bearer SBSEC"));
  } finally { s.close(); }
});
test("proxy routes: allowlists, path mapping, validation, backend errors pass through", async () => {
  const s = await boot(); try {
    const a = await login(s.base);
    assert.equal((await call(s.base, a, "POST", "/master/drain", { id: "../x", on: true })).status, 400); assert.equal((await call(s.base, a, "POST", "/master/drain", { id: "eu-1", on: "yes" })).status, 400);
    await call(s.base, a, "POST", "/region/instances/sb-1/restart", {}); assert.ok(s.log.some(x => x.url === "http://r/instances/sb-1/restart" && x.method === "POST" && x.auth === "Bearer RSEC"));
    assert.equal((await call(s.base, a, "GET", "/region/secrets")).status, 404); assert.equal((await call(s.base, a, "POST", "/region/instances/a%2F..%2Fb/start", {})).status, 404);
    await call(s.base, a, "GET", "/accounts/accounts?q=bob&limit=5"); assert.ok(s.log.some(x => x.url === "http://a/admin/accounts?q=bob&limit=5")); await call(s.base, a, "POST", "/accounts/accounts/abc-1/ban", { reason: "x" }); assert.ok(s.log.some(x => x.url === "http://a/admin/accounts/abc-1/ban" && (x.body as any).reason === "x"));
    assert.equal((await call(s.base, a, "POST", "/accounts/internal/verify", {})).status, 404); assert.equal((await call(s.base, a, "DELETE", "/accounts/accounts/a/ban")).status, 404);
    await call(s.base, a, "POST", "/sandbox/sb-1/player/teleport", { id: 3, x: 1, y: 2 }); assert.ok(s.log.some(x => x.url === "http://sbhost:7130/player/teleport" && (x.body as any).x === 1));
    await call(s.base, a, "GET", "/sandbox/sb-1/player?id=7"); assert.ok(s.log.some(x => x.url === "http://sbhost:7130/player?id=7"));
    assert.equal((await call(s.base, a, "POST", "/sandbox/eu-1/pause", {})).status, 404, "normal instances have no sandbox API"); assert.equal((await call(s.base, a, "POST", "/sandbox/sb-1/shutdown", {})).status, 404); assert.equal((await call(s.base, a, "GET", "/sandbox/sb-1/../../etc")).status, 404);
  } finally { s.close(); }
  const e = await boot({}, r => (r.url.startsWith("http://sbhost") ? { status: 400, json: { error: "unknown_rule:x" } } : undefined)); try { const a = await login(e.base); const r = await call(e.base, a, "POST", "/sandbox/sb-1/rules", { x: 1 }); assert.equal(r.status, 400); assert.equal(((await r.json()) as any).error, "unknown_rule:x"); } finally { e.close(); }
});
test("unreachable backends surface as 502/503 without crashing; unconfigured backend -> 503; audit records writes", async () => {
  const s = await boot({ region: undefined }); try { const a = await login(s.base); assert.equal((await call(s.base, a, "POST", "/region/instances/x/start", {})).status, 503); await call(s.base, a, "POST", "/master/drain", { id: "eu-1", on: true }); const au: any = await (await call(s.base, a, "GET", "/audit")).json(); assert.ok(au.audit.some((x: any) => x.path === "/api/master/drain" && x.status === 200)); } finally { s.close(); }
  const bad = await boot({}, () => { throw new Error("boom"); }); try { const a = await login(bad.base); assert.equal((await call(bad.base, a, "POST", "/master/drain", { id: "eu-1", on: true })).status, 502); const o: any = await (await call(bad.base, a, "GET", "/overview")).json(); assert.equal(o.master.ok, false); } finally { bad.close(); }
});
