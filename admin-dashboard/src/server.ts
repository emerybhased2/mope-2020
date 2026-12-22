// Central admin dashboard (Task 24): one authenticated web UI + API in front of the master server, the region manager,
// the account server and every sandbox control API. The browser never sees any backend secret.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { randomBytes, timingSafeEqual } from "node:crypto";

export interface Backend { url: string; secret: string }
export interface DashboardOpts {
  user: string; password: string; master?: Backend; region?: Backend; accounts?: Backend; sandboxHost: string; sandboxSecret: string;
  publicDir: string; secureCookie?: boolean; sessionMs?: number; fetch?: typeof fetch; now?: () => number;
}
const eq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const ID = /^[\w.-]{1,64}$/;
const STATIC: Record<string, [string, string]> = { "/": ["index.html", "text/html; charset=utf-8"], "/app.js": ["app.js", "text/javascript; charset=utf-8"], "/style.css": ["style.css", "text/css; charset=utf-8"] };
// sandbox control routes the dashboard may forward (everything else is 404, so a new backend route is never exposed by accident)
const SANDBOX_ALLOW: [string, RegExp][] = [
  ["GET", /^\/(status|animals|world|audit|settings|settings\/presets|player|player\/choices|ai\/types)$/],
  ["POST", /^\/(rules|rules\/reset|pause|resume|reset|spawn|despawn|animal\/(select|evolve|devolve)|animal-config|animal-config\/reset|world\/generate|environment|environment\/reset|biome\/food|food\/(spawn|clear|rescatter)|ai\/population|command|player\/(xp|health|heal|kill|revive|god|freeze|teleport|kick|upgrade|apex|choose)|ai\/spawn|settings|settings\/reset|settings\/presets\/(save|load|delete))$/],
];
const REGION_ALLOW: [string, RegExp][] = [["GET", /^\/instances$/], ["POST", /^\/instances$/], ["POST", /^\/instances\/[\w.-]+\/(start|stop|restart)$/], ["DELETE", /^\/instances\/[\w.-]+$/], ["POST", /^\/regions\/[\w .-]+\/rolling-restart$/]];
const ACCOUNT_ALLOW: [string, RegExp][] = [["GET", /^\/admin\/(stats|accounts)$/], ["GET", /^\/admin\/accounts\/[\w-]+$/], ["POST", /^\/admin\/accounts\/[\w-]+\/(ban|unban|revoke-sessions|coins|wallet|grant)$/], ["DELETE", /^\/admin\/accounts\/[\w-]+$/]];
const allowed = (rules: [string, RegExp][], m: string, p: string) => rules.some(([mm, re]) => mm === m && re.test(p));

