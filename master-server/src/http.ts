import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Registry, RegistryError, GameServer } from "./registry.js";

export interface MasterOpts { secret: string; adminSecret: string; allowedOrigins: string[]; clientConfig: Record<string, unknown>; }
const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const view = (r: Registry, s: GameServer) => ({ id: s.id, name: s.name, region: s.region, mode: s.mode, host: s.host, ipv4: s.ipv4, port: s.port, wssPort: s.wssPort,
  players: s.players, capacity: s.capacity, status: s.status, joinable: r.joinable(s) });

export function createMasterHttp(reg: Registry, o: MasterOpts): http.Server {
  async function body(req: http.IncomingMessage) {
    let n = 0; const ch: Buffer[] = []; for await (const c of req) { n += c.length; if (n > 8192) throw new RegistryError(413, "too_large"); ch.push(c); }
    if (!ch.length) return {}; try { return JSON.parse(Buffer.concat(ch).toString("utf8")); } catch { throw new RegistryError(400, "bad_json"); }
  }
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const send = (st: number, obj: unknown, type = "application/json") => {
      res.writeHead(st, { "content-type": type, "cache-control": "no-store", ...(origin && (o.allowedOrigins.includes("*") || o.allowedOrigins.includes(origin)) ? { "access-control-allow-origin": origin, vary: "Origin", "access-control-allow-headers": "authorization,content-type" } : {}) });
      res.end(type === "application/json" ? JSON.stringify(obj) : String(obj));
    };
    try {
      if (req.method === "OPTIONS") return send(204, {});
      const u = new URL(req.url ?? "/", "http://x"), key = `${req.method} ${u.pathname}`;
      const bearer = (req.headers.authorization ?? "").replace(/^Bearer /i, "");
      const need = (secret: string) => { if (!secret || !bearer || !eq(bearer, secret)) throw new RegistryError(401, "unauthorized"); };
      reg.sweep();
      if (key === "GET /health") return send(200, { ok: true, servers: reg.servers.size });
      if (key === "GET /servers") return send(200, { total: reg.totalPlayers(), servers: reg.list().map(s => view(reg, s)) });
      if (key === "GET /matchmake") { const s = reg.matchmake(u.searchParams.get("region") ?? undefined, (u.searchParams.get("exclude") ?? "").split(",").filter(Boolean), u.searchParams.get("mode") === "sandbox" ? "sandbox" : "normal"); return s ? send(200, { server: view(reg, s) }) : send(503, { error: "no_server_available" }); }
      if (key === "GET /config.js") {   // the client's MOPE_CONFIG generated from the live registry (server discovery)
        const servers = reg.list().filter(s => s.status !== "offline").map(s => ({ name: s.name, host: s.host, region: s.region }));
        return send(200, `window.MOPE_CONFIG=${JSON.stringify({ ...o.clientConfig, servers })};`, "application/javascript");
      }
      if (key === "POST /register") { need(o.secret); return send(200, { server: view(reg, await reg.register(await body(req))) }); }
      if (key === "POST /heartbeat") { need(o.secret); const b: any = await body(req); return send(200, { server: view(reg, reg.heartbeat(String(b.id), b.players)) }); }
      if (key === "POST /deregister") { need(o.secret); const b: any = await body(req); return send(200, { removed: reg.deregister(String(b.id)) }); }
      if (key === "POST /admin/drain") { need(o.adminSecret); const b: any = await body(req); return send(200, { server: view(reg, reg.setDraining(String(b.id), b.on !== false)) }); }
      throw new RegistryError(404, "not_found");
    } catch (e) {
      if (e instanceof RegistryError) return send(e.status, { error: e.code });
      console.error(e); send(500, { error: "internal" });
    }
  });
}
