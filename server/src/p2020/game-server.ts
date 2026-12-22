/** 2020-protocol front end for the one game engine (server/src/game.ts): the same worlds, food, AI, evolution and abilities,
 *  replicated with the 2020 client's wire format. Object-type ids are the shared numbering of the 2018 and 2020 clients (verified visually by tests/client-2020-live.mjs). */
import { Arena1v1, type ArenaEvent } from "../arena1v1.js";
import { WebSocketServer, type WebSocket } from "ws";
import { randomBytes } from "node:crypto";
import { Game, TICK_HZ, AI_CLIENT_ID, clientAnimalId, CLIENT_COMPATIBLE_2020, apexCounts, radiusOf, type Entity } from "../game.js";
import { FOOD_OTYPE } from "../wire.js";
import { byName, canon } from "../../../gameplay/src/data.js";
import { dragonBuff } from "../../../gameplay/src/rules.js";
import { menuBiome } from "../session.js";
import { OP2020, encodePlayerInterface, encodePlayerInterfaceClose, decodeHello, decodeSpawn, decodeSteer, encodeAlive, encodeAnimal, decodeChat, foodOType2020, encodeBanner, decode1v1Reply, decodeKeyOp, sanitizeChat, encodeChat2020, encodeDeath2020, encodeHello, encodeLeaderboard2020, encodeMap, encodePlayers2020, encodeSpawnResult, encodeUpgradeMenu2020, encodeWorld, type MapInfo, type NewObj2020, type UpdObj2020 } from "./codec.js";

export interface GameServer2020Options { port: number; host?: string; seed?: number; maxPlayers?: number; netEvery?: number; log?: (m: string) => void }
interface Conn { ws: WebSocket; id: number; sessionId: string; known: Set<number>; lastAnimal: string; menuOpen: boolean; spectating: boolean; lastPing: number; lastChat: number; keys: Record<number, boolean>; apexOpen: boolean; apexSent: string; buffAnimal: string; buffLevel: number }
const STATIC_OTYPE_AS_IS = true;

