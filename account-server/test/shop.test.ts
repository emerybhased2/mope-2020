import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { Store } from "../src/store.js";
import { Accounts } from "../src/accounts.js";
import { Shop, loadCatalog, earnCoins } from "../src/shop.js";
import { createHttpServer } from "../src/http.js";

async function boot(now = () => Date.UTC(2026, 11, 19, 12)) {
  const store = new Store(null); await store.load(); const acc = new Accounts(store, now, new Shop(loadCatalog(), now));
  const srv = createHttpServer(acc, { internalSecret: "s3cret", adminSecret: "adm1n", allowedOrigins: ["*"] });
  await new Promise<void>(r => srv.listen(0, "127.0.0.1", r)); const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const call = async (method: string, p: string, body?: unknown, token?: string, secret?: string) => { const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(token || secret ? { authorization: `Bearer ${token ?? secret}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: (await r.json().catch(() => ({}))) as any }; };
  const user = async (name = "shopper") => { await call("POST", "/api/register", { username: name, password: "password123" }); const l = await call("POST", "/api/login", { username: name, password: "password123" }); return { token: l.json.token as string, id: l.json.account.id as string }; };
  return { call, user, acc, close: () => { srv.close(); srv.closeAllConnections(); } };
}

test("catalogue is the live snapshot: 356 skins, 6 bundles (3 live + 2 locked + cosmic), 12 packs, two currencies", () => {
  const c = loadCatalog(); assert.equal(c.skins.length, 356); assert.equal(c.bundles.length, 6); assert.equal(c.packs.length, 12); assert.deepEqual(Object.keys(c.currencies).sort(), ["GEMS", "MOPECOINS"]);
  assert.ok(c.bundles.every(b => b.items.every(i => c.skins.some(s => s.id === i))), "bundle items exist");
});

test("daily shelf is deterministic per UTC day, 6 distinct purchasable skins, and rotates", async () => {
  const s = new Shop(loadCatalog(), () => Date.UTC(2026, 11, 19, 1)), s2 = new Shop(loadCatalog(), () => Date.UTC(2026, 11, 19, 23)), s3 = new Shop(loadCatalog(), () => Date.UTC(2026, 11, 20, 1));
  assert.deepEqual(s.daily(), s2.daily()); assert.notDeepEqual(s.daily(), s3.daily()); assert.equal(new Set(s.daily()).size, 6);
});

test("purchase flow: needs auth, insufficient funds, buy skin, no double buy, equip needs ownership", async () => {
  const t = await boot(); try {
    assert.equal((await t.call("GET", "/api/store")).status, 401);
    const u = await t.user(); const v = await t.call("GET", "/api/store", undefined, u.token); assert.equal(v.status, 200); assert.deepEqual(v.json.wallet, { MOPECOINS: 0, GEMS: 0 });
    const cheap = loadCatalog().skins.find(s => s.currency === "MOPECOINS" && s.price === 1000 && s.animal2020 === "Arctic Fox")!;
    assert.equal((await t.call("POST", "/api/store/purchase", { productId: cheap.id }, u.token)).json.error, "insufficient_funds");
    assert.equal((await t.call("POST", "/api/loadout/equip", { itemId: cheap.id }, u.token)).json.error, "not_owned");
    assert.equal((await t.call("POST", `/admin/accounts/${u.id}/wallet`, { currency: "MOPECOINS", amount: 1500 }, undefined, "adm1n")).status, 200);
    const b = await t.call("POST", "/api/store/purchase", { productId: cheap.id }, u.token); assert.equal(b.status, 200); assert.equal(b.json.wallet.MOPECOINS, 500); assert.ok(b.json.owned.includes(cheap.id));
    assert.equal((await t.call("POST", "/api/store/purchase", { productId: cheap.id }, u.token)).json.error, "already_owned"); assert.equal((await t.call("GET", "/api/store", undefined, u.token)).json.wallet.MOPECOINS, 500, "failed buys cost nothing");
    const e = await t.call("POST", "/api/loadout/equip", { itemId: cheap.id }, u.token); assert.equal(e.json.loadout["arctic_fox"], cheap.id);
    const ver = await t.call("POST", "/internal/verify", { token: u.token }, undefined, "s3cret"); assert.deepEqual(ver.json.account.skins, { "Arctic Fox": cheap.id });
    assert.equal((await t.call("POST", "/api/loadout/unequip", { animal: "arctic_fox" }, u.token)).json.loadout["arctic_fox"], undefined);
  } finally { t.close(); }
});

test("gems skins use the GEMS wallet; bundles price in what you do not own; hostile input rejected", async () => {
  const t = await boot(); try {
    const u = await t.user("gemmer"), cat = loadCatalog(), gem = cat.skins.find(s => s.currency === "GEMS")!;
    await t.call("POST", `/admin/accounts/${u.id}/wallet`, { currency: "GEMS", amount: gem.price }, undefined, "adm1n"); const r = await t.call("POST", "/api/store/purchase", { productId: gem.id }, u.token);
    assert.equal(r.status, 200); assert.equal(r.json.wallet.GEMS, 0); assert.equal(r.json.wallet.MOPECOINS, 0);
    const bundle = cat.bundles[0], full = t.acc.shop!.bundleView(bundle, new Set()); assert.equal(full.youPay, bundle.price);
    await t.call("POST", `/admin/accounts/${u.id}/grant`, { itemId: bundle.items[0] }, undefined, "adm1n"); const part = (await t.call("GET", "/api/store", undefined, u.token)).json.bundles.find((b: any) => b.id === bundle.id); assert.ok(part.youPay < bundle.price && part.youPay > 0);
    for (const bad of [undefined, 5, {}, "../etc", "nope", "__proto__"]) assert.ok([400, 403, 404].includes((await t.call("POST", "/api/store/purchase", { productId: bad }, u.token)).status));
    assert.equal((await t.call("POST", "/api/store/packs/purchase", { sku: cat.packs[0].sku }, u.token)).status, 501, "no real payments");
    assert.equal((await t.call("POST", `/admin/accounts/${u.id}/wallet`, { currency: "GEMS", amount: -5 }, undefined, "adm1n")).status, 400);
  } finally { t.close(); }
});

test("earn rule and legacy accounts without economy fields", async () => {
  assert.equal(earnCoins(1000, 2), 30); assert.equal(earnCoins(1e9, 0), 5000);
  const t = await boot(); try { const u = await t.user("legacy"); const a = (t.acc as any).store.byId(u.id); delete a.profile.gems; delete a.profile.inventory; delete a.profile.loadout; assert.equal((await t.call("GET", "/api/store", undefined, u.token)).json.wallet.GEMS, 0);
    await t.acc.recordGame(u.id, { xp: 1000, kills: 2, died: true, tier: 2 }); assert.equal((await t.call("GET", "/api/me", undefined, u.token)).json.account.profile.coins, 30); } finally { t.close(); }
});
test("locked packs: coin pack priced in MopeCoins, gem pack in Gems, every item in the live catalogue, 15% under list", () => {
  const c = loadCatalog(), byId = new Map(c.skins.map(s => [s.id, s]));
  for (const [id, cur, n] of [["locked-pack", "MOPECOINS", 32], ["locked-pack-gems", "GEMS", 3]] as const) {
    const b = c.bundles.find(x => x.id === id)!; assert.ok(b && b.currency === cur && b.items.length === n && b.tag === "LOCKED");
    const list = b.items.reduce((a, i) => a + byId.get(i)!.price, 0); assert.ok(b.items.every(i => byId.get(i)!.currency === cur)); assert.equal(b.price, Math.round(list * 0.85));
  }
});
test("cosmic pack: six community25 space skins in MopeCoins, 15% under list", () => {
  const c = loadCatalog(), b = c.bundles.find(x => x.id === "cosmic-pack")!, byId = new Map(c.skins.map(s => [s.id, s]));
  assert.ok(b && b.tag === "COSMIC" && b.items.length === 6 && b.currency === "MOPECOINS"); assert.equal(b.price, Math.round(b.items.reduce((a, i) => a + byId.get(i)!.price, 0) * 0.85));
});
test("infinite currency: nothing is debited, wallet reports the display value, bad prices still rejected", () => {
  const c = loadCatalog(), shop = new Shop(c, Date.now, true), a = { profile: { coins: 0, gems: 0, inventory: [], loadout: {} } } as any;
  assert.equal(shop.view(a).infinite, true); assert.equal(shop.view(a).wallet.MOPECOINS, 999_999_999);
  const dear = c.skins.find(s => s.price >= 20000)!, gem = c.skins.find(s => s.currency === "GEMS")!;
  shop.purchase(a, dear.id); shop.purchase(a, gem.id); shop.purchase(a, "locked-pack");
  assert.equal(a.profile.coins, 0); assert.equal(a.profile.gems, 0); assert.ok(a.profile.inventory.includes(dear.id) && a.profile.inventory.includes(gem.id));
  assert.equal(new Shop(c).view(a).infinite, false, "off by default in the class; main.ts turns it on from INFINITE_CURRENCY");
});

test("buy all skins: grants every purchasable skin once, pays per currency, atomic, infinite mode never debits", () => {
  const c = loadCatalog(), mk = () => ({ profile: { coins: 0, gems: 0, inventory: [] as string[], loadout: {} } }) as any;
  const total = c.skins.filter(s => s.purchasable).length, poor = new Shop(c), need = poor.allSkinsView(new Set()), coinSum = need.pay.MOPECOINS, gemSum = need.pay.GEMS, a = mk(); assert.equal(need.count, total); a.profile.coins = coinSum; a.profile.gems = gemSum - 1;
  assert.throws(() => poor.purchase(a, "all-skins"), /insufficient_funds/); assert.equal(a.profile.inventory.length, 0, "atomic: nothing granted"); assert.equal(a.profile.coins, coinSum, "nothing debited");
  a.profile.gems = gemSum; const r = poor.purchase(a, "all-skins") as any; assert.equal(r.granted.length, total); assert.deepEqual(r.paidBy, { MOPECOINS: coinSum, GEMS: gemSum }); assert.equal(a.profile.coins, 0); assert.equal(a.profile.gems, 0);
  assert.throws(() => poor.purchase(a, "all-skins"), /already_owned/); assert.equal(poor.view(a).allSkins.count, 0);
  const inf = new Shop(c, Date.now, true), b = mk(); assert.equal((inf.purchase(b, "all-skins") as any).granted.length, total); assert.equal(b.profile.coins, 0);
});

test("admin grant all skins: every catalogue skin (incl. not-for-sale), once, idempotent, auth required", async () => {
  const t = await boot(); try {
    const u = await t.user("granted1"), cat = loadCatalog();
    assert.equal((await t.call("POST", `/admin/accounts/${u.id}/grant`, { itemId: "all-skins" })).status, 401, "admin secret needed");
    const r = await t.call("POST", `/admin/accounts/${u.id}/grant`, { itemId: "all-skins" }, undefined, "adm1n"); assert.equal(r.status, 200); assert.equal(r.json.granted, cat.skins.length);
    const owned = new Set((await t.call("GET", "/api/store", undefined, u.token)).json.owned); for (const sk of cat.skins) assert.ok(owned.has(sk.id), sk.id);
    assert.equal((await t.call("POST", `/admin/accounts/${u.id}/grant`, { itemId: "all-skins" }, undefined, "adm1n")).json.granted, 0, "second call grants nothing");
    assert.equal((await t.call("POST", "/api/store/purchase", { productId: "all-skins" }, u.token)).status, 409, "nothing left to buy");
  } finally { t.close(); }
});
