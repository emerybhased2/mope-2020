import { WebSocketServer, type WebSocket } from "ws";
import { Game, TICK_HZ } from "./game.js";
import { OP, decodeMove, decodeSpawn, encodeInfo, encodeSpawnResult } from "./protocol.js";

export interface ServerOptions { port: number; host?: string; maxPlayers?: number; seed?: number; log?: (m: string) => void }
export class GameServer {
  readonly game: Game; private wss!: WebSocketServer; private timer?: NodeJS.Timeout; private conns = new Map<WebSocket, number>();
  stats = { packetsIn: 0, badPackets: 0, spawns: 0 };
  constructor(private o: ServerOptions) { this.game = new Game({ seed: o.seed ?? 1 }); }
  get port(): number { return (this.wss.address() as { port: number }).port; }
  start(): Promise<void> {
    return new Promise(res => {
      this.wss = new WebSocketServer({ port: this.o.port, host: this.o.host ?? "0.0.0.0", maxPayload: 1024 }, () => res());
      this.wss.on("connection", ws => this.onConnect(ws));
      this.timer = setInterval(() => this.game.step(), 1000 / TICK_HZ);
    });
  }
  stop(): Promise<void> { clearInterval(this.timer); for (const c of this.wss.clients) c.terminate(); return new Promise(r => this.wss.close(() => r())); }
  private onConnect(ws: WebSocket) {
    if (this.conns.size >= (this.o.maxPlayers ?? 50)) { ws.send(encodeSpawnResult({ status: 0, spectating: false, mapW: 0, mapH: 0, gameMode: 0, camX: 0, camY: 0, zoom: 1 })); ws.close(); return; }
    ws.binaryType = "nodebuffer";
    const e = this.game.join("", true); this.conns.set(ws, e.id);
    ws.send(encodeInfo(this.conns.size));
    ws.on("message", (data: Buffer) => { this.stats.packetsIn++; try { this.onMessage(ws, e.id, new Uint8Array(data)); } catch { this.stats.badPackets++; } });
    ws.on("close", () => { this.game.leave(e.id); this.conns.delete(ws); });
    ws.on("error", () => ws.terminate());
  }
  private onMessage(ws: WebSocket, id: number, msg: Uint8Array) {
    switch (msg[0]) {
      case OP.C2S_PING: ws.send(Buffer.from([OP.S2C_PING])); break;
      case OP.C2S_SPAWN: {
        const r = decodeSpawn(msg), g = this.game, w = g.world.config;
        if (r.flag === 0) { g.play(id, r.name); this.stats.spawns++; }
        const e = g.players.get(id)!, spectating = !e.alive;
        ws.send(encodeSpawnResult({ status: 1, spectating, mapW: w.width, mapH: w.height, gameMode: 0, camX: e.x, camY: e.y, zoom: 1, mapBlock: spectating ? undefined : g.mapBlock() }));
        break;
      }
      case OP.C2S_MOVE: { const m = decodeMove(msg); this.game.setTarget(id, m.x, m.y); break; }
      default: break;   // other opcodes (chat, abilities, ...) arrive with Task 14
    }
  }
}
