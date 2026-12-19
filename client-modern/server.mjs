// Serves client-modern/public and a MOCK of the modern Flux directory (/directory/*) on one port, plus a
// WebSocket endpoint that currently only records what the modern client sends (no modern game protocol yet).
// usage: node client-modern/server.mjs [port]   -> http://localhost:7650/
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module";
const require = createRequire(new URL("../server/package.json", import.meta.url)); const { WebSocketServer } = require("ws");
const root = path.resolve(new URL(process.env.SITE ?? "./public", import.meta.url).pathname), port = Number(process.argv[2] ?? 7650);
const T = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon" };
export const frames = [];                              // captured client->server frames (for tests/docs)
const MODE = process.env.MODE ?? "ffa";
const json = (r, o, s = 200) => { r.writeHead(s, { "content-type": "application/json", "access-control-allow-origin": "*" }); r.end(JSON.stringify(o)); };
export const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  if (u.pathname === "/directory/lobbies") return json(r, { maintenance: false, regions: [{ id: "local", displayName: "Local", group: "local", countryCode: "US", lat: 0, lon: 0, status: "online",
    lobbies: [{ lobbyId: "local-1", mode: MODE, wsUrl: `ws://${q.headers.host}/play`, players: 0, capacity: 100, recommended: true, priority: 1, full: false }] }] });
  if (u.pathname === "/directory/best-region") return json(r, { best: "local", regions: [{ id: "local", viable: true }] });
  if (u.pathname === "/directory/join" && q.method === "POST") { let b = ""; q.on("data", c => b += c); return q.on("end", () => { frames.push({ join: b }); json(r, { ok: true, ticket: "local-ticket", wsUrl: `ws://${q.headers.host}/play` }); }); }
  let p = path.join(root, u.pathname); if (p.endsWith("/")) p += "index.html";
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": T[path.extname(p)] ?? "application/octet-stream" }); fs.createReadStream(p).pipe(r);
});
const wss = new WebSocketServer({ server, path: "/play" });
// GAME=0 -> only record frames (handshake probe); default: run the decoded-protocol game server (modern-protocol/)
let game = null;
if (process.env.GAME !== "0") { const { ModernGame } = await import("../modern-protocol/dist/src/game.js"); game = new ModernGame(); game.log = m => frames.push({ log: m }); game.start(); }
wss.on("connection", (ws, req) => { frames.push({ wsOpen: req.url }); game?.attach(ws);
  ws.on("message", (d, bin) => { frames.push({ bin, hex: Buffer.from(d).toString("hex").slice(0, 200), len: d.length }); }); });
if (process.argv[1] === new URL(import.meta.url).pathname) server.listen(port, () => console.log(`modern client on http://localhost:${port}/`));
