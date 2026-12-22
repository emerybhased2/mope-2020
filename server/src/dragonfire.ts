/** Dragon fire attacks. Black Dragon "Multi Fireballs" (W: a fan of dragonBuff().value fireballs, 3 s cooldown) and King Dragon "Firestream"
 *  (hold W: a continuous stream; fireSets = how many streams trail behind each other). Hits set the victim on fire (burn damage over time);
 *  the kill is credited to the dragon (XP, kills, APEX wheel). Numbers (speeds, ranges, damage) are reconstructed, not sourced. */
import { canon } from "../../gameplay/src/data.js";
import { abilityBuff, dragonBuff, killReward, respawn } from "../../gameplay/src/rules.js";
import type { Game, Entity } from "./game.js";
const TICK_HZ = 25;   // = game.ts TICK_HZ (not imported: game.ts imports this file)

export interface Projectile { id: number; kind: "ball" | "stream"; x: number; y: number; vx: number; vy: number; rad: number; owner: number; ttl: number; angle: number; species: number }
export const FIRE = {
  ballSpeed: 40, ballRange: 1000, ballRad: 38, ballDamage: 26, cooldownTicks: 3 * TICK_HZ, fanStepDeg: 11,
  streamSpeed: 30, streamTtl: 11, streamRad: 30, streamDamage: 3, streamEnergyCost: 4, streamRegen: 1, streamSetGap: 75,
  burnTicks: 3 * TICK_HZ, burnDamagePerTick: 0.25, regenPerTick: 0.04,
} as const;

