package io.mope2020.server;

import io.mope2020.food.FoodData;
import io.mope2020.food.FoodData.FoodType;
import io.mope2020.food.Foods;
import io.mope2020.food.Foods.FoodItem;
import io.mope2020.gameplay.GameData;
import io.mope2020.gameplay.GameData.RosterAnimal;
import io.mope2020.gameplay.Rules;
import io.mope2020.server.Wire.*;
import java.util.*;

/** Per-connection replication state + packet building (port of server/src/session.ts). */
public final class Session {
    public static final double VIEW_HYSTERESIS = 1.15;
    public final int id;
    /** set when the client authenticated with an account token (opcode 250) */
    public volatile String accountId, accountNick;
    /** a life is in progress and not yet reported */
    public boolean lifeOpen; public long lastChat, rateStart; public int rateCount;
    /** equipped skins by animal name (from the account) and what this connection was last told about each entity */
    public volatile Map<String, String> skins = Map.of(); public final Map<Integer, String> skinSent = new HashMap<>();
    public Set<Integer> known = new LinkedHashSet<>(); public String lastAnimal = ""; public boolean menuOpen; public int lastRank;
    public Session(int id) { this.id = id; }
    public void reset() { known.clear(); skinSent.clear(); lastAnimal = ""; menuOpen = false; }

    private static boolean usingAb(Entity o) {
        if (o == null || o.ab == null || !o.prog.name.equals(o.abAnimal)) return false;
        for (Abilities.State s : o.ab) if (s.active) return true; return false;
    }
    public record Lists(List<Integer> predators, List<Integer> prey) {}
    public static Lists animalLists(int tier) {
        List<Integer> pred = new ArrayList<>(), prey = new ArrayList<>();
        for (RosterAnimal a : GameData.ROSTER) {
            if (a.aiCreature() || a.tier() == null || !Game.clientCompatible(a.name())) continue;
            Rules.Relation r = Rules.relation(tier, a.tier()); int id = Game.clientAnimalId(a.name());
            if (r == Rules.Relation.PREY) prey.add(id); else if (r == Rules.Relation.PREDATOR) pred.add(id);
        }
        return new Lists(pred, prey);
    }
    public static byte[] animalChangedPacket(Entity e, boolean downgraded) {
        Lists l = animalLists(e.prog.tier); var p = GameData.PROG_OF.get(GameData.canon(e.prog.name)); List<Integer> edible = new ArrayList<>();
        for (FoodType f : FoodData.FOOD) if (Foods.canEat(f.eaterTiers(), e.prog.tier) && Wire.FOOD_OTYPE.containsKey(f.key())) edible.add(Wire.FOOD_OTYPE.get(f.key()));
        Integer type = Game.clientAnimalId(e.prog.name);
        return Wire.encodeAnimalChanged(type != null ? type : 1, downgraded, e.id, p != null && p.xpToEvolve() != null ? p.xpToEvolve() : 0, l.predators(), l.prey(), l.predators(), edible);
    }
    public static byte[] animalChangedPacket(Entity e) { return animalChangedPacket(e, false); }
    private static int xpPct(Entity e) {
        var p = GameData.PROG_OF.get(GameData.canon(e.prog.name)); int lo = p != null && p.xpToEnter() != null ? p.xpToEnter() : 0; Integer hi = p == null ? null : p.xpToEvolve();
        return hi == null || hi == 0 ? 100 : (int) Math.max(0, Math.min(100, Math.floor((e.prog.xp - lo) / (hi - lo) * 100 + 0.5)));
    }
    /** upgrade-menu button colour = the "variant" byte the 2018 client reads as biomeNum: 0 green (land), 1 blue (ocean), 2 grey (arctic). */
    public static int menuBiome(String name) { RosterAnimal a = GameData.BY_NAME.get(GameData.canon(name)); String b = a == null ? null : a.biome(); return "ocean".equals(b) ? 1 : "arctic".equals(b) ? 2 : 0; }

    public static final int AI_ID_BASE = 1_000_000_000;