export function createDashboard(o: DashboardOpts): http.Server {
  const f = o.fetch ?? fetch, now = o.now ?? Date.now, sessions = new Map<string, { csrf: string; expires: number }>(), fails = new Map<string, number[]>();
  const audit: { at: number; ip: string; method: string; path: string; status: number }[] = [];
  const page = (file: string) => fs.readFileSync(path.join(o.publicDir, file));
  let instCache: { at: number; list: any[] } | null = null;

  async function call(b: Backend | undefined, method: string, p: string, body?: unknown, timeout = 5000): Promise<{ status: number; json: any }> {
    if (!b) return { status: 503, json: { error: "backend_not_configured" } };
    try {
      const r = await f(b.url.replace(/\/$/, "") + p, { method, headers: { authorization: `Bearer ${b.secret}`, "content-type": "application/json" }, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    } catch (e) { return { status: 502, json: { error: "backend_unreachable", message: (e as Error).message } }; }
  }
  async function instances() {
    if (instCache && now() - instCache.at < 3000) return instCache.list;
    const r = await call(o.region, "GET", "/instances"); const list = r.status === 200 ? r.json.instances : []; instCache = { at: now(), list }; return list;
  }
  async function sandbox(id: string, method: string, p: string, body?: unknown) {
    const inst = (await instances()).find((i: any) => i.id === id && i.mode === "sandbox" && i.controlPort);
    if (!inst) return { status: 404, json: { error: "unknown_sandbox" } };
    return call({ url: `http://${o.sandboxHost}:${inst.controlPort}`, secret: o.sandboxSecret }, method, p, body, 15000);
  }

  return http.createServer(async (req, res) => {
    const ip = req.socket.remoteAddress ?? "?";
    const send = (status: number, obj: unknown, extra: Record<string, string> = {}) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...sec, ...extra }); res.end(JSON.stringify(obj)); };
    const sec = { "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "content-security-policy": "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
    try {
      const u = new URL(req.url ?? "/", "http://x"), method = req.method ?? "GET";
      if (method === "GET" && STATIC[u.pathname]) { const [file, type] = STATIC[u.pathname]; res.writeHead(200, { "content-type": type, "cache-control": "no-cache", ...sec }); return res.end(page(file)); }
      if (!u.pathname.startsWith("/api/")) return send(404, { error: "not_found" });
      let body: any = {}; if (method === "POST" || method === "DELETE") { let s = ""; for await (const c of req) { s += c; if (s.length > 262144) return send(413, { error: "too_large" }); } if (s) { try { body = JSON.parse(s); } catch { return send(400, { error: "bad_json" }); } } }

      if (method === "POST" && u.pathname === "/api/login") {
        const t = now(), recent = (fails.get(ip) ?? []).filter(x => t - x < 60000); if (recent.length >= 5) return send(429, { error: "rate_limited" });
        const ok = typeof body.user === "string" && typeof body.password === "string" && !!o.password && eq(body.user, o.user) && eq(body.password, o.password);
        if (!ok) { recent.push(t); fails.set(ip, recent); return send(401, { error: "invalid_credentials" }); }
        fails.delete(ip); const sid = randomBytes(32).toString("base64url"), csrf = randomBytes(16).toString("base64url"); sessions.set(sid, { csrf, expires: t + (o.sessionMs ?? 8 * 3600_000) });
        return send(200, { csrf }, { "set-cookie": `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor((o.sessionMs ?? 8 * 3600_000) / 1000)}${o.secureCookie ? "; Secure" : ""}` });
      }
      const sid = /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1], ses = sid ? sessions.get(sid) : undefined;
      if (!ses || ses.expires <= now()) { if (sid) sessions.delete(sid); return send(401, { error: "unauthenticated" }); }
      if (method !== "GET" && !eq(String(req.headers["x-csrf-token"] ?? ""), ses.csrf)) return send(403, { error: "bad_csrf" });
      const done = (r: { status: number; json: unknown }) => { if (method !== "GET") { audit.push({ at: now(), ip, method, path: u.pathname, status: r.status }); if (audit.length > 200) audit.shift(); console.log(JSON.stringify({ dashboard: "action", ip, method, path: u.pathname, status: r.status })); } return send(r.status, r.json); };
      const rest = u.pathname.slice(5), seg = rest.split("/");

      if (method === "POST" && rest === "logout") { sessions.delete(sid!); return send(200, { ok: true }, { "set-cookie": "sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" }); }
      if (method === "GET" && rest === "session") return send(200, { ok: true, csrf: ses.csrf, backends: { master: !!o.master, region: !!o.region, accounts: !!o.accounts } });
      if (method === "GET" && rest === "audit") return send(200, { audit });
      if (method === "GET" && rest === "overview") {
        const [master, region, accounts] = await Promise.all([call(o.master, "GET", "/servers"), call(o.region, "GET", "/instances"), call(o.accounts, "GET", "/admin/stats")]);
        instCache = { at: now(), list: region.status === 200 ? region.json.instances : [] };
        const sbs = await Promise.all(instCache.list.filter((i: any) => i.mode === "sandbox" && i.state === "running").map(async (i: any) => { const r = await sandbox(i.id, "GET", "/status"); return { id: i.id, ok: r.status === 200, error: r.status === 200 ? undefined : r.json.error, status: r.status === 200 ? { tick: r.json.tick, seed: r.json.seed, rules: r.json.rules, players: r.json.players.length, food: r.json.food, ai: r.json.ai, connections: r.json.connections } : undefined }; }));
        const part = (r: { status: number; json: any }, k: string) => (r.status === 200 ? { ok: true, data: k ? r.json[k] ?? r.json : r.json } : { ok: false, error: r.json.error ?? `http_${r.status}` });
        return send(200, { master: part(master, "servers"), instances: part(region, "instances"), accounts: part(accounts, ""), sandboxes: sbs });
      }
      if (method === "POST" && rest === "master/drain") { if (typeof body.id !== "string" || !ID.test(body.id) || typeof body.on !== "boolean") return send(400, { error: "bad_request" }); return done(await call(o.master, "POST", "/admin/drain", { id: body.id, on: body.on })); }
      if (seg[0] === "region") { const p = "/" + seg.slice(1).map(decodeURIComponent).join("/"); if (!allowed(REGION_ALLOW, method, p)) return send(404, { error: "not_found" }); instCache = null; return done(await call(o.region, method, p, method === "GET" ? undefined : body, 60000)); }
      if (seg[0] === "accounts") { const p = "/admin/" + seg.slice(1).join("/"); if (!allowed(ACCOUNT_ALLOW, method, p)) return send(404, { error: "not_found" }); return done(await call(o.accounts, method, p + u.search.replace(/[^\w?=&%.-]/g, ""), method === "GET" ? undefined : body)); }
      if (seg[0] === "sandbox" && seg[1] && ID.test(seg[1])) {
        const p = "/" + seg.slice(2).join("/"); if (!allowed(SANDBOX_ALLOW, method, p)) return send(404, { error: "not_found" });
        return done(await sandbox(seg[1], method, p + (method === "GET" ? u.search.replace(/[^\w?=&%.-]/g, "") : ""), method === "GET" ? undefined : body));
      }
      send(404, { error: "not_found" });
    } catch (e) { console.error(e); send(500, { error: "internal" }); }
  });
}