export class DragonFire {
  projectiles = new Map<number, Projectile>(); private next = 1;
  constructor(private g: Game) {}
  private spawn(p: Omit<Projectile, "id">) { const id = 2_000_000_000 + this.next++; this.projectiles.set(id, { id, ...p }); }
  /** c2s 20 (W): called from Game.abilityInput for every animal; only dragons react. */
  input(e: Entity, slot: number, pressed: boolean) {
    if (slot !== 1) return; const n = canon(e.prog.name);
    if (n === "king dragon") { e.firing = pressed; return; }
    if ((n !== "black dragon" && n !== "dragon") || !pressed || (e.fireReadyTick ?? 0) > this.g.tick) return;
    e.fireReadyTick = this.g.tick + FIRE.cooldownTicks;
    if (n === "dragon") return this.dragonFireball(e);
    const count = dragonBuff(e.prog.name, e.prog.xp)?.value ?? 2, base = e.angle, r = this.g.radiusFor(e);
    for (let i = 0; i < count; i++) {
      const a = (base + (i - (count - 1) / 2) * FIRE.fanStepDeg) * Math.PI / 180;
      this.spawn({ kind: "ball", x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, vx: Math.cos(a) * FIRE.ballSpeed, vy: Math.sin(a) * FIRE.ballSpeed, rad: FIRE.ballRad, owner: e.id, ttl: Math.round(FIRE.ballRange / FIRE.ballSpeed), angle: a * 180 / Math.PI, species: 0 });
    }
  }
  /** Dragon (tier 15): one fireball; at 3.5M XP two more are sprayed across a tiny area around it (milestone effects.extraFireballs / sprayRadiusPx). */
  private dragonFireball(e: Entity) {
    const b = abilityBuff(e.prog.name, e.prog.xp), fx = b?.active && b.implemented ? b.effects as { extraFireballs: number; sprayRadiusPx: number } : null, r = this.g.radiusFor(e);
    const shoot = (angleDeg: number, dx: number, dy: number) => { const a = angleDeg * Math.PI / 180; this.spawn({ kind: "ball", x: e.x + Math.cos(a) * r + dx, y: e.y + Math.sin(a) * r + dy, vx: Math.cos(a) * FIRE.ballSpeed, vy: Math.sin(a) * FIRE.ballSpeed, rad: FIRE.ballRad, owner: e.id, ttl: Math.round(FIRE.ballRange / FIRE.ballSpeed), angle: angleDeg, species: 0 }); };
    shoot(e.angle, 0, 0);
    for (let i = 0; i < (fx?.extraFireballs ?? 0); i++) {       // deterministic small fan beside the original: alternate sides, growing offset, inside the spray radius
      const side = i % 2 === 0 ? 1 : -1, k = Math.floor(i / 2) + 1, off = Math.min(fx!.sprayRadiusPx, 28 * k) * side, a = e.angle * Math.PI / 180;
      shoot(e.angle + side * 3 * k, -Math.sin(a) * off, Math.cos(a) * off);
    }
  }
  private ignite(victim: Entity, owner: number) { victim.burnUntil = this.g.tick + FIRE.burnTicks; victim.burnOwner = owner; }
  private hurt(victim: Entity, owner: Entity, dmg: number, ignite = true) {
    victim.hp -= dmg; if (ignite) this.ignite(victim, owner.id);
    if (victim.hp > 0) return;
    const g = this.g; victim.hp = 0; g.award(owner, killReward(victim.prog)); owner.kills++; g.apexKill(owner, victim);
    victim.alive = false; victim.deathReason = 1; victim.keptXp = respawn(victim.prog).xp; g.pushEvent({ type: "killed", killer: owner.id, victim: victim.id });
  }
  step(live: Entity[]) {
    const g = this.g, byId = new Map(live.map(p => [p.id, p]));
    for (const e of live) {                                         // King Dragon stream: spawn this tick's particles
      if (canon(e.prog.name) === "king dragon") {
        e.fireEnergy ??= 100;
        if (e.firing && e.fireEnergy > 0) {
          e.fireEnergy -= FIRE.streamEnergyCost; const sets = dragonBuff(e.prog.name, e.prog.xp)?.value ?? 1, a = e.angle * Math.PI / 180, r = g.radiusFor(e);
          for (let k = 0; k < sets; k++) { const back = k * FIRE.streamSetGap; this.spawn({ kind: "stream", x: e.x + Math.cos(a) * (r - back), y: e.y + Math.sin(a) * (r - back), vx: Math.cos(a) * FIRE.streamSpeed, vy: Math.sin(a) * FIRE.streamSpeed, rad: FIRE.streamRad, owner: e.id, ttl: FIRE.streamTtl, angle: e.angle, species: 0 }); }
        } else e.fireEnergy = Math.min(100, e.fireEnergy + FIRE.streamRegen);
      }
      if (!e.alive) continue;
    }
    for (const p of [...this.projectiles.values()]) {
      p.x += p.vx; p.y += p.vy; p.ttl--;
      const owner = byId.get(p.owner); let dead = p.ttl <= 0 || !owner || p.x < 0 || p.y < 0 || p.x > g.world.config.width || p.y > g.world.config.height;
      if (!dead && owner) for (const v of live) {
        if (v.id === p.owner || !v.alive || v.god || g.rules.invulnerable || g.rules.peaceful || v.invulnUntilTick > g.tick) continue;
        if (["black dragon", "king dragon", "dragon"].includes(canon(v.prog.name))) continue;   // dragons are fire-proof
        if ((v.x - p.x) ** 2 + (v.y - p.y) ** 2 > (p.rad + g.radiusFor(v) * 0.9) ** 2) continue;
        this.hurt(v, owner, p.kind === "ball" ? FIRE.ballDamage : FIRE.streamDamage); if (p.kind === "ball") { dead = true; break; }
      }
      if (dead) this.projectiles.delete(p.id);
    }
    for (const v of live) {                                         // burning: damage over time (no regeneration is added here; base health rules are untouched)
      if (!v.alive) continue;
      if ((v.burnUntil ?? 0) > g.tick) { const o = byId.get(v.burnOwner ?? -1); if (o && o.alive) this.hurt(v, o, FIRE.burnDamagePerTick, false); else v.hp -= FIRE.burnDamagePerTick; if (v.hp <= 0 && v.alive) { v.hp = 0; v.alive = false; v.deathReason = 1; v.keptXp = respawn(v.prog).xp; g.pushEvent({ type: "killed", killer: 0, victim: v.id }); } }
    }
  }
  /** a player's entry leaves (death/leave): drop their fire */
  forget(id: number) { for (const p of [...this.projectiles.values()]) if (p.owner === id) this.projectiles.delete(p.id); }
}