    /** Build this tick's packets for one connection (world update first, then any event packets). */
    public static List<byte[]> buildTick(Game game, Entity e, Session s) {
        List<byte[]> out = new ArrayList<>(); final double R = game.gameplay.viewRadius;
        if (e.alive && !s.lastAnimal.equals(e.prog.name)) { out.add(animalChangedPacket(e)); s.lastAnimal = e.prog.name; }
        if (e.alive && e.prog.pendingChoices != null && !s.menuOpen) {
            List<Choice> ch = new ArrayList<>(); for (String n : e.prog.pendingChoices) if (Game.clientCompatible(n)) ch.add(new Choice(Game.clientAnimalId(n), menuBiome(n)));
            if (!ch.isEmpty()) { out.add(Wire.encodeUpgradeMenu(0, 15, ch)); s.menuOpen = true; }
        }
        if (s.menuOpen && e.prog.pendingChoices == null) { out.add(Wire.encodeUpgradeMenu(5, 0, List.of())); s.menuOpen = false; }

        List<NewObj> added = new ArrayList<>(); List<UpdObj> updated = new ArrayList<>(); Set<Integer> visible = new LinkedHashSet<>();
        // already-known objects leave at 1.15R: no flicker at the edge
        java.util.function.BiPredicate<double[], Integer> near = (p, id) -> { double rr = (s.known.contains(id) ? R * VIEW_HYSTERESIS : R) + p[2]; return Math.pow(p[0] - e.x, 2) + Math.pow(p[1] - e.y, 2) <= rr * rr; };
        for (Game.StaticObj o : game.statics) {
            boolean big = o.rect != null; if (!big && !near.test(new double[] { o.x, o.y, o.rad }, o.id)) continue;
            visible.add(o.id); if (!s.known.contains(o.id)) added.add(new NewObj(o.id, o.otype, o.x, o.y, o.rad, 0, o.rect, null, o.riverSpec));
        }
        for (FoodItem f : game.foodNear(e.x, e.y, R * VIEW_HYSTERESIS)) {
            if (!s.known.contains(f.id()) && !near.test(new double[] { f.x(), f.y(), 0 }, -1)) continue;
            Integer ot = Wire.FOOD_OTYPE.get(f.type()); if (ot == null) continue; visible.add(f.id()); if (!s.known.contains(f.id())) added.add(new NewObj(f.id(), ot, f.x(), f.y(), 12));
        }
        for (Entity p : game.players.values()) if (p.alive && (p.id == e.id || near.test(new double[] { p.x, p.y, 0 }, p.id))) {
            Integer t = Game.clientAnimalId(p.prog.name); animalObj(game, e, s, added, updated, visible, p.id, p.name, t != null ? t : 1, p.x, p.y, game.radiusFor(p), p.hp, p.god, p.angle);
        }
        for (var c : game.ai) if (near.test(new double[] { c.x, c.y, 0 }, AI_ID_BASE + c.id)) {
            Integer t = Game.AI_CLIENT_ID.get(c.type); if (t == null) continue; animalObj(game, e, s, added, updated, visible, AI_ID_BASE + c.id, "", t != null ? t : 45, c.x, c.y, Game.radiusOf(2), 100, false, c.angle * 180 / Math.PI);
        }
        List<Removed> removed = new ArrayList<>(); for (int id : s.known) if (!visible.contains(id)) removed.add(new Removed(id, 0));
        s.known = visible;
        Hud hud = e.alive ? new Hud(100, Math.floor(e.prog.xp), xpPct(e), game.abilityHud(e)) : null;
        out.add(0, Wire.encodeWorldUpdate(new WorldUpdate(e.x, e.y, 1, hud, added, updated, removed)));
        return out;
    }
    private static void animalObj(Game game, Entity e, Session s, List<NewObj> added, List<UpdObj> updated, Set<Integer> visible, int id, String name, int type, double x, double y, double rad, double hp, boolean god, double angle) {
        visible.add(id);
        if (!s.known.contains(id)) { added.add(new NewObj(id, Wire.OT_ANIMAL, x, y, rad, 0, null, new AnimalNew(type, name), 0)); return; }
        Set<String> flags = new HashSet<>();
        if (god || (id == e.id && e.invulnUntilTick > game.tick)) flags.add("invincible");
        if (usingAb(game.players.get(id))) flags.add("usingAbility");
        int hpPct = hp < 100 ? (int) Math.max(0, Math.floor(hp + 0.5)) : -1;
        updated.add(new UpdObj(id, x, y, rad, hpPct, false, new AnimalUpd(name, angle, 0, flags, type)));
    }
    public static List<byte[]> broadcastInfo(Game game) {
        List<Entity> live = new ArrayList<>(); for (Entity p : game.players.values()) if (p.alive) live.add(p);
        live.sort((a, b) -> Double.compare(b.prog.xp, a.prog.xp));   // stable, like Array.sort
        int humans = 0; for (Entity p : game.players.values()) if (p.bot == null) humans++;
        List<Row> rows = new ArrayList<>(); for (int i = 0; i < Math.min(10, live.size()); i++) rows.add(new Row(i + 1, live.get(i).name, (long) Math.floor(live.get(i).prog.xp)));
        return List.of(Wire.encodePlayerCount(humans), Wire.encodeLeaderboard(0, rows));
    }
}
