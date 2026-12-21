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
}
