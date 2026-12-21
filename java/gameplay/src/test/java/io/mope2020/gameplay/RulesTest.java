package io.mope2020.gameplay;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.gameplay.Rules.*;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class RulesTest {
    static final JsonNode golden;
    static { try (InputStream in = RulesTest.class.getResourceAsStream("/golden-gameplay.json")) { golden = new ObjectMapper().readTree(in); } catch (Exception e) { throw new RuntimeException(e); } }

    @Test void relationTableMatchesTypeScript() {
        int i = 0; for (int a = 1; a <= 17; a++) for (int b = 1; b <= 17; b++) assertEquals(golden.get("rel").get(i++).asText(), Rules.relation(a, b).name().toLowerCase(), a + "->" + b);
        assertEquals(Relation.PREDATOR, Rules.relation(1, 2)); assertEquals(Relation.PREY, Rules.relation(15, 8));
    }
    @Test void choicesAndSpawnMatch() {
        golden.get("choices").fields().forEachRemaining(e -> { List<String> got = Rules.choicesFor(e.getKey()).stream().map(GameData.RosterAnimal::name).toList(), exp = new ArrayList<>(); e.getValue().forEach(n -> exp.add(n.asText())); assertEquals(exp, got, e.getKey()); });
        golden.get("spawn").fields().forEachRemaining(e -> { Player p = Rules.spawnAnimal(e.getKey()); assertEquals(e.getValue().get("tier").asInt(), p.tier); assertEquals(e.getValue().get("xp").asDouble(), p.xp, 0.0, e.getKey()); });
    }
    @Test void respawnAndBitesMatch() {
        for (JsonNode r : golden.get("resp")) { Player p = Rules.respawnWithXp(r.get(0).asLong(), "Mouse", n -> true); assertEquals(r.get(1).get("name").asText(), p.name); assertEquals(r.get(1).get("xp").asDouble(), p.xp, 0.0); }
        for (JsonNode b : golden.get("bites")) assertEquals(b.get(3).asText().toUpperCase(), Rules.bite(new Player("x", b.get(0).asInt(), 1, null), new Player("y", b.get(1).asInt(), 1, null), 3500, b.get(2).asDouble() == -1e9 ? Double.NEGATIVE_INFINITY : b.get(2).asDouble()).kind().name(), b.toString());
    }
    @Test void playThroughEvolves() {
        Player p = Rules.spawnAnimal("Mouse"); assertEquals(15.0, p.xp);
        Rules.gainXp(p, 100); assertNull(p.pendingChoices); Rules.gainXp(p, 40); assertFalse(p.pendingChoices.isEmpty());
        assertThrows(IllegalArgumentException.class, () -> Rules.chooseUpgrade(p, "Dragon"));
        Rules.chooseUpgrade(p, p.pendingChoices.get(0)); assertEquals(2, p.tier); assertNull(p.pendingChoices);
    }
    @Test void killAndTailBiteXp() {
        Player mole = new Player("Mole", 3, 500, null); assertEquals(10L, Rules.tailBiteXp(mole)); assertEquals(400L, Rules.killReward(mole));
        assertEquals((double) Rules.MIN_RESPAWN_XP, Rules.respawn(new Player("Mouse", 1, 3, null)).xp);
    }
}
