package io.mope2020.server;

import io.mope2020.gameplay.GameData;
import io.mope2020.gameplay.Rules;
import java.util.*;

/** Port of server/src/dragonfire.ts: Black Dragon "Multi Fireballs" (W), Dragon fireball (+2 sprayed at 3.5M XP), King Dragon "Firestream" (hold W, fireSets trailing). Numbers are reconstructed. */
public final class DragonFire {
    public static final class Projectile { public final long id; public final boolean ball; public double x, y; public final double vx, vy, rad, angle; public final int owner; public int ttl; public final int species = 0;
        Projectile(long id, boolean ball, double x, double y, double vx, double vy, double rad, int owner, int ttl, double angle) { this.id = id; this.ball = ball; this.x = x; this.y = y; this.vx = vx; this.vy = vy; this.rad = rad; this.owner = owner; this.ttl = ttl; this.angle = angle; } }
    static final double BALL_SPEED = 40, BALL_RANGE = 1000, BALL_RAD = 38, BALL_DAMAGE = 26, FAN_STEP = 11, STREAM_SPEED = 30, STREAM_RAD = 30, STREAM_DAMAGE = 3, STREAM_COST = 4, STREAM_REGEN = 1, STREAM_SET_GAP = 75, BURN_DMG = 0.25, REGEN = 0.04;
    static final int COOLDOWN = 3 * Game.TICK_HZ, STREAM_TTL = 11, BURN_TICKS = 3 * Game.TICK_HZ;
    public final Map<Long, Projectile> projectiles = new LinkedHashMap<>(); private long next = 1; private final Game g;
    DragonFire(Game g) { this.g = g; }
    private void spawn(boolean ball, double x, double y, double a, double speed, double rad, int owner, int ttl, double angleDeg) { long id = 2_000_000_000L + next++; projectiles.put(id, new Projectile(id, ball, x, y, Math.cos(a) * speed, Math.sin(a) * speed, rad, owner, ttl, angleDeg)); }
    private static String c(String n) { return GameData.canon(n); }
    void input(Entity e, int slot, boolean pressed) {
        if (slot != 1) return; String n = c(e.prog.name);
        if (n.equals("king dragon")) { e.firing = pressed; return; }
        if ((!n.equals("black dragon") && !n.equals("dragon")) || !pressed || e.fireReadyTick > g.tick) return;
        e.fireReadyTick = g.tick + COOLDOWN; double r = g.radiusFor(e);
        if (n.equals("dragon")) {
            var b = Rules.abilityBuff(e.prog.name, e.prog.xp); int extra = b != null && b.active() && b.implemented() ? b.effects().path("extraFireballs").asInt(0) : 0; double spray = b != null ? b.effects().path("sprayRadiusPx").asDouble(0) : 0;
            shoot(e, e.angle, 0, 0, r);
            for (int i = 0; i < extra; i++) { int side = i % 2 == 0 ? 1 : -1, k = i / 2 + 1; double off = Math.min(spray, 28 * k) * side, a = Math.toRadians(e.angle); shoot(e, e.angle + side * 3 * k, -Math.sin(a) * off, Math.cos(a) * off, r); }
            return;
        }
        var db = Rules.dragonBuff(e.prog.name, e.prog.xp); int count = db != null ? db.value() : 2;
        for (int i = 0; i < count; i++) shoot(e, e.angle + (i - (count - 1) / 2.0) * FAN_STEP, 0, 0, r);
    }
    private void shoot(Entity e, double angleDeg, double dx, double dy, double r) { double a = Math.toRadians(angleDeg); spawn(true, e.x + Math.cos(a) * r + dx, e.y + Math.sin(a) * r + dy, a, BALL_SPEED, BALL_RAD, e.id, (int) Math.round(BALL_RANGE / BALL_SPEED), angleDeg); }
    private void hurt(Entity v, Entity owner, double dmg, boolean ignite) {
        v.hp -= dmg; if (ignite) { v.burnUntil = g.tick + BURN_TICKS; v.burnOwner = owner.id; }
        if (v.hp > 0) return;
        v.hp = 0; g.award(owner, Rules.killReward(v.prog), false); owner.kills++; g.apexKillPublic(owner, v);
        v.alive = false; v.deathReason = 1; v.keptXp = Rules.respawn(v.prog).xp; g.pushEvent(new Game.Killed(owner.id, v.id));
    }
    void step(List<Entity> live) {
        Map<Integer, Entity> byId = new HashMap<>(); for (Entity p : live) byId.put(p.id, p);
        for (Entity e : live) if (c(e.prog.name).equals("king dragon")) {
            if (e.fireEnergy < 0) e.fireEnergy = 100;
            if (e.firing && e.fireEnergy > 0) {
                e.fireEnergy -= STREAM_COST; var db = Rules.dragonBuff(e.prog.name, e.prog.xp); int sets = db != null ? db.value() : 1; double a = Math.toRadians(e.angle), r = g.radiusFor(e);
                for (int k = 0; k < sets; k++) { double back = k * STREAM_SET_GAP; spawn(false, e.x + Math.cos(a) * (r - back), e.y + Math.sin(a) * (r - back), a, STREAM_SPEED, STREAM_RAD, e.id, STREAM_TTL, e.angle); }
            } else e.fireEnergy = Math.min(100, e.fireEnergy + STREAM_REGEN);
        }
        double W = g.world.config().width(), H = g.world.config().height();
        for (Projectile p : new ArrayList<>(projectiles.values())) {
            p.x += p.vx; p.y += p.vy; p.ttl--; Entity owner = byId.get(p.owner); boolean dead = p.ttl <= 0 || owner == null || p.x < 0 || p.y < 0 || p.x > W || p.y > H;
            if (!dead) for (Entity v : live) {
                if (v.id == p.owner || !v.alive || v.god || g.rules.invulnerable || g.rules.peaceful || v.invulnUntilTick > g.tick) continue;
                String vn = c(v.prog.name); if (vn.equals("black dragon") || vn.equals("king dragon") || vn.equals("dragon")) continue;
                double rr = p.rad + g.radiusFor(v) * 0.9; if ((v.x - p.x) * (v.x - p.x) + (v.y - p.y) * (v.y - p.y) > rr * rr) continue;
                hurt(v, owner, p.ball ? BALL_DAMAGE : STREAM_DAMAGE, true); if (p.ball) { dead = true; break; }
            }
            if (dead) projectiles.remove(p.id);
        }
        for (Entity v : live) {
            if (!v.alive) continue;
            if (v.burnUntil > g.tick) { Entity o = byId.get(v.burnOwner); if (o != null && o.alive) hurt(v, o, BURN_DMG, false); else v.hp -= BURN_DMG; if (v.hp <= 0 && v.alive) { v.hp = 0; v.alive = false; v.deathReason = 1; v.keptXp = Rules.respawn(v.prog).xp; g.pushEvent(new Game.Killed(0, v.id)); } }
        }
    }
}
