import { ShopError } from "./shop.js";
import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Accounts, AccountError } from "./accounts.js";

export interface HttpOpts { internalSecret: string; adminSecret?: string; allowedOrigins: string[]; rateLimit?: { windowMs: number; max: number }; }

export function createHttpServer(acc: Accounts, opts: HttpOpts): http.Server {
  const hits = new Map<string, { n: number; reset: number }>();
  const rl = opts.rateLimit ?? { windowMs: 60_000, max: 60 };
  const limited = (ip: string) => {
    const t = Date.now(); let h = hits.get(ip);
    if (!h || h.reset <= t) { h = { n: 0, reset: t + rl.windowMs }; hits.set(ip, h); }
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
    return ++h.n > rl.max;
  };
  const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

  async function body(req: http.IncomingMessage): Promise<any> {
    let size = 0; const chunks: Buffer[] = [];
    for await (const c of req) { size += c.length; if (size > 16_384) throw new AccountError(413, "too_large"); chunks.push(c); }
    if (!chunks.length) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new AccountError(400, "bad_json"); }
  }

  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const send = (status: number, obj: unknown) => {
      res.writeHead(status, {
        "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff",
        ...(origin && (opts.allowedOrigins.includes("*") || opts.allowedOrigins.includes(origin))
          ? { "access-control-allow-origin": origin, vary: "Origin",
              "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS" } : {}),
      });
      res.end(JSON.stringify(obj));
    };
    try {
      if (req.method === "OPTIONS") return send(204, {});
      const url = new URL(req.url ?? "/", "http://x");
      const route = `${req.method} ${url.pathname}`;
      const ip = req.socket.remoteAddress ?? "?";
      const bearer = (req.headers.authorization ?? "").replace(/^Bearer /i, "") || undefined;

      if (route === "GET /health") return send(200, { ok: true });
      if (route.startsWith("POST /internal/")) {
        if (!opts.internalSecret || !bearer || !eq(bearer, opts.internalSecret)) throw new AccountError(401, "unauthenticated");
        const b = await body(req);
        if (url.pathname === "/internal/verify") { const a = acc.authenticate(b.token); return send(200, { account: { id: a.id, nickname: a.profile.nickname, skin: a.profile.skin, skins: acc.skinMap(a) } }); }
        if (url.pathname === "/internal/record") return send(200, { account: await acc.recordGame(String(b.accountId), b) });
        throw new AccountError(404, "not_found");
      }
      if (url.pathname.startsWith("/admin/")) {
        if (!opts.adminSecret || !bearer || !eq(bearer, opts.adminSecret)) throw new AccountError(401, "unauthenticated");
        const p = url.pathname.split("/").filter(Boolean), b = req.method === "POST" ? await body(req) : {};
        if (route === "GET /admin/stats") return send(200, acc.stats());
        if (route === "GET /admin/accounts") return send(200, acc.adminList(url.searchParams.get("q") ?? "", Math.max(0, Number(url.searchParams.get("offset")) || 0), Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50))));
        if (p[1] === "accounts" && p[2]) {
          if (req.method === "GET" && !p[3]) return send(200, acc.adminGet(p[2]));
          if (req.method === "POST" && p[3] === "ban") return send(200, await acc.adminBan(p[2], b.reason));
          if (req.method === "POST" && p[3] === "unban") return send(200, await acc.adminUnban(p[2]));
          if (req.method === "POST" && p[3] === "revoke-sessions") return send(200, await acc.adminRevokeSessions(p[2]));
          if (req.method === "POST" && p[3] === "wallet") return send(200, await acc.adminSetWallet(p[2], b.currency, b.amount));
          if (req.method === "POST" && p[3] === "grant") return send(200, await acc.adminGrantItem(p[2], b.itemId));
          if (req.method === "POST" && p[3] === "coins") return send(200, await acc.adminSetCoins(p[2], b.coins));
          if (req.method === "DELETE" && !p[3]) return send(200, await acc.adminDelete(p[2]));
        }
        throw new AccountError(404, "not_found");
      }
      if (limited(ip)) throw new AccountError(429, "rate_limited");
      if (route === "POST /api/register") { const b = await body(req); return send(201, { account: await acc.register(b.username, b.password) }); }
      if (route === "POST /api/login") { const b = await body(req); const r = await acc.login(b.username, b.password); return send(200, r); }
      if (route === "POST /api/logout") { await acc.logout(bearer); return send(200, { ok: true }); }
      if (route === "GET /api/me") { const a = acc.authenticate(bearer); return send(200, { account: { id: a.id, username: a.username, createdAt: a.createdAt, profile: a.profile } }); }
      if (route === "PATCH /api/profile") { const a = acc.authenticate(bearer); return send(200, { account: await acc.updateProfile(a, await body(req)) }); }
      if (route === "POST /api/password") { const a = acc.authenticate(bearer); const b = await body(req); await acc.changePassword(a, b.oldPassword, b.newPassword); return send(200, { ok: true }); }
      if (route === "DELETE /api/account") { const a = acc.authenticate(bearer); const b = await body(req); await acc.deleteAccount(a, b.password); return send(200, { ok: true }); }
      if (route === "GET /api/store") return send(200, acc.shopView(acc.authenticate(bearer)));
      if (route === "POST /api/store/purchase") { const a = acc.authenticate(bearer); return send(200, await acc.shopPurchase(a, (await body(req)).productId)); }
      if (route === "POST /api/store/packs/purchase") { const a = acc.authenticate(bearer); return send(200, acc.shopPack(a, (await body(req)).sku)); }
      if (route === "POST /api/loadout/equip") { const a = acc.authenticate(bearer); return send(200, await acc.shopEquip(a, (await body(req)).itemId)); }
      if (route === "POST /api/loadout/unequip") { const a = acc.authenticate(bearer); return send(200, await acc.shopUnequip(a, (await body(req)).animal)); }
      if (route === "GET /api/leaderboard") return send(200, { top: acc.leaderboard(10) });
      throw new AccountError(404, "not_found");
    } catch (e) {
      if (e instanceof AccountError || e instanceof ShopError) return send(e.status, { error: e.code, message: e.message });
      console.error(e);
      send(500, { error: "internal" });
    }
  });
}
