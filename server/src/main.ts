import { GameServer } from "./net.js";
const port = Number(process.env.PORT ?? 7020), seed = Number(process.env.SEED ?? 1);
const s = new GameServer({ port, seed });
s.start().then(() => console.log(`mopeio-2020 game server on :${s.port} (seed ${seed}, 25 Hz)`));
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => s.stop().then(() => process.exit(0)));
