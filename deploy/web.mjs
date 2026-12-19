// Static web server for the built client (client/public). Dependency-free.
// Generates /config.js from environment variables so one image serves any deployment (Task 28/29).
import http from "node:http"; import net from "node:net"; import fs from "node:fs"; import path from "node:path";
const root = path.resolve(process.env.WEB_ROOT ?? new URL("../client/public", import.meta.url).pathname), port = Number(process.env.PORT ?? 8080), e = process.env;
const types = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".json": "application/json", ".ico": "image/x-icon", ".woff2": "font/woff2" };
export function buildConfig(env = process.env) {
  const servers = env.GAME_SERVERS ? JSON.parse(env.GAME_SERVERS) : [{ name: "Server 1", host: env.PUBLIC_GAME_HOST ?? "", region: "USA-East" }];
  return { servers, accountUrl: env.PUBLIC_ACCOUNT_URL ?? "", gamePort: Number(env.GAME_PORT ?? 7020), gameWssPort: Number(env.GAME_WSS_PORT ?? 7021),
    masterHost: env.PUBLIC_MASTER_HOST ?? "", masterPort: Number(env.PORT_WS ?? 7500), masterWssPort: Number(env.PORT_WSS ?? 7501) };
}
export function configJs(env = process.env) {
  // empty host / accountUrl = "same host the page was loaded from"
  return `(function(){var c=${JSON.stringify(buildConfig(env))},h=location.hostname||"localhost";
c.servers.forEach(function(s){if(!s.host)s.host=h});if(!c.masterHost)c.masterHost=h;if(c.accountUrl==="same-origin")c.accountUrl=location.origin+"/account";else if(!c.accountUrl)c.accountUrl=location.protocol+"//"+h+":7600";window.MOPE_CONFIG=c})();\n`;
}
export function createWeb(opts = {}) {
  // opts.accountPort: proxy /account/* to that local port; opts.gamePort: tunnel WebSocket upgrades to that local port (single-port deployments, e.g. Sevalla)
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, "http://x"), hdr = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" };
    if (u.pathname === "/healthz") { r.writeHead(200, hdr); return r.end("ok"); }
    if (opts.accountPort && (u.pathname === "/account" || u.pathname.startsWith("/account/"))) {
      const pq = http.request({ host: "127.0.0.1", port: opts.accountPort, method: q.method, path: u.pathname.slice(8) + u.search || "/", headers: { ...q.headers, host: "127.0.0.1" } }, pr => { r.writeHead(pr.statusCode, pr.headers); pr.pipe(r); });
      pq.on("error", () => { if (!r.headersSent) r.writeHead(502); r.end("bad gateway"); }); return q.pipe(pq);
    }
    if (u.pathname === "/config.js") { r.writeHead(200, { ...hdr, "Content-Type": "application/javascript", "Cache-Control": "no-store" }); return r.end(configJs()); }
    let rel; try { rel = decodeURIComponent(u.pathname); } catch { r.writeHead(400); return r.end(); }
    if (rel.includes("\0")) { r.writeHead(400); return r.end(); }
    let p = path.join(root, rel.endsWith("/") ? rel + "index.html" : rel);
    if (!p.startsWith(root + path.sep) && p !== root) { r.writeHead(403); return r.end(); }
    fs.stat(p, (err, st) => {
      if (err || !st.isFile()) { r.writeHead(404, hdr); return r.end("not found"); }
      r.writeHead(200, { ...hdr, "Content-Type": types[path.extname(p)] ?? "application/octet-stream", "Cache-Control": "public, max-age=300" }); fs.createReadStream(p).pipe(r);
    });
  });
  if (opts.gamePort) srv.on("upgrade", (q, sock, head) => {
    const up = net.connect(opts.gamePort, "127.0.0.1", () => { up.write(`${q.method} ${q.url} HTTP/1.1\r\n` + q.rawHeaders.reduce((a, v, i) => a + (i % 2 ? `: ${v}\r\n` : v), "") + "\r\n"); if (head.length) up.write(head); sock.pipe(up); up.pipe(sock); });
    const kill = () => { up.destroy(); sock.destroy(); }; up.on("error", kill); sock.on("error", kill); up.on("close", kill); sock.on("close", kill);
  });
  return srv;
}
if (import.meta.url === `file://${process.argv[1]}`) createWeb().listen(port, e.BIND ?? "0.0.0.0", () => console.log(`web: ${root} on :${port}`));
