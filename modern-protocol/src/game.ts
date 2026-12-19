// Minimal authoritative modern-protocol game server: handshake, join/spawn flow, one animal per player that follows the
// pointer, XP HUD. This is the vertical slice used to validate the decoded protocol against the real client.
import type { WebSocket } from "ws";
import { BitWriter, outer, Batch, S2C, C2S, UPD, ENTITY, WORLD, updateBody, decodeClient, toWorld16 } from "./protocol.js";

export const PROTOCOL_VERSION = "2.2.1";
const SPECIES = { mouse: 0 };
class Player {
  id = 0; name = ""; slot = 0; viewW = 1280; viewH = 720; spawned = false;
  x = WORLD.width / 2; y = WORLD.height / 2; angle = 0; tx = 0; ty = 0; size = 40; xp = 0; tier = 1;
  created = new Set<number>(); lastSentX = -1; lastSentY = -1;
  constructor(public ws: WebSocket) {}
}
export class ModernGame {
  players = new Set<Player>(); nextId = 1; t0 = Date.now(); timer?: NodeJS.Timeout;
  log: (m: string) => void = () => {};
  start(hz = 25) { this.timer = setInterval(() => this.tick(1 / hz), 1000 / hz); this.timer.unref?.(); }
  stop() { clearInterval(this.timer); }
  private send(p: Player, b: Uint8Array) { if (p.ws.readyState === 1) p.ws.send(b); }

  attach(ws: WebSocket) {
    const p = new Player(ws); this.players.add(p);
    this.send(p, outer(S2C.protocolHello, { Wr: PROTOCOL_VERSION, nm: "local" }));
    ws.on("message", (d: Buffer) => { try { this.onMessage(p, new Uint8Array(d)); } catch (e) { this.log(`bad packet from client: ${(e as Error).message}`); } });
    ws.on("close", () => { this.players.delete(p); if (p.spawned) this.broadcastDestroy(p); });
  }
  private onMessage(p: Player, buf: Uint8Array) {
    if (buf.length === 1 && buf[0] === C2S.ping) { this.send(p, new Uint8Array([S2C.pong])); return; }
    const { id, body } = decodeClient(buf);
    switch (id) {
      case C2S.viewport: p.viewW = Number(body.xB); p.viewH = Number(body.Oj); break;
      case C2S.join: p.name = String(body.Hs ?? "").slice(0, 20) || "mope"; this.send(p, outer(S2C.spawnChoices, { Av: [], cn: [0], Mq: [SPECIES.mouse] })); break;
      case C2S.spawn: this.spawn(p, Number(body.slot)); break;
      case C2S.pointer: { if (process.env.DEBUG_POINTER) this.log(`pointer ${body.Jb},${body.zd}`); const dx = Number(body.Jb) - 32768, dy = Number(body.zd) - 32768; p.tx = dx; p.ty = dy; break; }
      case C2S.pingReply: case C2S.camera: break;
      default: this.log(`unhandled client opcode ${id}`);
    }
  }
  private spawn(p: Player, slot: number) {
    p.slot = slot; p.id = this.nextId++; p.spawned = true; p.xp = 0; p.tier = 1; p.x = WORLD.width / 2; p.y = WORLD.height / 2;
    // The client defers creation of an animal whose id is not yet its own id, and 40 resolves "own animal" via that
    // deferred record: so the create/position batch MUST precede the spawned (40) packet.
    const b = new Batch(); p.created.add(p.id); b.add(UPD.createEntity, this.createRecord(p)); b.add(UPD.position, this.positionRecord(p));
    b.add(UPD.xp, updateBody(UPD.xp, { Kz: 1, Cr: p.xp })); this.send(p, b.encode(this.now()));
    this.send(p, outer(S2C.spawned, { zz: p.id }));
  }
  private now() { return (Date.now() - this.t0) >>> 0; }
  private createRecord(e: Player): Uint8Array {
    const w = new BitWriter(); w.u8(ENTITY.animal);                              // entity type (Es)
    // species (Y) is peeked by qp() and consumed by Rn(), then id, biome, size
    w.u8(SPECIES.mouse); w.u16(e.id); w.u8(0 /* biome: land */); w.u16(e.size);
    w.u8(0 /* subspecies */); w.u8(e.tier); w.u16(0 /* hole */); w.str(e.name); w.str("" /* equipped item */); w.u8(0 /* flags */);
    return w.bytes();
  }
  private positionRecord(e: Player): Uint8Array {
    const w = new BitWriter(); w.bits(e.id, 14);
    w.bits(1, 1); w.bits(1, 1);                                              // x,y present
    w.u16(toWorld16(e.x, WORLD.width)); w.u16(toWorld16(e.y, WORLD.height));
    w.bits(0, 1);                                                            // tumbling (dynamic entities)
    w.bits(1, 1); w.bits(0, 1); w.bits(0, 1); w.bits(0, 1);                   // angle, health, size, hole present flags
    w.bits(0, 1);                                                            // status block present
    w.u8(Math.round(((e.angle % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 255));
    return w.bytes();
  }
  private broadcastDestroy(e: Player) { for (const p of this.players) if (p.created.delete(e.id)) { const b = new Batch(); b.add(UPD.destroyEntity, updateBody(UPD.destroyEntity, { Rr: false, Hx: e.id })); this.send(p, b.encode(this.now())); } }
  tick(dt: number) {
    for (const e of this.players) if (e.spawned) {
      const m = Math.hypot(e.tx, e.ty);
      if (m > 8) { const sp = 260 * Math.min(1, m / 300); e.angle = Math.atan2(e.ty, e.tx); e.x += (e.tx / m) * sp * dt; e.y += (e.ty / m) * sp * dt; }
      e.x = Math.max(0, Math.min(WORLD.width, e.x)); e.y = Math.max(0, Math.min(WORLD.height, e.y));
    }
    for (const p of this.players) if (p.spawned) {
      const b = new Batch();
      for (const e of this.players) if (e.spawned && Math.abs(e.x - p.x) < 3000 && Math.abs(e.y - p.y) < 2500) {
        if (!p.created.has(e.id)) { p.created.add(e.id); b.add(UPD.createEntity, this.createRecord(e)); }
        b.add(UPD.position, this.positionRecord(e));
      }
      b.add(UPD.camera, updateBody(UPD.camera, { Ge: 51 /* zoom = 51/255*15 = 3 */, bo: toWorld16(p.x, WORLD.width), Jc: toWorld16(p.y, WORLD.height) }));
      this.send(p, b.encode(this.now()));
    }
  }
}
