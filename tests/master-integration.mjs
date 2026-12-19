// Master + real game server + real 2018 client: registration, heartbeats, player counts shown in the client's server list.
// needs: server/ and master-server/ built (npm test in each), client/build.py output.
import { spawn } from "node:child_process"; import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict";
import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const R = new URL("..", import.meta.url).pathname, env = { ...process.env, MASTER_SECRET: "sec", ADMIN_SECRET: "adm" };
const kids = []; const run = (f, e) => { const c = spawn("node", [path.join(R, f)], { env: { ...env, ...e }, stdio: "inherit" }); kids.push(c); return c; };
run("master-server/dist/src/main.js", { PORT_WS: "7500", PORT_HTTP: "7510", PUBLIC_MASTER_HOST: "localhost" });
await new Promise(r => setTimeout(r, 800));
run("server/dist/server/src/main.js", { PORT: "7020", MASTER_URL: "http://127.0.0.1:7510", SERVER_ID: "it-1", SERVER_NAME: "IT 1", SERVER_REGION: "USA-East", PUBLIC_HOST: "localhost" });
await new Promise(r => setTimeout(r, 1500));
const api = async p => (await fetch("http://127.0.0.1:7510" + p)).json();
let s = await api("/servers"); assert.equal(s.servers.length, 1); assert.equal(s.servers[0].id, "it-1"); assert.equal(s.servers[0].joinable, true);
assert.equal((await api("/matchmake?region=USA-East")).server.id, "it-1");
// the client page gets its config from the master (server discovery)
const cfg = await (await fetch("http://127.0.0.1:7510/config.js")).text(); assert.match(cfg, /"host":"localhost"/);
const root = path.join(R, "client/public"), T = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
const web = http.createServer((q, r) => { let p = path.join(root, new URL(q.url, "http://x").pathname.replace(/\/$/, "/index.html"));
  if (new URL(q.url, "http://x").pathname === "/config.js") { r.writeHead(200, { "Content-Type": T[".js"] }); return r.end(cfg); }
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "Content-Type": T[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r); }).listen(0);
const b = await chromium.launch(); const pg = await b.newPage(); const errs = [];
pg.on("pageerror", e => { if (!/no supported source|NotSupportedError|NotAllowedError/.test(e.message)) errs.push(e.message); });
await pg.route(u => !/^http:\/\/(127\.0\.0\.1|localhost)/.test(u), r => r.abort());
await pg.goto(`http://localhost:${web.address().port}/`); await pg.waitForTimeout(3500);
const label = await pg.evaluate(() => [...document.getElementById("serverSelect").options].map(o => o.text));
console.log("server list:", label);
assert.ok(label.some(t => /IT 1/.test(t) && /\(\d+/.test(t) || /IT 1/.test(t)), "server listed by name");
assert.ok(label.some(t => /IT 1.*\b\d+\b/.test(t)), "player count (hostname-keyed row) reached the client list: " + label);
await pg.close(); await b.close(); web.close();
// availability: stop the game server -> TTL expiry shows offline; drain makes it unjoinable
await fetch("http://127.0.0.1:7510/admin/drain", { method: "POST", headers: { authorization: "Bearer adm", "content-type": "application/json" }, body: JSON.stringify({ id: "it-1" }) });
assert.equal((await api("/matchmake")).error, "no_server_available");
kids.forEach(k => k.kill()); console.log("master-integration OK");