export class GameServer2020 {
  readonly game: Game; private wss!: WebSocketServer; private conns = new Map<WebSocket, Conn>(); private timer?: NodeJS.Timeout;
  readonly arena: Arena1v1;
  constructor(private o: GameServer2020Options) { this.game = new Game({ seed: o.seed ?? 1 }, "normal"); this.game.compat = CLIENT_COMPATIBLE_2020; this.arena = new Arena1v1(this.game); }
  private banners(evs: ArenaEvent[]) { for (const ev of evs) for (const c of this.conns.values()) if (c.id === ev.to && c.ws.readyState === c.ws.OPEN) c.ws.send(encodeBanner(30, ev.text)); }
  get port() { return (this.wss.address() as { port: number }).port; }
  get connectionCount() { return this.conns.size; }
  start(): Promise<void> {
    return new Promise(res => {
      this.wss = new WebSocketServer({ port: this.o.port, host: this.o.host ?? "0.0.0.0", maxPayload: 2048 }, () => res());
      this.wss.on("connection", ws => this.onConnect(ws)); this.timer = setInterval(() => this.tick(), 1000 / TICK_HZ);
    });
  }
  stop(): Promise<void> { clearInterval(this.timer); for (const c of this.wss.clients) c.terminate(); return new Promise(r => this.wss.close(() => r())); }
  /** lakes by the biome they sit in: arctic ponds (ice blue on the minimap), desert oases (teal), everything else */
  private splitLakes() {
    const bs = this.game.world.biomes, inB = (k: string, x: number, y: number) => bs.some(b => b.biome === k && Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2);
    const lakes: { x: number; y: number; r: number }[] = [], iceLakes: typeof lakes = [], oases: typeof lakes = [];
    for (const l of this.game.world.lakes) (inB("arctic", l.x, l.y) ? iceLakes : inB("desert", l.x, l.y) ? oases : lakes).push(l);
    return { lakes, iceLakes, oases };
  }
  private mapInfo(): MapInfo {
    const w = this.game.world, W = w.config.width, H = w.config.height, b = (k: string) => w.biomes.find(x => x.biome === k);
    const dim = (k: string): [number, number] => { const r = b(k); return r ? [Math.round(r.w), Math.round(r.h)] : [0, 0]; };
    return { width: W, height: H, ocean: dim("ocean"), snow: dim("arctic"), desert: dim("desert"), land: dim("land"), rivers: w.rivers, mud: w.mud, ...this.splitLakes() };
  }
  private onConnect(ws: WebSocket) {
    if (this.conns.size >= (this.o.maxPlayers ?? 50)) { ws.send(Buffer.from([102, 0, 0])); ws.close(); return; }
    ws.binaryType = "nodebuffer"; const e = this.game.join("", true);
    const c: Conn = { ws, id: e.id, sessionId: randomBytes(8).toString("hex"), known: new Set(), lastAnimal: "", menuOpen: false, spectating: true, lastPing: 0, lastChat: 0, keys: {}, apexOpen: false, apexSent: "", buffAnimal: "", buffLevel: 0 };
    this.conns.set(ws, c);
    ws.on("message", (d: Buffer) => { try { this.onMessage(c, new Uint8Array(d)); } catch (err) { this.o.log?.("bad packet: " + (err as Error).message); } });
    ws.on("close", () => { this.arena.forget(c.id); this.game.leave(c.id); this.conns.delete(ws); }); ws.on("error", () => ws.terminate());
  }
  private onMessage(c: Conn, m: Uint8Array) {
    const g = this.game;
    switch (m[0]) {
      case OP2020.PING: c.ws.send(Buffer.from([OP2020.PING])); break;
      case OP2020.HELLO: decodeHello(m); c.ws.send(encodeHello({ sessionId: c.sessionId, gameMode: 0, state: 0, players: this.conns.size, seasonId: 1 })); c.ws.send(Buffer.from([65])); break;
      case OP2020.SPAWN: {
        const r = decodeSpawn(m); c.known.clear(); c.lastAnimal = ""; c.menuOpen = false;
        if (r.spectate) { c.spectating = true; const e = g.players.get(c.id)!; c.ws.send(encodeMap({ spectating: true, map: this.mapInfo(), gameMode: 0, camX: e.x, camY: e.y, zoom: 0.6 })); break; }
        c.spectating = false; g.play(c.id, r.name); const e = g.players.get(c.id)!;
        c.ws.send(encodeMap({ spectating: false, map: this.mapInfo(), gameMode: 0, camX: e.x, camY: e.y, zoom: 1 })); c.ws.send(encodeAlive()); c.ws.send(encodeSpawnResult(true)); break;
      }
      case OP2020.STEER: { const s = decodeSteer(m); g.setTarget(c.id, s.x, s.y); break; }
      case 52: if (!c.spectating) this.banners(this.arena.request(c.id)); break;
      case 53: { const r = decode1v1Reply(m); this.banners(this.arena.reply(c.id, r.reqId, r.action)); break; }
      case 56: break;
      case 59: { const e = this.game.players.get(c.id); if (e && e.alive && canon(e.prog.name) === "black dragon") { c.apexOpen = !c.apexOpen; c.apexSent = ""; if (!c.apexOpen) c.ws.send(encodePlayerInterfaceClose(1)); } break; }   // Black Dragon's APEX KILLS toggle (S key)   // 56: leave spectate (client handled it); 59: Black Dragon's APEX KILLS toggle (that animal is not in our roster)                                                                                                                                  // leave spectate mode (client already handled it)
      case OP2020.CHAT: this.chat(c, m); break;
      case 26: case 27: case 28: case 29: case 30: { const k = decodeKeyOp(m); c.keys[k.op] = k.pressed; break; }   // 26/27 are admin-overlay-only (dev camera up/down), 28/29/30 are S/E/D held-key state; no animal in the playable roster consumes them, so only the state is tracked
      case 21: case 20: if (m.length >= 2) g.abilityInput(c.id, m[0] === 21 ? 0 : 1, m[1] === 1); break;
      case OP2020.UPGRADE_MENU: { const n = g.pickUpgrade(c.id, m[1]); if (n) c.menuOpen = true; break; }
      default: break;
    }
  }
  /** c2s 19 chat: alive players only, 1 message/second; delivered to every connection whose animal is within view of the speaker (and the speaker). */
  private chat(c: Conn, m: Uint8Array) {
    const g = this.game, e = g.players.get(c.id), now = Date.now(); if (!e || !e.alive || now - c.lastChat < 1000) return;
    const text = sanitizeChat(decodeChat(m)); if (!text) return; c.lastChat = now;
    const pkt = encodeChat2020(c.id, text), R2 = g.gameplay.viewRadius ** 2;
    for (const o of this.conns.values()) { const p = g.players.get(o.id); if (p && o.ws.readyState === o.ws.OPEN && !o.spectating && (o.id === c.id || (p.x - e.x) ** 2 + (p.y - e.y) ** 2 <= R2)) o.ws.send(pkt); }
  }
  private tick() {
    const g = this.game; g.step(); this.banners(this.arena.step());
    const deaths = new Map<number, number>(); for (const ev of g.events) if (ev.type === "killed") deaths.set(ev.victim, ev.killer);
    const info = g.tick % (TICK_HZ * 2) === 0;
    const alive = info ? [...g.players.values()].filter(p => p.alive).sort((a, b) => b.prog.xp - a.prog.xp) : [];
    for (const c of this.conns.values()) {
      const e = g.players.get(c.id); if (!e || c.ws.readyState !== c.ws.OPEN) continue;
      if (deaths.has(c.id)) { const k = g.players.get(deaths.get(c.id)!); c.ws.send(encodeDeath2020(e.deathReason || 1, Math.floor(e.keptXp ?? 0), k?.name ?? "")); c.known.clear(); }
      if (!c.spectating && ((g.tick + c.id) % (this.o.netEvery ?? 2) === 0 || deaths.has(c.id))) for (const p of this.build(g, e, c)) c.ws.send(p);
      if (info) {
        c.ws.send(encodePlayers2020(this.conns.size));
        c.ws.send(encodeLeaderboard2020(e.alive ? 1 + alive.findIndex(p => p.id === e.id) : 0, alive.slice(0, 10).map((p, i) => ({ rank: i + 1, name: p.name, score: Math.floor(p.prog.xp) }))));
      }
    }
  }
  private build(g: Game, e: Entity, c: Conn): Buffer[] {
    const out: Buffer[] = [], R = g.gameplay.viewRadius, near = (x: number, y: number, pad = 0, id = -1) => (x - e.x) ** 2 + (y - e.y) ** 2 <= ((c.known.has(id) ? R * 1.15 : R) + pad) ** 2;
    if (c.apexOpen) {   // APEX KILLS wheel: resend on every change; close when the animal changes (King Dragon reward / death)
      const bd = e.alive && canon(e.prog.name) === "black dragon";
      if (!bd) { c.apexOpen = false; out.push(encodePlayerInterfaceClose(1)); }
      else { const counts = apexCounts(e), sig = counts.join(","); if (sig !== c.apexSent) { c.apexSent = sig; out.push(encodePlayerInterface(1, 150, counts)); } }
    }
    const fb = e.alive ? dragonBuff(e.prog.name, e.prog.xp) : null;   // dragon fire milestones: announce each new buff (not the one the animal starts with)
    if (!fb) { c.buffAnimal = ""; c.buffLevel = 0; }
    else { const key = canon(e.prog.name); if (c.buffAnimal === key && fb.level > c.buffLevel) out.push(encodeBanner(30, `${fb.label ?? "FIRE UP"}: ${fb.value} ${fb.stat === "fireballs" ? "FIREBALLS" : "FIRE STREAMS"}!`)); c.buffAnimal = key; c.buffLevel = fb.level; }
    if (e.alive && c.lastAnimal !== e.prog.name) { c.lastAnimal = e.prog.name; out.push(encodeAnimal({ animalType: clientAnimalId(e.prog.name) ?? 1, species: 0, kind: 1, myId: e.id, score: 0 })); }
    if (e.alive && e.prog.pendingChoices && !c.menuOpen) {
      const ch = e.prog.pendingChoices.filter(CLIENT_COMPATIBLE_2020).map(n => ({ animal: clientAnimalId(n)!, biome: menuBiome(n) }));
      if (ch.length) { out.push(encodeUpgradeMenu2020(0, 1, 15, ch)); c.menuOpen = true; }
    }
    if (c.menuOpen && !e.prog.pendingChoices) { out.push(encodeUpgradeMenu2020(5, 0, 0, [])); c.menuOpen = false; }
    const news: NewObj2020[] = [], upds: UpdObj2020[] = [], visible = new Set<number>();
    const animal = (id: number, nick: string, type: number, x: number, y: number, rad: number, angle = 0, hp = 100, god = false) => {
      visible.add(id);
      if (!c.known.has(id)) news.push({ id, otype: 2, secondary: type, x, y, rad, animal: { nick, species: 0, subSpecies: 0, premiumSkin: 0, skinTheme: 0 } });
      else upds.push({ id, otype: 2, secondary: type, x, y, rad, hp: hp < 100 ? Math.max(0, Math.round(hp)) : undefined, animal: { angle, biome: 0, clientId: 0, wins: this.arena.winsOf(id), flags: { invincible: god, isInArena: !!this.arena.matchOf(id) } } });
    };
    for (const o of g.statics) {
      const big = !!o.rect; if (!big && !near(o.x, o.y, o.rad, o.id)) continue; visible.add(o.id);
      if (!c.known.has(o.id)) news.push({ id: o.id, otype: o.otype, x: o.x, y: o.y, rad: o.rad, biome: o.biome, rect: o.rect, riverSpec: o.riverSpec });
    }
    for (const f of g.foodNear(e.x, e.y, R * 1.15)) { const ot = foodOType2020(f.type, FOOD_OTYPE); if (!ot ||
 (!c.known.has(f.id) && !near(f.x, f.y))) continue; visible.add(f.id); if (!c.known.has(f.id)) news.push({ id: f.id, otype: ot, x: f.x, y: f.y, rad: 12 }); }
    for (const p of g.players.values()) if (p.alive && (p.id === e.id || near(p.x, p.y, 0, p.id))) animal(p.id, p.name, clientAnimalId(p.prog.name) ?? 1, p.x, p.y, g.radiusFor(p), 0, p.hp, (p.invulnUntilTick ?? 0) > g.tick);
    for (const a of g.ai) { const id = 1_000_000_000 + a.id; if (near(a.x, a.y, 0, id)) animal(id, "", AI_CLIENT_ID[a.type] ?? 45, a.x, a.y, radiusOf(2), a.angle * 180 / Math.PI); }
    const removed = [...c.known].filter(id => !visible.has(id)).map(id => ({ id })); c.known = visible;
    const xp = Math.floor(e.prog.xp); void STATIC_OTYPE_AS_IS; void byName; void canon;
    const invites = this.arena.invitesFor(e.id).map(i => { const f = g.players.get(i.from)!; return { id: i.id, from: f.name, aniType: clientAnimalId(f.prog.name) ?? 1, wins: this.arena.winsOf(f.id), rank: 0, kills: f.kills, seconds: i.seconds }; });
    out.unshift(encodeWorld({ camX: e.x, camY: e.y, zoom: 1, xp, water: 100, abilities: undefined, can1v1: this.arena.canChallenge(e.id) && g.players.size > 1, invites }, news, upds, removed));
    return out;
  }
}
