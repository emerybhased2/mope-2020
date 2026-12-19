import { GameServer } from "./net.js";
import { startRegistration } from "./registration.js";
import { AccountLink } from "./accounts-link.js";
import { createControl } from "./control.js";
import type { GameMode } from "./game.js";
const env = process.env, port = Number(env.PORT ?? 7020), seed = Number(env.SEED ?? 1);
const mode: GameMode = env.MODE === "sandbox" ? "sandbox" : "normal";
const s = new GameServer({ port, seed, mode, accounts: env.ACCOUNT_URL ? new AccountLink({ url: env.ACCOUNT_URL, secret: env.INTERNAL_SECRET ?? "" }) : undefined, maxPlayers: env.MAX_PLAYERS ? Number(env.MAX_PLAYERS) : undefined, netEvery: env.NET_EVERY ? Number(env.NET_EVERY) : undefined });
let reg: { stop(): Promise<void> } | undefined;
s.start().then(() => {
  if (mode === "sandbox") { const cp = Number(env.CONTROL_PORT ?? port + 100); createControl(s, env.SANDBOX_SECRET ?? "", env.SANDBOX_DATA ?? "./sandbox-data").listen(cp, env.CONTROL_BIND ?? "127.0.0.1", () => console.log(`sandbox control API on :${cp}`)); if (!env.SANDBOX_SECRET) console.warn("SANDBOX_SECRET unset: control API rejects everything"); }
  if (Number(env.METRICS_INTERVAL)) setInterval(() => { const f = s.perf; console.log(JSON.stringify({ metrics: { players: s.connectionCount, ticks: f.ticks, avgMs: +(f.totalMs / Math.max(1, f.ticks)).toFixed(3), maxMs: +f.maxMs.toFixed(2), overruns: f.overruns } })); f.ticks = f.totalMs = f.maxMs = f.stepMs = f.overruns = 0; }, Number(env.METRICS_INTERVAL) * 1000).unref();
  console.log(`mopeio-2020 game server on :${s.port} (seed ${seed}, ${mode}, 25 Hz)`);
  if (env.MASTER_URL) reg = startRegistration({ url: env.MASTER_URL, secret: env.MASTER_SECRET ?? "", id: env.SERVER_ID ?? "local-1", name: env.SERVER_NAME ?? env.SERVER_ID ?? "Local 1",
    region: env.SERVER_REGION ?? "USA-East", host: env.PUBLIC_HOST ?? "localhost", port: s.port, wssPort: Number(env.WSS_PORT ?? 7021), capacity: Number(env.MAX_PLAYERS ?? 100), mode }, () => s.connectionCount);
});
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, async () => { const t0 = Date.now(); await reg?.stop(); await Promise.race([s.stop(), new Promise(r => setTimeout(r, 2000))]); process.exit(0); /* lingering raw TCP sockets must not block shutdown */ });
