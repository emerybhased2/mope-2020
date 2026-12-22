package io.mope2020.server;

import static org.junit.jupiter.api.Assertions.*;

import io.mope2020.world.WorldConfig;
import org.junit.jupiter.api.Test;

/** Same checks as the TypeScript test "Black Dragon APEX KILLS wheel": kills fill slots, a full wheel makes a King Dragon (client id 100). */
class ApexKillsTest {
    @Test void wheelEvolvesToKingDragon() {
        Game g = new Game(WorldConfig.original(4)); Entity e = g.join("drago", false); g.play(e.id, "drago");
        g.apexRecord(e, 14); assertNull(e.apex, "only a Black Dragon counts kills");
        e.prog.name = "Black Dragon"; e.prog.tier = 17;
        g.apexRecord(e, 14); g.apexRecord(e, 14); g.apexRecord(e, 999);
        assertEquals(2, Game.apexCounts(e)[7]); assertEquals("Black Dragon", e.prog.name);
        for (int id : Game.APEX_WHEEL) g.apexRecord(e, id);
        assertEquals("King Dragon", e.prog.name); assertEquals(Game.KING_DRAGON_ID, Game.clientAnimalId("King Dragon")); assertFalse(Game.clientCompatible("King Dragon"));
    }
    @Test void dragonMilestones() {
        double[] xs = { 10e6, 20e6, 30e6, 40e6, 50e6, 60e6, 999e6 }; int[] want = { 2, 3, 5, 7, 9, 11, 11 };
        for (int i = 0; i < xs.length; i++) assertEquals(want[i], io.mope2020.gameplay.Rules.dragonBuff("Black Dragon", xs[i]).value(), "xp " + xs[i]);
        assertEquals("MULTI FIRE", io.mope2020.gameplay.Rules.dragonBuff("Black Dragon", 30e6).label()); assertNull(io.mope2020.gameplay.Rules.dragonBuff("Black Dragon", 60e6).next());
        assertEquals(1, io.mope2020.gameplay.Rules.dragonBuff("King Dragon", 10e6).value()); assertEquals(2, io.mope2020.gameplay.Rules.dragonBuff("King Dragon", 25e6).value()); assertNull(io.mope2020.gameplay.Rules.dragonBuff("Dragon", 1e9));
    }
    @Test void fireAttacksAndAbilityMilestones() {
        Game g = new Game(WorldConfig.original(4)); Entity e = g.join("d", false); g.play(e.id, "d"); e.invulnUntilTick = 1L << 40;
        e.prog.name = "Black Dragon"; e.prog.tier = 17; e.prog.xp = 30e6; g.abilityInput(e.id, 1, true); assertEquals(5, g.fire.projectiles.size(), "MULTI FIRE = 5 fireballs"); g.abilityInput(e.id, 1, true); assertEquals(5, g.fire.projectiles.size(), "cooldown");
        g.fire.projectiles.clear(); e.fireReadyTick = 0; e.prog.name = "Dragon"; e.prog.tier = 15; e.prog.xp = 1e6; g.abilityInput(e.id, 1, true); assertEquals(1, g.fire.projectiles.size());
        g.fire.projectiles.clear(); e.fireReadyTick = 0; e.prog.xp = 3.5e6; g.abilityInput(e.id, 1, true); assertEquals(3, g.fire.projectiles.size(), "original + 2 sprayed");
        var Rules = io.mope2020.gameplay.Rules.class; assertFalse(io.mope2020.gameplay.Rules.abilityBuff("Dragon", 3.4e6).active()); assertTrue(io.mope2020.gameplay.Rules.abilityBuff("Dragon", 3.5e6).active());
        for (String n : new String[] { "Lava Monster", "Dino Monster", "Sea Monster", "Giant Scorpion", "Ice Monster" }) { assertFalse(io.mope2020.gameplay.Rules.abilityBuff(n, 7.4e6).active(), n); assertTrue(io.mope2020.gameplay.Rules.abilityBuff(n, 7.5e6).active(), n); }
        assertEquals(25, io.mope2020.gameplay.Rules.abilityBuff("Dino Monster", 8e6).effects().get("fallDamagePct").asInt()); assertEquals("pentagon", io.mope2020.gameplay.Rules.abilityBuff("Sea Monster", 8e6).effects().get("waves").get("shape").asText());
        int skins = 0; for (String id : io.mope2020.gameplay.Rules.skinIds()) { var a = io.mope2020.gameplay.Rules.abilityBuff(io.mope2020.gameplay.Rules.skinAnimal(id), 8e6); if (a != null) { skins++; assertEquals(a, io.mope2020.gameplay.Rules.skinBuff(id, 8e6), id); } }
        assertTrue(skins >= 1); assertNotNull(Rules);
    }
}
