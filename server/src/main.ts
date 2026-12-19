import { GameServer } from "./net.js";
import { startRegistration } from "./registration.js";
const env = process.env, port = Number(env.PORT ?? 7020), seed = Number(env.SEED ?? 1);
const s = new GameServer({ port, seed, maxPlayers: env.MAX_PLAYERS ? Number(env.MAX_PLAYERS) : undefined, netEvery: env.NET_EVERY ? Number(env.NET_EVERY) : undefined });
let reg: { stop(): Promise<void> } | undefined;
s.start().then(() => {
  console.log(`mopeio-2020 game server on :${s.port} (seed ${seed}, 25 Hz)`);
  if (env.MASTER_URL) reg = startRegistration({ url: env.MASTER_URL, secret: env.MASTER_SECRET ?? "", id: env.SERVER_ID ?? "local-1", name: env.SERVER_NAME ?? env.SERVER_ID ?? "Local 1",
    region: env.SERVER_REGION ?? "USA-East", host: env.PUBLIC_HOST ?? "localhost", port: s.port, wssPort: Number(env.WSS_PORT ?? 7021), capacity: Number(env.MAX_PLAYERS ?? 100) }, () => s.connectionCount);
});
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, async () => { const t0 = Date.now(); await reg?.stop(); await Promise.race([s.stop(), new Promise(r => setTimeout(r, 2000))]); process.exit(0); /* lingering raw TCP sockets must not block shutdown */ });
