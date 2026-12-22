import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { Store } from "../src/store.js";
import { Accounts } from "../src/accounts.js";
import { createHttpServer } from "../src/http.js";

async function boot(file: string | null = null, rateLimit?: { windowMs: number; max: number }) {
  const store = new Store(file); await store.load();
  const acc = new Accounts(store);
  const srv = createHttpServer(acc, { internalSecret: "s3cret", adminSecret: "adm1n", allowedOrigins: ["http://ok.test"], rateLimit });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const call = async (method: string, p: string, body?: unknown, token?: string, extra: Record<string, string> = {}) => {
    const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: (await r.json().catch(() => ({}))) as any, headers: r.headers };
  };
  return { call, close: () => { srv.close(); srv.closeAllConnections(); }, store };
}

test("register, login, me, logout", async () => {
  const s = await boot();
  assert.equal((await s.call("POST", "/api/register", { username: "Bob_1", password: "hunter22!" })).status, 201);
  assert.equal((await s.call("POST", "/api/register", { username: "bob_1", password: "hunter22!" })).status, 409);
  assert.equal((await s.call("POST", "/api/register", { username: "a", password: "hunter22!" })).json.error, "bad_username");
  const hint = (await s.call("POST", "/api/register", { username: "my-name@x y", password: "hunter22!" })).json; assert.equal(hint.error, "bad_username"); assert.match(hint.message, /not allowed: - @ space/);
  assert.match((await s.call("POST", "/api/register", { username: "okname", password: "short" })).json.message, /Password must be 8-128 characters \(you typed 5\)/);
  assert.equal((await s.call("POST", "/api/register", { username: "okname", password: "short" })).json.error, "bad_password");
  const bad = await s.call("POST", "/api/login", { username: "bob_1", password: "wrongpass" });
  assert.equal(bad.status, 401);
  const ok = await s.call("POST", "/api/login", { username: "BOB_1", password: "hunter22!" });
  assert.equal(ok.status, 200);
  assert.ok(!JSON.stringify(ok.json).includes("passwordHash"));
  const me = await s.call("GET", "/api/me", undefined, ok.json.token);
  assert.equal(me.json.account.username, "Bob_1");
  assert.equal(me.json.account.profile.nickname, "Bob_1");
  assert.equal((await s.call("GET", "/api/me")).status, 401);
  await s.call("POST", "/api/logout", {}, ok.json.token);
  assert.equal((await s.call("GET", "/api/me", undefined, ok.json.token)).status, 401);
  s.close();
});

test("profile update, skin lock, password change invalidates sessions", async () => {
  const s = await boot();
  await s.call("POST", "/api/register", { username: "carol", password: "password1" });
  const { json: { token } } = await s.call("POST", "/api/login", { username: "carol", password: "password1" });
  const p = await s.call("PATCH", "/api/profile", { nickname: "<b>Carol the Great and Powerful</b>" }, token);
  assert.equal(p.json.account.profile.nickname, "bCarol the Great ".trim().slice(0, 15));
  assert.ok(!p.json.account.profile.nickname.includes("<"));
  assert.equal((await s.call("PATCH", "/api/profile", { skin: "gold" }, token)).status, 403);
  assert.equal((await s.call("POST", "/api/password", { oldPassword: "nope", newPassword: "newpassw0rd" }, token)).status, 401);
  assert.equal((await s.call("POST", "/api/password", { oldPassword: "password1", newPassword: "newpassw0rd" }, token)).status, 200);
  assert.equal((await s.call("GET", "/api/me", undefined, token)).status, 401);
  assert.equal((await s.call("POST", "/api/login", { username: "carol", password: "newpassw0rd" })).status, 200);
  s.close();
});

test("lockout after repeated failures", async () => {
  const s = await boot();
  await s.call("POST", "/api/register", { username: "dave", password: "password1" });
  for (let i = 0; i < 5; i++) assert.equal((await s.call("POST", "/api/login", { username: "dave", password: "bad-bad-bad" })).status, 401);
  assert.equal((await s.call("POST", "/api/login", { username: "dave", password: "password1" })).status, 429);
  s.close();
});

test("persistence across restart, file holds no plaintext password", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "acc-"));
  const f = path.join(dir, "a.json");
  let s = await boot(f);
  await s.call("POST", "/api/register", { username: "erin", password: "plaintext-pw-1" });
  const { json } = await s.call("POST", "/api/login", { username: "erin", password: "plaintext-pw-1" });
  s.close();
  assert.ok(!(await readFile(f, "utf8")).includes("plaintext-pw-1"));
  assert.ok(!(await readFile(f, "utf8")).includes(json.token));
  s = await boot(f);
  assert.equal((await s.call("GET", "/api/me", undefined, json.token)).json.account.username, "erin");
  s.close();
});

