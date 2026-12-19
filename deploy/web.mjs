// Static web server for the built client (client/public). Dependency-free.
// Generates /config.js from environment variables so one image serves any deployment (Task 28/29).
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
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
c.servers.forEach(function(s){if(!s.host)s.host=h});if(!c.masterHost)c.masterHost=h;if(!c.accountUrl)c.accountUrl=location.protocol+"//"+h+":7600";window.MOPE_CONFIG=c})();\n`;
}
export function createWeb() {
  return http.createServer((q, r) => {
    const u = new URL(q.url, "http://x"), hdr = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" };
    if (u.pathname === "/healthz") { r.writeHead(200, hdr); return r.end("ok"); }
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
}
if (import.meta.url === `file://${process.argv[1]}`) createWeb().listen(port, e.BIND ?? "0.0.0.0", () => console.log(`web: ${root} on :${port}`));
