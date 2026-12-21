import { TICK_HZ, type Game } from "./game.js";

/** 1v1 duels on top of the shared engine (2020 protocol: c2s 52 request, invite list in the op 4 header, c2s 53 reply, s2c 58 banners).
 *  Flow: A requests -> the nearest free player within view gets an invite (15 s) -> accept moves both to an arena spot on the land, restores full HP and makes them
 *  untouchable by everyone else -> contact damage until one hits 0 HP (or 60 s: more HP wins) -> both go back where they were with full HP; the winner's 1v1 win counter rises. */
export interface Invite { id: number; from: number; to: number; expiresTick: number }
export interface Match { a: number; b: number; endTick: number; origin: Record<number, { x: number; y: number }> }
export interface ArenaEvent { to: number; text: string }
export const INVITE_TICKS = 15 * TICK_HZ, MATCH_TICKS = 60 * TICK_HZ, CONTACT_DMG = 0.5;

/** 0.3..1.3: how directly `from` (heading in degrees) points at `to` */
export const facing = (from: { x: number; y: number; angle: number }, to: { x: number; y: number }) => 0.3 + (1 + Math.cos(Math.atan2(to.y - from.y, to.x - from.x) - from.angle * Math.PI / 180)) / 2;
export class Arena1v1 {
  invites: Invite[] = []; matches: Match[] = []; private wins = new Map<number, number>(); private seq = 0;
  constructor(private g: Game) {}
  winsOf(id: number) { return this.wins.get(id) ?? 0; }
  matchOf(id: number) { return this.matches.find(m => m.a === id || m.b === id); }
  /** can this player start/see a 1v1 button right now */
  canChallenge(id: number) { const e = this.g.players.get(id); return !!e?.alive && !this.matchOf(id) && !this.invites.some(i => i.from === id); }
  invitesFor(id: number) { return this.invites.filter(i => i.to === id).map(i => ({ ...i, seconds: Math.max(0, (i.expiresTick - this.g.tick) / TICK_HZ) })); }

  request(from: number): ArenaEvent[] {
    const a = this.g.players.get(from); if (!a?.alive) return []; if (!this.canChallenge(from)) return [{ to: from, text: "You already have a 1v1 pending or running" }];
    const R2 = this.g.gameplay.viewRadius ** 2; let best: { id: number; d: number } | null = null;
    for (const p of this.g.players.values()) {
      if (p.id === from || !p.alive || this.matchOf(p.id) || this.invites.some(i => i.to === p.id)) continue;
      const d = (p.x - a.x) ** 2 + (p.y - a.y) ** 2; if (d <= R2 && (!best || d < best.d)) best = { id: p.id, d };
    }
    if (!best) return [{ to: from, text: "Nobody close enough to challenge" }];
    this.invites.push({ id: (this.seq = this.seq % 250 + 1), from, to: best.id, expiresTick: this.g.tick + INVITE_TICKS });
    return [{ to: from, text: "1v1 invite sent to " + this.g.players.get(best.id)!.name }, { to: best.id, text: a.name + " challenges you to a 1v1" }];
  }

  reply(to: number, reqId: number, action: "accept" | "reject" | "ignore"): ArenaEvent[] {
    const i = this.invites.findIndex(v => v.id === reqId && v.to === to); if (i < 0) return []; const inv = this.invites.splice(i, 1)[0];
    const A = this.g.players.get(inv.from), B = this.g.players.get(inv.to);
    if (action !== "accept") return action === "reject" && A ? [{ to: inv.from, text: (B?.name ?? "The player") + " declined your 1v1" }] : [];
    if (!A?.alive || !B?.alive || this.matchOf(inv.from) || this.matchOf(inv.to)) return [{ to, text: "That 1v1 is no longer available" }];
    const land = this.g.world.biomes.find(b => b.biome === "land") ?? this.g.world.biomes[0], cx = land.x, cy = land.y;
    const m: Match = { a: A.id, b: B.id, endTick: this.g.tick + MATCH_TICKS, origin: { [A.id]: { x: A.x, y: A.y }, [B.id]: { x: B.x, y: B.y } } }; this.matches.push(m);
    this.invites = this.invites.filter(v => ![A.id, B.id].includes(v.from) && ![A.id, B.id].includes(v.to));
    for (const [p, dx] of [[A, -250], [B, 250]] as const) { p.x = cx + dx; p.y = cy; p.tx = p.x; p.ty = p.y; p.hp = 100; p.invulnUntilTick = m.endTick + TICK_HZ * 5; }
    return [{ to: A.id, text: "1v1 vs " + B.name + " - FIGHT!" }, { to: B.id, text: "1v1 vs " + A.name + " - FIGHT!" }];
  }

  /** advance every match one tick; returns banner events */
  step(): ArenaEvent[] {
    const ev: ArenaEvent[] = []; this.invites = this.invites.filter(i => i.expiresTick > this.g.tick && this.g.players.get(i.from)?.alive && this.g.players.get(i.to)?.alive);
    for (const m of [...this.matches]) {
      const A = this.g.players.get(m.a), B = this.g.players.get(m.b);
      if (!A?.alive || !B?.alive) { this.finish(m, A?.alive ? A.id : B?.alive ? B.id : 0, ev, "Your opponent left the 1v1"); continue; }
      if ((A.x - B.x) ** 2 + (A.y - B.y) ** 2 < ((this.g.radiusFor(A) + this.g.radiusFor(B)) * 0.9) ** 2) {   // contact: whoever is facing the other deals more (0.3..1.3 x), higher tiers hit harder
        A.hp -= CONTACT_DMG * (B.prog.tier + 1) / (A.prog.tier + 1) * facing(B, A); B.hp -= CONTACT_DMG * (A.prog.tier + 1) / (B.prog.tier + 1) * facing(A, B);
      }
      if (A.hp <= 0 || B.hp <= 0) this.finish(m, A.hp > B.hp ? A.id : B.hp > A.hp ? B.id : 0, ev);
      else if (this.g.tick >= m.endTick) this.finish(m, A.hp > B.hp ? A.id : B.hp > A.hp ? B.id : 0, ev, "Time is up");
    }
    return ev;
  }

  private finish(m: Match, winner: number, ev: ArenaEvent[], note = "") {
    this.matches = this.matches.filter(x => x !== m); if (winner) this.wins.set(winner, this.winsOf(winner) + 1);
    for (const id of [m.a, m.b]) {
      const p = this.g.players.get(id); if (!p) continue; const o = m.origin[id]; if (p.alive) { p.x = o.x; p.y = o.y; p.tx = o.x; p.ty = o.y; p.hp = 100; p.invulnUntilTick = this.g.tick + TICK_HZ * 3; }
      ev.push({ to: id, text: (winner === id ? "You won the 1v1!" : winner ? "You lost the 1v1" : "1v1 draw") + (note && winner !== id ? " (" + note + ")" : "") });
    }
  }
  /** call when a player leaves/dies so their invites and matches are cleaned up on the next step */
  forget(id: number) { this.invites = this.invites.filter(i => i.from !== id && i.to !== id); }
}
