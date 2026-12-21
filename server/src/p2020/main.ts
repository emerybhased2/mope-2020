import { Server2020 } from "./server.js";
const s = new Server2020({ port: Number(process.env.PORT ?? 8020), host: process.env.HOST ?? "127.0.0.1", log: m => console.log(m) });
await s.start(); console.log("2020-protocol first-light server on", s.port);
