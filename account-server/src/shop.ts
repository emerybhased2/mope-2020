// Shop economy: skins, bundles ("deals"), daily shelf, wallets (MOPECOINS + GEMS), inventory, loadout.
// Catalogue = the LIVE mope.io (2026) store, snapshotted in shared/data/store.json (see docs/TASK-STORE.md).
// RECONSTRUCTED: the economy rules here (server-side validation, daily rotation, earn rate) are ours; no real payments exist.
import fs from "node:fs";
import { Account } from "./store.js";

export type Currency = "MOPECOINS" | "GEMS";
export interface Skin { id: string; animal: string; animal2020: string | null; rarity: string; price: number; currency: Currency; salePrice: number | null; purchasable: boolean }
export interface Bundle { id: string; price: number; currency: Currency; tag: string | null; items: string[] }
export interface Pack { sku: string; currency: Currency; amount: number; priceUsdCents: number; bonusPercent: number; tag: string | null; image: boolean }
export interface Catalog { currencies: Record<string, { name: string; icon: string }>; skins: Skin[]; bundles: Bundle[]; dailyPool: string[]; dailyCount: number; packs: Pack[] }

export class ShopError extends Error { constructor(public status: number, public code: string) { super(code); } }

export function loadCatalog(file = new URL("../../../shared/data/store.json", import.meta.url)): Catalog { return JSON.parse(fs.readFileSync(file, "utf8")); }

/** Gems/coins earned per finished life. RECONSTRUCTED (delta #38): the 2020 earn rule is unknown. */
export const earnCoins = (xp: number, kills: number) => Math.min(5000, Math.floor(xp / 50) + kills * 5);

export const emptyEconomy = (a: Account) => { const p = a.profile as any; p.gems ??= 0; p.inventory ??= []; p.loadout ??= {}; return p; };

