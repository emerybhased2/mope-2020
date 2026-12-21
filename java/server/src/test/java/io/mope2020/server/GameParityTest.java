package io.mope2020.server;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.world.WorldConfig;
import java.io.InputStream;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Runs the same scripted 460-tick scenario as the TypeScript engine and compares full state snapshots. */
class GameParityTest {
    static final JsonNode golden;
    static { try (InputStream in = GameParityTest.class.getResourceAsStream("/golden-game.json")) { golden = new ObjectMapper().readTree(in); } catch (Exception e) { throw new RuntimeException(e); } }
    static final double EPS = 1e-6;

    static void compare(JsonNode exp, Game g, String tag) {
        assertEquals(exp.get("tick").asLong(), g.tick, tag); assertEquals(exp.get("food").asInt(), g.food.size(), tag + " food");
        for (int i = 0; i < exp.get("ai").size(); i++) { JsonNode a = exp.get("ai").get(i); var c = g.ai.get(i);
            assertEquals(a.get(0).asDouble(), c.x, EPS, tag + " ai x"); assertEquals(a.get(1).asDouble(), c.y, EPS, tag + " ai y"); assertEquals(a.get(2).asDouble(), c.angle, EPS, tag + " ai angle"); }
        JsonNode ps = exp.get("players"); assertEquals(ps.size(), g.players.size(), tag + " players");
        Iterator<Entity> it = g.players.values().iterator();
        for (JsonNode p : ps) { Entity e = it.next(); String t = tag + " " + p.get("name").asText();
            assertEquals(p.get("name").asText(), e.name, t); assertEquals(p.get("x").asDouble(), e.x, EPS, t + " x"); assertEquals(p.get("y").asDouble(), e.y, EPS, t + " y");
            assertEquals(p.get("xp").asDouble(), e.prog.xp, EPS, t + " xp"); assertEquals(p.get("tier").asInt(), e.prog.tier, t); assertEquals(p.get("animal").asText(), e.prog.name, t);
            assertEquals(p.get("alive").asBoolean(), e.alive, t); assertEquals(p.get("kills").asInt(), e.kills, t); assertEquals(p.get("coins").asInt(), e.bonusCoins, t);
            assertEquals(p.get("form").isNull() ? null : p.get("form").asText(), e.form, t + " form");
            List<String> ch = new ArrayList<>(); if (!p.get("choices").isNull()) p.get("choices").forEach(c -> ch.add(c.asText()));
            assertEquals(p.get("choices").isNull() ? null : ch, e.prog.pendingChoices, t + " choices"); }
        assertEquals(exp.get("events").asInt(), g.events.size(), tag + " events");
    }

    @Test void scriptedScenarioMatchesTypeScript() {
        for (JsonNode run : golden) {
            long seed = run.get("seed").asLong(); WorldConfig cfg = run.get("layout").asText().equals("original") ? WorldConfig.original(seed) : WorldConfig.reconstructed(seed);
            Game g = new Game(cfg); String tag = run.get("layout").asText() + "/" + seed;
            Entity a = g.join("Alpha<>", false), b = g.join("Bee", false), c = g.join("Cee", false);
            g.spawnBot("Rabbit", a.x + 60, a.y, Game.BotBehavior.WANDER); g.spawnBot("Elephant", b.x + 500, b.y, Game.BotBehavior.IDLE);
            g.rules.xpMultiplier = 1.5; int snap = 0;
            for (int t = 1; t <= 400; t++) {
                if (t % 25 == 1) for (Entity p : List.of(a, b, c)) g.setTarget(p.id, p.x + Math.cos(t + p.id) * 700, p.y + Math.sin(t * 2 + p.id) * 700);
                if (t == 100) g.award(a, 200, false); if (t == 140) g.award(b, 5000, false);
                if (t == 160 && a.prog.pendingChoices != null) g.pickUpgrade(a.id, 0);
                if (t == 200) g.abilityInput(a.id, 0, true); if (t == 230) g.abilityInput(a.id, 0, false);
                if (t == 250) g.killEntity(c.id, a.id); if (t == 270) g.play(c.id, "Cee2");
                g.step(); if (t % 50 == 0) compare(run.get("snaps").get(snap++), g, tag + " t=" + t);
            }
            g.rescatterFood(); g.setAi(Map.of("land", 10, "ocean", 5, "arctic", 5, "desert", 0)); for (int t = 0; t < 60; t++) g.step();
            compare(run.get("snaps").get(snap), g, tag + " final");
            assertEquals(run.get("abilityEvents").asInt(), g.abilityEvents.size(), tag + " abilityEvents");
        }
    }
    @Test void engineBasics() {
        Game g = new Game(WorldConfig.original(4)); Entity p = g.join("A", false); g.world.hills().clear();
        p.x = p.tx = 4500; p.y = p.ty = 4000; g.setTarget(p.id, 4600, 4000); g.step(); assertEquals(4500 + Game.speedOf(1), p.x, 1e-9);
        assertTrue(Game.clientCompatible("Mouse")); assertNull(Game.clientAnimalId("No Such Animal"));
    }
}
