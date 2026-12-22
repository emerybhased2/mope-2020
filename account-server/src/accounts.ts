import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { Store, Account, Profile } from "./store.js";
import { Shop, ShopError, earnCoins, emptyEconomy } from "./shop.js";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const N = 16384;

export class AccountError extends Error {
  constructor(public status: number, public code: string, msg?: string) { super(msg ?? code); }
}

export const LIMITS = {
  usernameMin: 3, usernameMax: 16, passwordMin: 8, passwordMax: 128,
  nickMax: 15, // the 2020 page's #nickInput maxlength
  sessionTtlMs: 30 * 24 * 3600 * 1000,
  maxFailed: 5, lockMs: 15 * 60 * 1000,
};

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 32, { N });
  return `scrypt$${N}$${salt.toString("base64")}$${h.toString("base64")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, s, h] = stored.split("$");
  if (alg !== "scrypt") return false;
  const want = Buffer.from(h, "base64");
  const got = await scrypt(pw, Buffer.from(s, "base64"), want.length, { N: Number(n) });
  return timingSafeEqual(got, want);
}
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const DUMMY = hashPassword("dummy-password-for-timing");

export function cleanNickname(s: unknown): string {
  // strip control chars and angle brackets (nicknames are rendered into DOM/canvas)
  return String(s ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, LIMITS.nickMax);
}

export interface PublicAccount { id: string; username: string; createdAt: number; profile: Profile; }
export const pub = (a: Account): PublicAccount => ({ id: a.id, username: a.username, createdAt: a.createdAt, profile: emptyEconomy(a) });

/** Says which part of the username was rejected (the dialog shows this text), e.g. "Username: 3-16 letters, digits or underscore - not allowed: - @ space". */
function usernameHint(u: unknown): string {
  const base = `Username must be ${LIMITS.usernameMin}-${LIMITS.usernameMax} letters, digits or underscore`;
  if (typeof u !== "string") return base;
  const bad = [...new Set([...u].filter(c => !/[A-Za-z0-9_]/.test(c)))].slice(0, 5).map(c => c === " " ? "space" : c);
  if (bad.length) return `${base} (not allowed: ${bad.join(" ")})`;
  return `${base} (you typed ${u.length})`;
}

export class Accounts {
  constructor(private store: Store, private now: () => number = Date.now, public shop: Shop | null = null) {}

  async register(username: unknown, password: unknown): Promise<PublicAccount> {
    if (typeof username !== "string" || !/^[A-Za-z0-9_]+$/.test(username) ||
        username.length < LIMITS.usernameMin || username.length > LIMITS.usernameMax)
      throw new AccountError(400, "bad_username", usernameHint(username));
    if (typeof password !== "string" || password.length < LIMITS.passwordMin || password.length > LIMITS.passwordMax)
      throw new AccountError(400, "bad_password", typeof password === "string" ? `Password must be ${LIMITS.passwordMin}-${LIMITS.passwordMax} characters (you typed ${password.length})` : "Password must be 8-128 characters");
    const key = username.toLowerCase();
    if (this.store.byKey(key)) throw new AccountError(409, "username_taken");
    const a: Account = {
      id: randomUUID(), username, usernameKey: key, passwordHash: await hashPassword(password),
      createdAt: this.now(), lastLoginAt: null, failedLogins: 0, lockedUntil: 0,
      profile: { nickname: username.slice(0, LIMITS.nickMax), coins: 0, bestXp: 0, totalXp: 0, kills: 0, deaths: 0,
        gamesPlayed: 0, highestTier: 1, skin: "default", unlockedSkins: ["default"], gems: 0, inventory: [], loadout: {} },
    };
    if (this.store.byKey(key)) throw new AccountError(409, "username_taken"); // re-check after await
    await this.store.putAccount(a);
    return pub(a);
  }

  async login(username: unknown, password: unknown): Promise<{ token: string; account: PublicAccount; expiresAt: number }> {
    if (typeof username !== "string" || typeof password !== "string") throw new AccountError(400, "bad_request");
    const a = this.store.byKey(username.toLowerCase());
    const t = this.now();
    if (!a) { await verifyPassword(password, await DUMMY); throw new AccountError(401, "invalid_credentials"); }
    if (a.banned) { await verifyPassword(password, a.passwordHash); throw new AccountError(403, "banned", a.banned.reason); }
    if (a.lockedUntil > t) throw new AccountError(429, "locked", "too many failed attempts");
    if (!(await verifyPassword(password, a.passwordHash))) {
      a.failedLogins++;
      if (a.failedLogins >= LIMITS.maxFailed) { a.lockedUntil = t + LIMITS.lockMs; a.failedLogins = 0; }
      await this.store.putAccount(a);
      throw new AccountError(401, "invalid_credentials");
    }
    a.failedLogins = 0; a.lastLoginAt = t;
    await this.store.putAccount(a);
    const token = randomBytes(32).toString("base64url");
    const expiresAt = t + LIMITS.sessionTtlMs;
    await this.store.putSession({ tokenHash: sha(token), accountId: a.id, createdAt: t, expiresAt });
    return { token, account: pub(a), expiresAt };
  }

  authenticate(token: string | undefined): Account {
    if (!token) throw new AccountError(401, "unauthenticated");
    const s = this.store.session(sha(token));
    if (!s || s.expiresAt <= this.now()) throw new AccountError(401, "unauthenticated");
    const a = this.store.byId(s.accountId);
    if (!a || a.banned) throw new AccountError(401, "unauthenticated");
    return a;
  }
  // ---- administration (dashboard, Task 24) ----
  private adminView(a: Account) { return { id: a.id, username: a.username, createdAt: a.createdAt, lastLoginAt: a.lastLoginAt, locked: a.lockedUntil > this.now(), banned: a.banned ?? null, profile: a.profile }; }
  adminList(q: string, offset: number, limit: number) {
    const k = q.toLowerCase(), all = this.store.all().filter(a => !k || a.usernameKey.includes(k) || a.profile.nickname.toLowerCase().includes(k)).sort((a, b) => b.createdAt - a.createdAt);
    return { total: all.length, accounts: all.slice(offset, offset + limit).map(a => this.adminView(a)) };
  }
  private target(id: string) { const a = this.store.byId(id); if (!a) throw new AccountError(404, "unknown_account"); return a; }
  adminGet(id: string) { return this.adminView(this.target(id)); }
  async adminBan(id: string, reason: unknown) { const a = this.target(id); a.banned = { reason: String(reason ?? "banned").replace(/[\u0000-\u001f<>]/g, "").slice(0, 100) || "banned", at: this.now() }; await this.store.putAccount(a); await this.store.delSessionsFor(a.id); return this.adminView(a); }
  async adminUnban(id: string) { const a = this.target(id); delete a.banned; a.lockedUntil = 0; a.failedLogins = 0; await this.store.putAccount(a); return this.adminView(a); }
  async adminRevokeSessions(id: string) { const a = this.target(id); await this.store.delSessionsFor(a.id); return { ok: true }; }
  async adminDelete(id: string) { const a = this.target(id); await this.store.delSessionsFor(a.id); await this.store.deleteAccount(a.id); return { ok: true }; }
  async adminSetCoins(id: string, coins: unknown) { const a = this.target(id); if (!Number.isInteger(coins) || (coins as number) < 0 || (coins as number) > 1e9) throw new AccountError(400, "bad_coins"); a.profile.coins = coins as number; await this.store.putAccount(a); return this.adminView(a); }
  stats() { const all = this.store.all(); return { accounts: all.length, banned: all.filter(a => a.banned).length, activeLastDay: all.filter(a => a.lastLoginAt && a.lastLoginAt > this.now() - 86400_000).length }; }
  async logout(token: string | undefined) { if (token) await this.store.delSession(sha(token)); }

  async updateProfile(a: Account, patch: { nickname?: unknown; skin?: unknown }): Promise<PublicAccount> {
    if (patch.nickname !== undefined) a.profile.nickname = cleanNickname(patch.nickname);
    if (patch.skin !== undefined) {
      if (typeof patch.skin !== "string" || !a.profile.unlockedSkins.includes(patch.skin))
        throw new AccountError(403, "skin_locked");
      a.profile.skin = patch.skin;
    }
    await this.store.putAccount(a);
    return pub(a);
  }

  async changePassword(a: Account, oldPw: unknown, newPw: unknown) {
    if (typeof oldPw !== "string" || !(await verifyPassword(oldPw, a.passwordHash))) throw new AccountError(401, "invalid_credentials");
    if (typeof newPw !== "string" || newPw.length < LIMITS.passwordMin || newPw.length > LIMITS.passwordMax) throw new AccountError(400, "bad_password");
    a.passwordHash = await hashPassword(newPw);
    await this.store.putAccount(a);
    await this.store.delSessionsFor(a.id);
  }

  async deleteAccount(a: Account, password: unknown) {
    if (typeof password !== "string" || !(await verifyPassword(password, a.passwordHash))) throw new AccountError(401, "invalid_credentials");
    await this.store.delSessionsFor(a.id);
    await this.store.deleteAccount(a.id);
  }

  /** Called by game servers (trusted, shared-secret) when a life ends. */
  async recordGame(accountId: string, r: { xp: number; kills: number; died: boolean; tier: number; coins?: number; bonusCoins?: number }): Promise<PublicAccount> {
    const a = this.store.byId(accountId);
    if (!a) throw new AccountError(404, "no_such_account");
    const clamp = (n: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(n) || 0)));
    const xp = clamp(r.xp, 1e8), kills = clamp(r.kills, 1e5), tier = clamp(r.tier, 17), coins = (r.coins !== undefined ? clamp(r.coins, 1e5) : earnCoins(xp, kills)) + clamp(r.bonusCoins, 5e4);
    const p = a.profile;
    p.gamesPlayed++; p.totalXp += xp; p.kills += kills; if (r.died) p.deaths++;
    p.bestXp = Math.max(p.bestXp, xp); p.highestTier = Math.max(p.highestTier, tier); p.coins += coins;
    await this.store.putAccount(a);
    return pub(a);
  }

  // ---- shop (Task: live skins / deals / currencies) ----
  private needShop() { if (!this.shop) throw new ShopError(503, "shop_unavailable"); return this.shop; }
  shopView(a: Account) { return this.needShop().view(a); }
  async shopPurchase(a: Account, productId: unknown) { const r = this.needShop().purchase(a, productId); await this.store.putAccount(a); return { ...r, ...this.shop!.view(a) }; }
  async shopEquip(a: Account, itemId: unknown) { this.needShop().equip(a, itemId); await this.store.putAccount(a); return this.shop!.view(a); }
  async shopUnequip(a: Account, animal: unknown) { this.needShop().unequip(a, animal); await this.store.putAccount(a); return this.shop!.view(a); }
  shopPack(a: Account, sku: unknown) { return this.needShop().buyPack(a, sku); }
  async adminSetWallet(id: string, currency: unknown, amount: unknown) {
    const a = this.target(id), p = emptyEconomy(a); if (currency !== "MOPECOINS" && currency !== "GEMS") throw new AccountError(400, "bad_currency");
    if (!Number.isInteger(amount) || (amount as number) < 0 || (amount as number) > 1e9) throw new AccountError(400, "bad_amount");
    if (currency === "GEMS") p.gems = amount; else p.coins = amount; await this.store.putAccount(a); return this.adminView(a);
  }
  /** Grant one skin by id, or every skin in the catalogue (free, incl. ones not for sale) with itemId "all-skins". */
  async adminGrantItem(id: string, itemId: unknown) {
    if (itemId === "all-skins") {
      const a = this.target(id), p = emptyEconomy(a); if (!this.shop) throw new AccountError(404, "unknown_item");
      const have = new Set<string>(p.inventory), add = this.shop.cat.skins.map(s => s.id).filter(s => !have.has(s)); p.inventory.push(...add);
      await this.store.putAccount(a); return { ...this.adminView(a), granted: add.length };
    }
    const a = this.target(id), p = emptyEconomy(a); if (!this.shop || typeof itemId !== "string" || !this.shop.cat.skins.some(s => s.id === itemId)) throw new AccountError(404, "unknown_item");
    if (!p.inventory.includes(itemId)) p.inventory.push(itemId); await this.store.putAccount(a); return this.adminView(a);
  }
  /** animal (2020 roster name) -> item id for every equipped skin; the game server picks the entry for the current animal. */
  skinMap(a: Account): Record<string, string> { const out: Record<string, string> = {}; if (!this.shop) return out; for (const id of Object.values(emptyEconomy(a).loadout) as string[]) { const s = this.shop.cat.skins.find(x => x.id === id); if (s?.animal2020) out[s.animal2020] = id; } return out; }
  /** Skin a game server should render for this account's current animal (or null). */
  skinFor(a: Account, animal2020: string) { return this.shop ? this.shop.skinFor(emptyEconomy(a).loadout, animal2020) : null; }

  leaderboard(n = 10) {
    return this.store.all().sort((x, y) => y.profile.bestXp - x.profile.bestXp).slice(0, n)
      .map((a) => ({ username: a.username, bestXp: a.profile.bestXp, highestTier: a.profile.highestTier }));
  }
}
