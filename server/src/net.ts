import { formSkin } from "./seasonal.js";
import { WebSocketServer, type WebSocket } from "ws";
import { Game, TICK_HZ, type GameMode } from "./game.js";
import { OP, decodeMove, decodeSpawn, encodeInfo, encodeSpawnResult } from "./protocol.js";
import { AccountLink } from "./accounts-link.js";
import { Session, broadcastInfo, buildTick } from "./session.js";
import { encodeChat, encodeSkin, encodeRecharge, encodeDeath, encodeLeaderboard } from "./wire.js";

export interface ServerOptions { port: number; host?: string; maxPlayers?: number; netEvery?: number; seed?: number; mode?: GameMode; accounts?: AccountLink; maxPacketsPerSecond?: number; log?: (m: string) => void }
export class GameServer {
  game: Game; private wss!: WebSocketServer; private timer?: NodeJS.Timeout; private conns = new Map<WebSocket, Session>();
  stats = { packetsIn: 0, badPackets: 0, spawns: 0, rateLimited: 0 };
  constructor(private o: ServerOptions) { this.game = new Game({ seed: o.seed ?? 1 }, o.mode ?? "normal"); }
  /** Disconnect everybody (sandbox reset); clients reconnect to a fresh world. */
  /** Disconnect one real player by entity id. */
  kickPlayer(id: number): boolean { for (const [ws, s] of this.conns) if (s.id === id) { ws.close(); return true; } return false; }
  get netSettings() { return { netEvery: this.o.netEvery ?? 4, maxPlayers: this.o.maxPlayers ?? 50 }; }
  setNetSettings(v: { netEvery?: number; maxPlayers?: number }) { if (v.netEvery !== undefined) this.o.netEvery = v.netEvery; if (v.maxPlayers !== undefined) this.o.maxPlayers = v.maxPlayers; }
  /** Report the life in progress to the account server (once). `died` false = the player left alive. */
  private reportLife(sess: Session, died: boolean) {
    if (!sess.lifeOpen) return; sess.lifeOpen = false; const e = this.game.players.get(sess.id);
    if (!e || !sess.accountId || !this.o.accounts) return; void this.o.accounts.record(sess.accountId, { xp: Math.floor(e.prog.xp), kills: e.kills, died, tier: e.prog.tier, bonusCoins: e.bonusCoins ?? 0 });
  }
  /** c2s 19: `[19][u16 n][n bytes]`. Alive players only, 1 message/second, control characters and angle brackets stripped, 80 chars max;
   *  delivered to every connection whose animal is within view of the sender (and the sender). */
  private chat(sess: Session, msg: Uint8Array) {
    const g = this.game, e = g.players.get(sess.id), now = Date.now(); if (!e || !e.alive || now - sess.lastChat < 1000) return;
    const n = (msg[1] << 8) | msg[2]; if (n > 400 || msg.length < 3 + n) return;
    const text = Buffer.from(msg.subarray(3, 3 + n)).toString("utf8").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 80); if (!text) return;
    sess.lastChat = now; const pkt = encodeChat(e.id, text), R2 = g.gameplay.viewRadius ** 2;
    for (const [ws, s] of this.conns) { const o = g.players.get(s.id); if (o && ws.readyState === ws.OPEN && (o.id === e.id || (o.x - e.x) ** 2 + (o.y - e.y) ** 2 <= R2)) ws.send(pkt); }
  }
  isConnected(id: number): boolean { for (const s of this.conns.values()) if (s.id === id) return true; return false; }
  kickAll() { for (const ws of this.conns.keys()) ws.close(); }
  get connectionCount(): number { return this.conns.size; }
  get port(): number { return (this.wss.address() as { port: number }).port; }
  start(): Promise<void> {
    return new Promise(res => {
      this.wss = new WebSocketServer({ port: this.o.port, host: this.o.host ?? "0.0.0.0", maxPayload: 1024 }, () => res());
      this.wss.on("connection", ws => this.onConnect(ws));
      this.timer = setInterval(() => this.tick(), 1000 / TICK_HZ);
    });
  }
  /** tick timing (ms) for load testing / ops; `overruns` = ticks that took longer than the 40 ms budget */
  perf = { ticks: 0, totalMs: 0, maxMs: 0, stepMs: 0, overruns: 0 };
  tick() {
    const t0 = performance.now(); this.tickInner(); const d = performance.now() - t0, f = this.perf;
    f.ticks++; f.totalMs += d; if (d > f.maxMs) f.maxMs = d; if (d > 1000 / TICK_HZ) f.overruns++;
  }
  private tickInner() {
    const g = this.game; const s0 = performance.now(); g.step(); this.perf.stepMs += performance.now() - s0;
    if (g.abilityEvents.length) for (const ev of g.abilityEvents) for (const [ws, s] of this.conns) if (s.id === ev.id && ws.readyState === ws.OPEN) ws.send(encodeRecharge(ev.slot, ev.ms));
    g.abilityEvents.length = 0;
    const deaths = new Set(g.events.filter(e => e.type === "killed").map(e => (e as { victim: number }).victim));
    const info = g.tick % (TICK_HZ * 2) === 0 ? broadcastInfo(g) : null;
    // leaderboard computed once per broadcast (was an O(n log n) sort per connection): sorted XP of living players + binary-search rank
    const board = info ? (() => { const alive = [...g.players.values()].filter(p => p.alive).sort((a, b) => b.prog.xp - a.prog.xp);
      return { top: alive.slice(0, 10).map((p, i) => ({ rank: i + 1, name: p.name, score: Math.floor(p.prog.xp) })),
        above(xp: number) { let lo = 0, hi = alive.length; while (lo < hi) { const m = (lo + hi) >> 1; if (alive[m].prog.xp > xp) lo = m + 1; else hi = m; } return lo; } }; })() : null!;
    for (const s of this.conns.values()) { const pe = g.players.get(s.id); if (pe) pe.skin = Object.keys(s.skins).length ? s.skins[pe.prog.name] ?? null : null; }
    for (const pe of g.players.values()) if (!pe.skin) pe.skin = formSkin(pe.form);   // Dec-2020 rare-form art when no shop skin is equipped   // equipped shop skin for the CURRENT animal only
    for (const [ws, s] of this.conns) {
      if (ws.readyState !== ws.OPEN) continue;
      const e = g.players.get(s.id); if (!e) continue;
      if (deaths.has(s.id)) { ws.send(encodeDeath(e.deathReason || 1, e.keptXp)); this.reportLife(s, true); }
      // simulation runs at TICK_HZ; world updates go out every `netEvery` ticks (default 4 = 6.25 Hz < the 2018 client's 175 ms interpolation window `Ee`), immediately on death/level-up
      const urgent = deaths.has(s.id) || g.events.some(ev => ev.type === "levelup" && ev.id === s.id) || s.known.size === 0;
      if (urgent || (g.tick + s.id) % (this.o.netEvery ?? 4) === 0) for (const p of buildTick(g, e, s)) ws.send(p);
      if ((g.tick + s.id) % 12 === 0) for (const id of s.known) { const o = g.players.get(id), want = o?.skin ?? ""; if (o && (s.skinSent.get(id) ?? "") !== want) { s.skinSent.set(id, want); ws.send(encodeSkin(id, want)); } }
      if (info) { ws.send(info[0]); ws.send(e.alive ? encodeLeaderboard(1 + board.above(e.prog.xp), board.top) : info[1]); }
    }
  }
  stop(): Promise<void> { clearInterval(this.timer); for (const c of this.wss.clients) c.terminate(); return new Promise(r => this.wss.close(() => r())); }
  private onConnect(ws: WebSocket) {
    if (this.conns.size >= (this.o.maxPlayers ?? 50)) { ws.send(encodeSpawnResult({ status: 0, spectating: false, mapW: 0, mapH: 0, gameMode: 0, camX: 0, camY: 0, zoom: 1 })); ws.close(); return; }
    ws.binaryType = "nodebuffer";
    const e = this.game.join("", true), sess = new Session(e.id); this.conns.set(ws, sess);
    ws.send(encodeInfo(this.conns.size));
    ws.on("message", (data: Buffer) => {
      this.stats.packetsIn++; const t = Date.now(); if (t - sess.rateStart >= 1000) { sess.rateStart = t; sess.rateCount = 0; }
      if (++sess.rateCount > (this.o.maxPacketsPerSecond ?? 240)) { this.stats.rateLimited++; ws.close(1008, "rate"); return; }   // the real client sends at most one move packet per frame (<=60/s)
      try { this.onMessage(ws, sess, new Uint8Array(data)); } catch { this.stats.badPackets++; } });
    ws.on("close", () => { this.reportLife(sess, false); this.game.leave(e.id); this.conns.delete(ws); });
    ws.on("error", () => ws.terminate());
  }
  private onMessage(ws: WebSocket, sess: Session, msg: Uint8Array) {
    const id = sess.id;
    switch (msg[0]) {
      case OP.C2S_PING: ws.send(Buffer.from([OP.S2C_PING])); break;
      case OP.C2S_SPAWN: {
        const r = decodeSpawn(msg), g = this.game, w = g.world.config;
        if (r.flag === 0) { g.play(id, r.name || sess.accountNick || ""); sess.reset(); this.stats.spawns++; this.reportLife(sess, false); sess.lifeOpen = true; }
        sess.reset();   // the client drops its whole object table on ANY spawn result (client fn Q), so the server must forget what it sent: otherwise updates reference objects the client no longer has and the stream desyncs
        const e = g.players.get(id)!, spectating = !e.alive;
        ws.send(encodeSpawnResult({ status: 1, spectating, mapW: w.width, mapH: w.height, gameMode: 0, camX: e.x, camY: e.y, zoom: 1, mapBlock: spectating ? undefined : g.mapBlock() }));
        break;
      }
      case OP.C2S_MOVE: { const m = decodeMove(msg); this.game.setTarget(id, m.x, m.y); break; }
      case OP.C2S_AUTH: { if (!this.o.accounts || sess.accountId) break; const t = Buffer.from(msg.subarray(3, 3 + ((msg[1] << 8) | msg[2]))).toString("utf8"); void this.o.accounts.verify(t).then(v => { if (v && !sess.accountId) { sess.accountId = v.id; sess.accountNick = v.nickname; sess.skins = v.skins; } }); break; }
      case OP.C2S_CHAT: this.chat(sess, msg); break;
      case OP.C2S_ABILITY1: case OP.C2S_ABILITY2: if (msg.length >= 2) this.game.abilityInput(id, msg[0] === OP.C2S_ABILITY1 ? 0 : 1, msg[1] === 1); break;
      case 24: { const name = this.game.pickUpgrade(id, msg[1]); if (name) sess.menuOpen = true; break; }   // menu closes (opcode 24/5) in the next tick
      default: break;   // other opcodes (chat, abilities, ...) arrive with Task 14
    }
  }
}
