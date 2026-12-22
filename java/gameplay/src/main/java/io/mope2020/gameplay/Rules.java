package io.mope2020.gameplay;

import io.mope2020.gameplay.GameData.*;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Predicate;

/** Port of gameplay/src/rules.ts. Constants are reconstructed except where marked SOURCED. */
public final class Rules {
    private Rules() {}
    public enum Relation { PREY, PREDATOR, NEUTRAL }
    public enum BiteKind { NONE, BITE, TAILBITE }
    public static final double TAIL_BITE_XP_LOSS = 0.02;   // SOURCED
    public static final long TAIL_BITE_COOLDOWN_MS = 4000;  // SOURCED (~4 s)
    public static final int MIN_RESPAWN_XP = 15;            // SOURCED (Mouse)
    public static final double KILL_XP_SHARE = 0.8, RESPAWN_XP_KEEP = 0.5;   // guesses
    public static final long UPGRADE_INVINCIBILITY_MS = 3000;                // guess

    public static final class Player {
        public String name; public int tier; public double xp; public List<String> pendingChoices;
        public Player(String name, int tier, double xp, List<String> pendingChoices) { this.name = name; this.tier = tier; this.xp = xp; this.pendingChoices = pendingChoices; }
    }
    public record BiteResult(BiteKind kind, long xpLostByVictim) {}

    /** How `a` (tier) sees `b` (tier). */
    public static Relation relation(int a, int b) {
        if (a == b) return Relation.NEUTRAL;
        Window w = GameData.WINDOWS.get(a);
        if (w.prey() != null && b >= w.prey()[0] && b <= w.prey()[1]) return Relation.PREY;
        if (w.predators() != null && b >= w.predators()[0] && b <= w.predators()[1]) return Relation.PREDATOR;
        return Relation.NEUTRAL;
    }
    public static Integer xpToEvolve(String animal) { Prog p = GameData.PROG_OF.get(GameData.canon(animal)); return p == null ? null : p.xpToEvolve(); }
    public static List<RosterAnimal> choicesFor(String animal) {
        Prog p = GameData.PROG_OF.get(GameData.canon(animal)); List<RosterAnimal> out = new ArrayList<>();
        if (p == null || p.evolvesInto() == null) return out;
        for (String n : p.evolvesInto()) { RosterAnimal a = GameData.BY_NAME.get(GameData.canon(n)); if (a != null && !a.name().equalsIgnoreCase("King Dragon")) out.add(a); }   // only animals in the 2020 roster; King Dragon is earned via the APEX KILLS wheel
        return out;
    }
    public static Player spawnAnimal(String name) {
        RosterAnimal a = GameData.BY_NAME.get(GameData.canon(name)); Prog p = GameData.PROG_OF.get(GameData.canon(name));
        long enter = p != null && p.xpToEnter() != null ? p.xpToEnter() : 0;
        return new Player(name, a.tier(), (double) Math.max(MIN_RESPAWN_XP, enter), null);
    }
    /** Add XP; crossing the evolve threshold opens the upgrade menu. */
    public static Player gainXp(Player p, double amount) {
        p.xp += amount; Integer t = xpToEvolve(p.name);
        if (t != null && p.xp >= t && p.pendingChoices == null) { List<RosterAnimal> c = choicesFor(p.name); if (!c.isEmpty()) p.pendingChoices = c.stream().map(RosterAnimal::name).toList(); }
        return p;
    }
    public static Player chooseUpgrade(Player p, String name) {
        if (p.pendingChoices == null || p.pendingChoices.stream().noneMatch(n -> GameData.canon(n).equals(GameData.canon(name)))) throw new IllegalArgumentException(name + " is not an offered upgrade");
        RosterAnimal a = GameData.BY_NAME.get(GameData.canon(name)); p.name = a.name(); p.tier = a.tier(); p.pendingChoices = null;
        Prog pr = GameData.PROG_OF.get(GameData.canon(name)); p.xp = Math.max(p.xp, pr != null && pr.xpToEnter() != null ? pr.xpToEnter() : 0);
        return p;
    }
    public static BiteResult bite(Player hunter, Player victim, double nowMs, double lastTailBiteMs) {
        Relation rel = relation(hunter.tier, victim.tier);
        if (rel == Relation.PREY) return new BiteResult(BiteKind.BITE, 0);
        if (rel == Relation.PREDATOR) return new BiteResult(nowMs - lastTailBiteMs >= TAIL_BITE_COOLDOWN_MS ? BiteKind.TAILBITE : BiteKind.NONE, 0);
        return new BiteResult(BiteKind.NONE, 0);
    }
    public static BiteResult bite(Player hunter, Player victim, double nowMs) { return bite(hunter, victim, nowMs, Double.NEGATIVE_INFINITY); }
    public static long killReward(Player victim) { return (long) Math.floor(victim.xp * KILL_XP_SHARE); }
    public static long tailBiteXp(Player predator) { return (long) Math.floor(predator.xp * TAIL_BITE_XP_LOSS); }
    public static Player respawn(Player dead) { return respawnWithXp(Math.floor(dead.xp * RESPAWN_XP_KEEP), "Mouse", n -> true); }
    public static Player respawnWithXp(double keptXp, String starter, Predicate<String> allow) {
        double kept = Math.max(MIN_RESPAWN_XP, keptXp); RosterAnimal best = GameData.BY_NAME.get(GameData.canon(starter));
        for (RosterAnimal a : GameData.ROSTER) {
            if (a.aiCreature() || a.tier() == null || !allow.test(a.name())) continue;
            Prog p = GameData.PROG_OF.get(GameData.canon(a.name())); Integer e = p == null ? null : p.xpToEnter();
            if (e != null && e <= kept && a.tier() > best.tier()) best = a;
        }
        return new Player(best.name(), best.tier(), kept, null);
    }

