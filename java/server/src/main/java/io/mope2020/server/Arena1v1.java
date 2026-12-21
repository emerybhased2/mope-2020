package io.mope2020.server;

import io.mope2020.world.Biome;
import java.util.*;

/** 1v1 duels on top of the shared engine (port of server/src/arena1v1.ts): request -> invite (15 s) -> accept moves both to an arena spot on the land with full HP and
 *  untouchable by others -> contact damage (facing matters) until one is at 0 HP or 60 s pass -> both return with full HP; the winner's win counter rises. */
public final class Arena1v1 {
    public static final int INVITE_TICKS = 15 * Game.TICK_HZ, MATCH_TICKS = 60 * Game.TICK_HZ; public static final double CONTACT_DMG = 0.5;
    public static final class Invite { public int id, from, to; public long expiresTick; }
    public static final class Match { public int a, b; public long endTick; public Map<Integer, double[]> origin = new HashMap<>(); }
    public record Event(int to, String text) {}
    public final List<Invite> invites = new ArrayList<>(); public final List<Match> matches = new ArrayList<>(); private final Map<Integer, Integer> wins = new HashMap<>(); private int seq = 0; private final Game g;
    public Arena1v1(Game g) { this.g = g; }

    public int winsOf(int id) { return wins.getOrDefault(id, 0); }
    public Match matchOf(int id) { for (Match m : matches) if (m.a == id || m.b == id) return m; return null; }
    public boolean canChallenge(int id) { Entity e = g.players.get(id); if (e == null || !e.alive || matchOf(id) != null) return false; for (Invite i : invites) if (i.from == id) return false; return true; }
    public List<Invite> invitesFor(int id) { List<Invite> r = new ArrayList<>(); for (Invite i : invites) if (i.to == id) r.add(i); return r; }
    public double secondsLeft(Invite i) { return Math.max(0, (i.expiresTick - g.tick) / (double) Game.TICK_HZ); }
    /** 0.3..1.3: how directly `from` (heading in degrees) points at `to` */
    public static double facing(Entity from, Entity to) { return 0.3 + (1 + Math.cos(Math.atan2(to.y - from.y, to.x - from.x) - from.angle * Math.PI / 180)) / 2; }

    public List<Event> request(int from) {
        Entity a = g.players.get(from); List<Event> ev = new ArrayList<>(); if (a == null || !a.alive) return ev;
        if (!canChallenge(from)) { ev.add(new Event(from, "You already have a 1v1 pending or running")); return ev; }
        double R2 = g.gameplay.viewRadius * g.gameplay.viewRadius, bestD = 0; Entity best = null;
        for (Entity p : g.players.values()) {
            if (p.id == from || !p.alive || matchOf(p.id) != null || invites.stream().anyMatch(i -> i.to == p.id)) continue;
            double d = Math.pow(p.x - a.x, 2) + Math.pow(p.y - a.y, 2); if (d <= R2 && (best == null || d < bestD)) { best = p; bestD = d; }
        }
        if (best == null) { ev.add(new Event(from, "Nobody close enough to challenge")); return ev; }
        Invite i = new Invite(); i.id = (seq = seq % 250 + 1); i.from = from; i.to = best.id; i.expiresTick = g.tick + INVITE_TICKS; invites.add(i);
        ev.add(new Event(from, "1v1 invite sent to " + best.name)); ev.add(new Event(best.id, a.name + " challenges you to a 1v1")); return ev;
    }

    public List<Event> reply(int to, int reqId, String action) {
        List<Event> ev = new ArrayList<>(); Invite inv = null; for (Invite v : invites) if (v.id == reqId && v.to == to) { inv = v; break; } if (inv == null) return ev; invites.remove(inv);
        Entity A = g.players.get(inv.from), B = g.players.get(inv.to);
        if (!action.equals("accept")) { if (action.equals("reject") && A != null) ev.add(new Event(inv.from, (B != null ? B.name : "The player") + " declined your 1v1")); return ev; }
        if (A == null || B == null || !A.alive || !B.alive || matchOf(inv.from) != null || matchOf(inv.to) != null) { ev.add(new Event(to, "That 1v1 is no longer available")); return ev; }
        var land = g.world.biomes().stream().filter(b -> b.biome() == Biome.LAND).findFirst().orElse(g.world.biomes().get(0)); double cx = land.x(), cy = land.y();
        Match m = new Match(); m.a = A.id; m.b = B.id; m.endTick = g.tick + MATCH_TICKS; m.origin.put(A.id, new double[] { A.x, A.y }); m.origin.put(B.id, new double[] { B.x, B.y }); matches.add(m);
        final int ai = A.id, bi = B.id; invites.removeIf(v -> v.from == ai || v.from == bi || v.to == ai || v.to == bi);
        Entity[] ps = { A, B }; double[] dx = { -250, 250 };
        for (int k = 0; k < 2; k++) { Entity p = ps[k]; p.x = cx + dx[k]; p.y = cy; p.tx = p.x; p.ty = p.y; p.hp = 100; p.invulnUntilTick = m.endTick + Game.TICK_HZ * 5L; }
        ev.add(new Event(A.id, "1v1 vs " + B.name + " - FIGHT!")); ev.add(new Event(B.id, "1v1 vs " + A.name + " - FIGHT!")); return ev;
    }

    public List<Event> step() {
        List<Event> ev = new ArrayList<>();
        invites.removeIf(i -> { Entity f = g.players.get(i.from), t = g.players.get(i.to); return i.expiresTick <= g.tick || f == null || t == null || !f.alive || !t.alive; });
        for (Match m : new ArrayList<>(matches)) {
            Entity A = g.players.get(m.a), B = g.players.get(m.b);
            if (A == null || B == null || !A.alive || !B.alive) { finish(m, A != null && A.alive ? A.id : B != null && B.alive ? B.id : 0, ev, "Your opponent left the 1v1"); continue; }
            double rr = (g.radiusFor(A) + g.radiusFor(B)) * 0.9;
            if (Math.pow(A.x - B.x, 2) + Math.pow(A.y - B.y, 2) < rr * rr) {
                A.hp -= CONTACT_DMG * (B.prog.tier + 1) / (A.prog.tier + 1) * facing(B, A); B.hp -= CONTACT_DMG * (A.prog.tier + 1) / (B.prog.tier + 1) * facing(A, B);
            }
            int w = A.hp > B.hp ? A.id : B.hp > A.hp ? B.id : 0;
            if (A.hp <= 0 || B.hp <= 0) finish(m, w, ev, ""); else if (g.tick >= m.endTick) finish(m, w, ev, "Time is up");
        }
        return ev;
    }

    private void finish(Match m, int winner, List<Event> ev, String note) {
        matches.remove(m); if (winner != 0) wins.merge(winner, 1, Integer::sum);
        for (int id : new int[] { m.a, m.b }) {
            Entity p = g.players.get(id); if (p == null) continue; double[] o = m.origin.get(id);
            if (p.alive) { p.x = o[0]; p.y = o[1]; p.tx = o[0]; p.ty = o[1]; p.hp = 100; p.invulnUntilTick = g.tick + Game.TICK_HZ * 3L; }
            ev.add(new Event(id, (winner == id ? "You won the 1v1!" : winner != 0 ? "You lost the 1v1" : "1v1 draw") + (!note.isEmpty() && winner != id ? " (" + note + ")" : "")));
        }
    }
    public void forget(int id) { invites.removeIf(i -> i.from == id || i.to == id); }
}