test("internal verify/record require the shared secret; stats accumulate", async () => {
  const s = await boot();
  await s.call("POST", "/api/register", { username: "fay", password: "password1" });
  const { json: { token, account } } = await s.call("POST", "/api/login", { username: "fay", password: "password1" });
  assert.equal((await s.call("POST", "/internal/verify", { token })).status, 401);
  assert.equal((await s.call("POST", "/internal/verify", { token }, "wrong")).status, 401);
  const v = await s.call("POST", "/internal/verify", { token }, "s3cret");
  assert.equal(v.json.account.id, account.id);
  await s.call("POST", "/internal/record", { accountId: account.id, xp: 1200, kills: 3, died: true, tier: 4, coins: 5 }, "s3cret");
  const r = await s.call("POST", "/internal/record", { accountId: account.id, xp: 300, kills: 1, died: true, tier: 2, coins: -9 }, "s3cret");
  const p = r.json.account.profile;
  assert.deepEqual([p.bestXp, p.totalXp, p.kills, p.deaths, p.gamesPlayed, p.highestTier, p.coins], [1200, 1500, 4, 2, 2, 4, 5]);
  assert.equal((await s.call("GET", "/api/leaderboard")).json.top[0].username, "fay");
  s.close();
});

test("delete account, CORS allowlist, rate limit", async () => {
  const s = await boot(null, { windowMs: 60_000, max: 6 });
  await s.call("POST", "/api/register", { username: "gus", password: "password1" });
  const { json: { token } } = await s.call("POST", "/api/login", { username: "gus", password: "password1" });
  assert.equal((await s.call("GET", "/api/me", undefined, token, { origin: "http://ok.test" })).headers.get("access-control-allow-origin"), "http://ok.test");
  assert.equal((await s.call("GET", "/api/me", undefined, token, { origin: "http://evil.test" })).headers.get("access-control-allow-origin"), null);
  assert.equal((await s.call("DELETE", "/api/account", { password: "wrong-pass" }, token)).status, 401);
  assert.equal((await s.call("DELETE", "/api/account", { password: "password1" }, token)).status, 200);
  assert.equal((await s.call("POST", "/api/login", { username: "gus", password: "password1" })).status, 429); // 7th request in window
  s.close();
});

test("admin API: auth, list/search, ban blocks login and kills sessions, unban, coins, revoke, delete", async () => {
  const s = await boot(); try {
    await s.call("POST", "/api/register", { username: "alice", password: "password1" }); await s.call("POST", "/api/register", { username: "bobby", password: "password2" });
    const tok = (await s.call("POST", "/api/login", { username: "alice", password: "password1" })).json.token; const adm = (m: string, p: string, b?: unknown) => s.call(m, p, b, "adm1n");
    assert.equal((await s.call("GET", "/admin/accounts")).status, 401); assert.equal((await s.call("GET", "/admin/accounts", undefined, "s3cret")).status, 401, "internal secret is not an admin secret"); assert.equal((await s.call("GET", "/admin/accounts", undefined, tok)).status, 401, "player tokens are not admin");
    const l = await adm("GET", "/admin/accounts?q=ali"); assert.equal(l.json.total, 1); const id = l.json.accounts[0].id; assert.equal(l.json.accounts[0].passwordHash, undefined, "no hashes leak"); assert.equal((await adm("GET", "/admin/stats")).json.accounts, 2);
    const b = await adm("POST", `/admin/accounts/${id}/ban`, { reason: "cheating <b>" }); assert.equal(b.json.banned.reason, "cheating b"); assert.equal((await s.call("GET", "/api/me", undefined, tok)).status, 401, "ban revoked the session");
    const lg = await s.call("POST", "/api/login", { username: "alice", password: "password1" }); assert.equal(lg.status, 403); assert.equal(lg.json.error, "banned");
    assert.equal((await adm("POST", `/admin/accounts/${id}/unban`)).json.banned, null); assert.equal((await s.call("POST", "/api/login", { username: "alice", password: "password1" })).status, 200);
    assert.equal((await adm("POST", `/admin/accounts/${id}/coins`, { coins: 250 })).json.profile.coins, 250); assert.equal((await adm("POST", `/admin/accounts/${id}/coins`, { coins: -1 })).status, 400);
    const t2 = (await s.call("POST", "/api/login", { username: "alice", password: "password1" })).json.token; await adm("POST", `/admin/accounts/${id}/revoke-sessions`); assert.equal((await s.call("GET", "/api/me", undefined, t2)).status, 401);
    assert.equal((await adm("DELETE", `/admin/accounts/${id}`)).status, 200); assert.equal((await adm("GET", `/admin/accounts/${id}`)).status, 404); assert.equal((await adm("GET", "/admin/nope")).status, 404);
  } finally { s.close(); }
});
