import { WebSocketServer } from "ws";
import { Registry } from "./registry.js";
import { createMasterHttp } from "./http.js";
import { encodeMasterReply } from "./binary.js";

const env = process.env;
const reg = new Registry();
const secret = env.MASTER_SECRET ?? "", adminSecret = env.ADMIN_SECRET ?? "";
if (!secret) console.warn("MASTER_SECRET unset: game servers cannot register");
const http = createMasterHttp(reg, {
  secret, adminSecret, allowedOrigins: (env.ALLOWED_ORIGINS ?? "*").split(","),
  clientConfig: { gamePort: 7020, gameWssPort: 7021, masterHost: env.PUBLIC_MASTER_HOST ?? "localhost", masterPort: Number(env.PORT_WS ?? 7500), masterWssPort: Number(env.PORT_WSS ?? 7501) },
});
// 2018 binary master protocol on 7500 (ws) - TLS (7501/wss) is terminated by the reverse proxy in deployment
const wsPort = Number(env.PORT_WS ?? 7500), httpPort = Number(env.PORT_HTTP ?? 7510);
const wss = new WebSocketServer({ port: wsPort });
wss.on("connection", ws => ws.on("message", d => {
  const b = new Uint8Array(d as Buffer); if (b.length === 1 && b[0] === 200) { reg.sweep(); for (const m of encodeMasterReply(reg)) ws.send(m); }
}));
http.listen(httpPort, () => console.log(`master: client ws :${wsPort}, http api :${httpPort}`));
setInterval(() => reg.sweep(), 5000).unref();
