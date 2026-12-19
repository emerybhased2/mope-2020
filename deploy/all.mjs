// SERVICE=all — single-container, single-public-port deployment (Sevalla): gateway + account + master + region manager (+ game server).
// Public port PORT (default 8080): static client, /config.js, /account/* -> account server, WebSocket upgrades -> game server.
import { spawn } from "node:child_process"; import fs from "node:fs"; import path from "node:path";
import { createWeb } from "./web.mjs";
const e = process.env, app = path.resolve(new URL("..", import.meta.url).pathname), data = e.DATA_DIR ?? "/data", port = Number(e.PORT ?? 8080);
fs.mkdirSync(path.join(data, "sandbox"), { recursive: true });
const regions = path.join(data, "regions.json");
fs.writeFileSync(regions, JSON.stringify({ masterUrl: "http://127.0.0.1:7510", publicHost: e.PUBLIC_HOST || "localhost", serverEntry: path.join(app, "server/dist/server/src/main.js"), sandboxDataDir: path.join(data, "sandbox"),
  drainTimeoutMs: 15000, killTimeoutMs: 5000, restart: { maxPerWindow: 5, windowMs: 60000, backoffMs: [500, 1000, 2000, 5000] },
  regions: [{ id: "USA-East", instances: [{ id: "use-1", name: "USA-East 1", port: 7020, wssPort: 7021, seed: Number(e.SEED ?? 1), capacity: Number(e.MAX_PLAYERS ?? 50) }] }] }));
const base = { ...e, ALLOWED_ORIGINS: e.ALLOWED_ORIGINS, ACCOUNT_DB: path.join(data, "accounts.json"), ACCOUNT_URL: "http://127.0.0.1:7600", MASTER_URL: "http://127.0.0.1:7510" };
const kids = [
  ["account", "account-server/dist/src/main.js", { PORT: "7600", BIND: "127.0.0.1" }], ["master", "master-server/dist/src/main.js", { PORT_HTTP: "7510", PORT_WS: "7500" }],
  ["regions", "region-manager/dist/src/main.js", { PORT: "7530", BIND: "127.0.0.1", REGIONS_CONFIG: regions }]].map(([name, file, env]) => {
  const start = () => { const c = spawn("node", [path.join(app, file), ...(name === "regions" ? [regions] : [])], { env: { ...base, ...env }, stdio: "inherit" });
    c.on("exit", code => { if (!stopping) { console.error(`${name} exited (${code}); restarting in 2s`); setTimeout(start, 2000); } }); return c; };
  let stopping = false; const c = start(); return { name, stop() { stopping = true; c.kill("SIGTERM"); } };
});
const web = createWeb({ accountPort: 7600, gamePort: 7020 }); web.listen(port, "0.0.0.0", () => console.log(`gateway on :${port} (static client, /account, game websocket)`));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { kids.forEach(k => k.stop()); web.close(); setTimeout(() => process.exit(0), 3000).unref(); });
