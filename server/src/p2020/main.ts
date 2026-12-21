import { GameServer2020 } from "./game-server.js";
const s = new GameServer2020({ port: Number(process.env.PORT ?? 8020), host: process.env.HOST ?? "0.0.0.0", seed: Number(process.env.SEED ?? 1), log: m => console.log(m) });
await s.start(); console.log("2020-protocol game server on", s.port);