/** what the wallet reports when infinite (large enough that no price disables a buy button; clients render it as ∞ via `view.infinite`) */
/** pseudo product id for the buy-everything option */
export const ALL_SKINS = "all-skins";
export const INF_DISPLAY = 999_999_999;
export class Shop {
  private byId = new Map<string, Skin>(); private bundles = new Map<string, Bundle>(); private packs = new Map<string, Pack>();
  /** `infinite`: every account has unlimited MopeCoins and Gems (nothing is ever debited; wallets display as ∞). Set by main.ts from INFINITE_CURRENCY (default on). */
  constructor(public cat: Catalog, private now: () => number = Date.now, public infinite = false) {
    for (const s of cat.skins) this.byId.set(s.id, s); for (const b of cat.bundles) this.bundles.set(b.id, b); for (const p of cat.packs) this.packs.set(p.sku, p);
  }
  price(s: Skin) { return s.salePrice ?? s.price; }
  /** Daily shelf: deterministic per UTC day (same for everybody), `dailyCount` purchasable skins. RECONSTRUCTED rotation. */
  daily(day = Math.floor(this.now() / 86400_000)): string[] {
    const ids = this.cat.skins.filter(s => s.purchasable).map(s => s.id), out: string[] = []; let x = (day * 2654435761) >>> 0 || 1;
    while (out.length < Math.min(this.cat.dailyCount, ids.length)) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; const id = ids[x % ids.length]; if (!out.includes(id)) out.push(id); }
    return out;
  }
  nextDailyAt() { return (Math.floor(this.now() / 86400_000) + 1) * 86400_000; }
  bundleView(b: Bundle, owned: Set<string>) {
    const list = b.items.reduce((n, id) => n + this.price(this.byId.get(id)!), 0), pay = b.items.filter(id => !owned.has(id)).reduce((n, id) => n + this.price(this.byId.get(id)!), 0);
    // live behaviour (observed in /store `ownership.pricing`): you pay the bundle price scaled to what you do not own yet
    const youPay = b.items.every(id => owned.has(id)) ? 0 : Math.min(b.price, Math.ceil(b.price * pay / Math.max(1, list)));
    return { ...b, listTotal: list, youPay, savings: Math.max(0, list - b.price), owned: youPay === 0 };
  }
  view(a: Account) {
    const p = emptyEconomy(a), owned = new Set<string>(p.inventory);
    return { currencies: this.cat.currencies, wallet: this.infinite ? { MOPECOINS: INF_DISPLAY, GEMS: INF_DISPLAY } : { MOPECOINS: p.coins, GEMS: p.gems }, infinite: this.infinite, allSkins: this.allSkinsView(owned), nextDailyAt: this.nextDailyAt(),
      daily: this.daily(), bundles: this.cat.bundles.map(b => this.bundleView(b, owned)), packs: this.cat.packs, owned: [...owned], loadout: p.loadout };
  }
  private debit(a: Account, cur: Currency, amount: number) {
    const p = emptyEconomy(a), key = cur === "GEMS" ? "gems" : "coins";
    if (this.infinite) { if (!Number.isSafeInteger(amount) || amount < 0) throw new ShopError(400, "bad_price"); return; }
    if (!Number.isSafeInteger(amount) || amount < 0) throw new ShopError(400, "bad_price"); if (p[key] < amount) throw new ShopError(402, "insufficient_funds"); p[key] -= amount;
  }
  /** Buy a skin or a bundle. Caller persists the account afterwards. Atomic: validates first, mutates last. */
  purchase(a: Account, productId: unknown) {
    const p = emptyEconomy(a), owned = new Set<string>(p.inventory); if (typeof productId !== "string") throw new ShopError(400, "bad_product");
    if (productId === ALL_SKINS) return this.buyAll(a);
    const b = this.bundles.get(productId);
    if (b) { const v = this.bundleView(b, owned); if (v.owned) throw new ShopError(409, "already_owned"); this.debit(a, b.currency, v.youPay); for (const id of b.items) owned.add(id); p.inventory = [...owned]; return { granted: b.items.filter(i => true), paid: v.youPay, currency: b.currency }; }
    const s = this.byId.get(productId); if (!s) throw new ShopError(404, "unknown_product"); if (!s.purchasable) throw new ShopError(403, "not_for_sale"); if (owned.has(s.id)) throw new ShopError(409, "already_owned");
    this.debit(a, s.currency, this.price(s)); p.inventory = [...owned, s.id]; return { granted: [s.id], paid: this.price(s), currency: s.currency };
  }
  /** What "buy all skins" would cost right now: every purchasable skin you do not own, paid per currency (coins skins in coins, gems skins in gems). */
  allSkinsView(owned: Set<string>) {
    const need = this.cat.skins.filter(x => x.purchasable && !owned.has(x.id)), pay = { MOPECOINS: 0, GEMS: 0 };
    for (const x of need) pay[x.currency] += this.price(x); return { count: need.length, pay, total: this.cat.skins.filter(x => x.purchasable).length };
  }
  /** Buy every purchasable skin not yet owned. Atomic: both wallets are checked before anything is taken. */
  private buyAll(a: Account) {
    const p = emptyEconomy(a), owned = new Set<string>(p.inventory), v = this.allSkinsView(owned);
    if (v.count === 0) throw new ShopError(409, "already_owned");
    if (!this.infinite && (p.coins < v.pay.MOPECOINS || p.gems < v.pay.GEMS)) throw new ShopError(402, "insufficient_funds");
    const granted = this.cat.skins.filter(x => x.purchasable && !owned.has(x.id)).map(x => x.id);
    this.debit(a, "MOPECOINS", v.pay.MOPECOINS); this.debit(a, "GEMS", v.pay.GEMS); for (const id of granted) owned.add(id); p.inventory = [...owned];
    return { granted, paid: v.pay.MOPECOINS + v.pay.GEMS, currency: "MIXED", paidBy: v.pay };
  }
  equip(a: Account, itemId: unknown) {
    const p = emptyEconomy(a), s = typeof itemId === "string" ? this.byId.get(itemId) : undefined; if (!s) throw new ShopError(404, "unknown_item"); if (!p.inventory.includes(s.id)) throw new ShopError(403, "not_owned"); p.loadout[s.animal] = s.id;
  }
  unequip(a: Account, animal: unknown) { const p = emptyEconomy(a); if (typeof animal !== "string") throw new ShopError(400, "bad_animal"); delete p.loadout[animal]; }
  /** Real-money packs cannot be bought here: there is no payment processor in this archive. */
  buyPack(_a: Account, sku: unknown) { if (typeof sku !== "string" || !this.packs.has(sku)) throw new ShopError(404, "unknown_pack"); throw new ShopError(501, "payments_unavailable"); }
  /** Skin to render for a player: loadout entry for their current animal (names as in the 2020 roster), else null. */
  skinFor(loadout: Record<string, string>, animal2020: string): string | null {
    for (const [animal, id] of Object.entries(loadout ?? {})) if (this.byId.get(id)?.animal2020 === animal2020) return id; return null;
  }
}
