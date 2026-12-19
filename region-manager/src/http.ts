import http from "node:http"; import { timingSafeEqual } from "node:crypto";
import { Manager } from "./manager.js"; import { ConfigError } from "./config.js";
const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** Admin API (bearer ADMIN_SECRET): GET /instances, POST /instances {region,instance}, POST /instances/:id/{start,stop,restart}, DELETE /instances/:id, POST /regions/:id/rolling-restart */
export function createAdminHttp(m: Manager, adminSecret: string): http.Server {
  return http.createServer(async (req, res) => {
    const send = (s: number, o: unknown) => { res.writeHead(s, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); };
    try {
      const u = new URL(req.url ?? "/", "http://x"), tok = (req.headers.authorization ?? "").replace(/^Bearer /i, "");
      if (req.method === "GET" && u.pathname === "/health") return send(200, { ok: true });
      if (!adminSecret || !tok || !eq(tok, adminSecret)) return send(401, { error: "unauthorized" });
      let body: any = {}; if (req.method === "POST") { let s = ""; for await (const c of req) { s += c; if (s.length > 8192) return send(413, { error: "too_large" }); } if (s) body = JSON.parse(s); }
      const p = u.pathname.split("/").filter(Boolean);
      if (req.method === "GET" && p[0] === "instances" && !p[1]) return send(200, { instances: m.list() });
      if (req.method === "POST" && p[0] === "instances" && !p[1]) { const i = m.add(String(body.region), body.instance); if (body.start) m.start(i.cfg.id); return send(201, { instances: m.list() }); }
      if (req.method === "POST" && p[0] === "instances" && p[2] === "start") { m.start(p[1]); return send(200, { instances: m.list() }); }
      if (req.method === "POST" && p[0] === "instances" && p[2] === "stop") { await m.stop(p[1], { graceful: body.graceful !== false }); return send(200, { instances: m.list() }); }
      if (req.method === "POST" && p[0] === "instances" && p[2] === "restart") { await m.restart(p[1], { graceful: body.graceful !== false }); return send(200, { instances: m.list() }); }
      if (req.method === "DELETE" && p[0] === "instances" && p[1]) { m.remove(p[1]); return send(200, { instances: m.list() }); }
      if (req.method === "POST" && p[0] === "regions" && p[2] === "rolling-restart") { void m.rollingRestart(p[1]).catch(() => {}); return send(202, { started: true }); }
      send(404, { error: "not_found" });
    } catch (e) { if (e instanceof ConfigError) return send(400, { error: e.message }); if (e instanceof SyntaxError) return send(400, { error: "bad_json" }); console.error(e); send(500, { error: "internal" }); }
  });
}