    /** Dragon fire milestones (shared/data/dragon-milestones.json): level reached, value (fireballs / fire sets), label, next XP (null at max). */
    public record DragonBuff(String stat, int level, int value, String label, Double next) {}
    private static final com.fasterxml.jackson.databind.JsonNode MILESTONES = io.mope2020.common.Repo.read("shared/data/dragon-milestones.json");
    public static DragonBuff dragonBuff(String animal, double xp) {
        com.fasterxml.jackson.databind.JsonNode m = null; for (var it = MILESTONES.fields(); it.hasNext();) { var e = it.next(); if (!e.getKey().startsWith("_") && GameData.canon(e.getKey()).equals(GameData.canon(animal))) m = e.getValue(); }
        if (m == null) return null;
        var lv = m.get("levels"); int level = 0; for (int i = 0; i < lv.size(); i++) if (xp >= lv.get(i).get("xp").asDouble()) level = i;
        return new DragonBuff(m.get("stat").asText(), level, lv.get(level).get("value").asInt(), lv.get(level).has("label") ? lv.get(level).get("label").asText() : null, level + 1 < lv.size() ? lv.get(level + 1).get("xp").asDouble() : null);
    }

    /** Tier 15 (3.5M XP) / tier 16 (7.5M XP) ability buffs (shared/data/ability-milestones-2020.json). */
    public record AbilityBuff(int tier, String label, String ability, boolean implemented, String text, com.fasterxml.jackson.databind.JsonNode effects, boolean pendingSpec, double xp, boolean active) {}
    private static final com.fasterxml.jackson.databind.JsonNode AM = io.mope2020.common.Repo.read("shared/data/ability-milestones-2020.json");
    public static AbilityBuff abilityBuff(String animal, double xp) {
        com.fasterxml.jackson.databind.JsonNode m = null; for (var it = AM.get("animals").fields(); it.hasNext();) { var e = it.next(); if (GameData.canon(e.getKey()).equals(GameData.canon(animal))) m = e.getValue(); }
        if (m == null) return null; int tier = m.get("tier").asInt(); double need = AM.get("tiers").get(String.valueOf(tier)).get("xp").asDouble();
        return new AbilityBuff(tier, m.get("label").isNull() ? null : m.get("label").asText(), m.get("ability").isNull() ? null : m.get("ability").asText(), m.get("implemented").asBoolean(), m.get("text").asText(), m.get("effects"), m.path("pendingSpec").asBoolean(false), need, xp >= need);
    }
    /** XP steps at which an animal gets a buff (sandbox upgrading): Black/King Dragon fire levels, or its tier 15/16 ability milestone. */
    public record LadderStep(double xp, String label, String kind) {}
    public static java.util.List<LadderStep> ladder(String animal) {
        java.util.List<LadderStep> out = new java.util.ArrayList<>(); String c = GameData.canon(animal);
        for (var it = MILESTONES.fields(); it.hasNext();) { var e = it.next(); if (e.getKey().startsWith("_") || !GameData.canon(e.getKey()).equals(c)) continue;
            for (var l : e.getValue().get("levels")) if (l.get("xp").asDouble() > 0) out.add(new LadderStep(l.get("xp").asDouble(), l.has("label") ? l.get("label").asText() : e.getValue().get("stat").asText() + " " + l.get("value").asInt(), "dragon-fire")); return out; }
        for (var it = AM.get("animals").fields(); it.hasNext();) { var e = it.next(); if (!GameData.canon(e.getKey()).equals(c)) continue; var m = e.getValue(); int tier = m.get("tier").asInt();
            out.add(new LadderStep(AM.get("tiers").get(String.valueOf(tier)).get("xp").asDouble(), m.get("label").isNull() ? "tier " + tier + " buff" : m.get("label").asText(), "ability")); }
        return out;
    }
    private static final java.util.Map<String, String> SKIN_ANIMAL = new java.util.HashMap<>();
    static { for (var k : io.mope2020.common.Repo.read("shared/data/store.json").get("skins")) if (k.hasNonNull("animal2020")) SKIN_ANIMAL.put(k.get("id").asText(), k.get("animal2020").asText()); }
    /** Milestone buff of the animal a shop skin dresses (same as the plain animal's: skins are cosmetic). */
    public static AbilityBuff skinBuff(String skinId, double xp) { String a = SKIN_ANIMAL.get(skinId); return a == null ? null : abilityBuff(a, xp); }
    public static int skinCount() { return SKIN_ANIMAL.size(); }
    public static java.util.Set<String> skinIds() { return SKIN_ANIMAL.keySet(); }
    public static String skinAnimal(String id) { return SKIN_ANIMAL.get(id); }
}
