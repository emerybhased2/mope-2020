/** First-light 2020-protocol game server: speaks the real 2020 client's wire format (client version 250) over a small, empty world.
 *  It exists to prove each decoded layout against the REAL client (tests/client-2020-firstlight.mjs); the full game logic is ported next. */
import { WebSocketServer, type WebSocket } from "ws";
import { randomBytes } from "node:crypto";
import { OP2020, decodeHello, decodeSpawn, decodeSteer, encodeAlive, encodeAnimal, encodeHello, encodeMap, encodeSpawnResult, encodeWorld, type MapInfo, type NewObj2020, type UpdObj2020 } from "./codec.js";

export const MAP: MapInfo = { width: 6000, height: 6000, ocean: [800, 3600], snow: [1800, 700], desert: [1800, 700], land: [3000, 4000] };
export interface P2020Options { port: number; host?: string; log?: (m: string) => void }
interface Conn { ws: WebSocket; id: number; sessionId: string; alive: boolean; name: string; x: number; y: number; tx: number; ty: number; known: boolean; spectating: boolean; w: number; h: number }

export class Server2020 {
  private wss!: WebSocketServer; private conns = new Set<Conn>(); private nextId = 100; private timer?: NodeJS.Timeout;
  constructor(private o: P2020Options) {}
  /** Snapshot of connected players (tests). */
  get players() { return [...this.conns].map(c => ({ id: c.id, alive: c.alive, name: c.name, x: c.x, y: c.y })); }
  get port() { return (this.wss.address() as { port: number }).port; }
  start(): Promise<void> {
    return new Promise(res => {
      this.wss = new WebSocketServer({ port: this.o.port, host: this.o.host ?? "127.0.0.1", maxPayload: 2048 }, () => res());
      this.wss.on("connection", ws => this.onConnect(ws));
      this.timer = setInterval(() => this.tick(), 50);
    });
  }
  stop(): Promise<void> { clearInterval(this.timer); for (const c of this.wss.clients) c.terminate(); return new Promise(r => this.wss.close(() => r())); }
  private onConnect(ws: WebSocket) {
    const c: Conn = { ws, id: this.nextId++, sessionId: randomBytes(8).toString("hex"), alive: false, name: "", x: MAP.width / 2, y: MAP.height / 2, tx: 0, ty: 0, known: false, spectating: true, w: 1280, h: 720 };
    this.conns.add(c); ws.binaryType = "nodebuffer";
    ws.on("message", (d: Buffer) => { try { this.onMessage(c, new Uint8Array(d)); } catch (e) { this.o.log?.("bad packet " + (e as Error).message); } });
    ws.on("close", () => this.conns.delete(c)); ws.on("error", () => ws.terminate());
  }
  private onMessage(c: Conn, m: Uint8Array) {
    if (m[0] !== OP2020.PING && m[0] !== OP2020.STEER) this.o.log?.(`c${c.id} <- op ${m[0]} (${m.length} bytes)`);
    switch (m[0]) {
      case OP2020.PING: c.ws.send(Buffer.from([OP2020.PING])); break;
      case OP2020.HELLO: { decodeHello(m); c.ws.send(encodeHello({ sessionId: c.sessionId, gameMode: 0, state: 0, players: this.conns.size, seasonId: 1 })); c.ws.send(Buffer.from([65])); break; }   // 65 = "ready": the client only reveals its Play button after it
      case OP2020.SPAWN: {
        const r = decodeSpawn(m); c.w = r.screenW || 1280; c.h = r.screenH || 720; c.known = false;
        if (r.spectate) { c.spectating = true; c.alive = false; c.ws.send(encodeMap({ spectating: true, map: MAP, gameMode: 0, camX: MAP.width / 2, camY: MAP.height / 2, zoom: 0.6 })); }
        else {
          c.spectating = false; c.alive = true; c.name = r.name; c.x = MAP.width / 2; c.y = MAP.height / 2; c.tx = c.ty = 0;
          c.ws.send(encodeMap({ spectating: false, map: MAP, gameMode: 0, camX: c.x, camY: c.y, zoom: 1 }));
          c.ws.send(encodeAlive()); c.ws.send(encodeAnimal({ animalType: 1, species: 0, kind: 1, myId: c.id, score: 0 }));
          c.ws.send(encodeSpawnResult(true));   // last: its handler hides the start menu, while the map message (3) re-opens it
        }
        break;
      }
      case OP2020.STEER: { const s = decodeSteer(m); c.tx = s.x; c.ty = s.y; break; }
      default: break;
    }
  }
  private tick() {
    for (const c of this.conns) {
      if (c.alive) { const d = Math.hypot(c.tx, c.ty); if (d > 8) { const sp = 6; c.x = Math.max(20, Math.min(MAP.width - 20, c.x + c.tx / d * sp)); c.y = Math.max(20, Math.min(MAP.height - 20, c.y + c.ty / d * sp)); } }
      const news: NewObj2020[] = [], upds: UpdObj2020[] = [];
      if (c.alive) {
        const me = { id: c.id, otype: 2, x: c.x, y: c.y, rad: 20 };
        if (!c.known) { c.known = true; news.push({ ...me, secondary: 1, animal: { nick: c.name || "mope.io", species: 0, subSpecies: 0, premiumSkin: 0, skinTheme: 0 } }); }
        else upds.push({ ...me, animal: { angle: Math.atan2(c.ty, c.tx) * 180 / Math.PI, biome: 0, clientId: 0 } });
      }
      c.ws.send(encodeWorld({ camX: c.x, camY: c.y, zoom: c.alive ? 1 : 0.6, xp: 0, water: 100 }, news, upds, []));
    }
  }
}
