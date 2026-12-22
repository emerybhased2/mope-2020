package io.mope2020.server;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Sandbox upgrading (port of server/test/sandbox-upgrade.test.ts): milestone buffs, APEX wheel, upgrade choices, AI creatures, new content. */
class SandboxUpgradeTest {
    static final ObjectMapper M = new ObjectMapper();
    static JsonNode j(String s) { try { return M.readTree(s); } catch (Exception e) { throw new RuntimeException(e); } }
    record Fx(GameServer s, Sandbox sb, Entity e) {}
    static Fx mk() {
        GameServer.Options o = new GameServer.Options(); o.port = 0; o.host = "127.0.0.1"; o.seed = 6; o.mode = Game.GameMode.SANDBOX; GameServer s = new GameServer(o);
        Sandbox sb = new Sandbox(s); Entity e = s.game.join("P", false); e.invulnUntilTick = Long.MAX_VALUE / 2; return new Fx(s, sb, e);
    }
    static String code(Runnable r) { try { r.run(); } catch (SandboxError x) { return x.getMessage(); } return "no error"; }
    static JsonNode id(Entity e) { return j(String.valueOf(e.id)); }
    static JsonNode select(Fx f, String name) { f.sb.select(id(f.e), j("\"" + name + "\"")); return id(f.e); }
    static Object g(Map<String, Object> m, String k) { return m.get(k); }

    @Test void blackDragonLadderAndXpCap() {
        Fx f = mk(); JsonNode id = select(f, "Black Dragon"); List<Long> seen = new ArrayList<>();
        for (int i = 0; i < 5; i++) seen.add(((Number) g(f.sb.upgrade(id, j("{}")), "xp")).longValue());
        assertEquals(List.of(20_000_000L, 30_000_000L, 40_000_000L, 50_000_000L, 60_000_000L), seen);
        assertEquals("max_level", code(() -> f.sb.upgrade(id, j("{}"))));
        @SuppressWarnings("unchecked") Map<String, Object> cur = (Map<String, Object>) ((Map<String, Object>) g(f.sb.playerInfo(id), "buff")).get("current"); assertEquals(11, cur.get("value"));
        assertEquals(99_000_000L, ((Number) g(f.sb.setXp(id, j("{\"xp\":99000000}")), "xp")).longValue());
    }
    @Test void abilityMilestonesAndRefusals() {
        Fx f = mk(); JsonNode id = select(f, "Dragon"); assertEquals(3_500_000L, ((Number) g(f.sb.upgrade(id, j("{}")), "xp")).longValue());
        select(f, "Ice Monster"); assertEquals(7_500_000L, ((Number) g(f.sb.upgrade(id, j("{}")), "xp")).longValue());
        select(f, "Mouse"); assertEquals("no_milestones", code(() -> f.sb.upgrade(id, j("{}"))));
    }
    @Test void apexWheel() {
        Fx f = mk(); JsonNode id = id(f.e); assertEquals("not_a_black_dragon", code(() -> f.sb.apex(id, j("{\"action\":\"fill\"}"))));
        select(f, "Black Dragon"); assertEquals(List.of(1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), g(f.sb.apex(id, j("{\"action\":\"counts\",\"counts\":[1,0,0,0,0,0,0,0,0,0,0,0,0]}")), "wheel"));
        assertEquals(Collections.nCopies(13, 0), g(f.sb.apex(id, j("{\"action\":\"clear\"}")), "wheel"));
        assertEquals("bad_value:counts", code(() -> f.sb.apex(id, j("{\"action\":\"counts\",\"counts\":[1]}")))); assertEquals("bad_value:action", code(() -> f.sb.apex(id, j("{\"action\":\"spin\"}"))));
        assertEquals(true, g(f.sb.apex(id, j("{\"action\":\"fill\"}")), "kingDragon")); assertEquals("King Dragon", f.e.prog.name);
    }
    @Test void choicesAndChoose() {
        Fx f = mk(); JsonNode id = select(f, "Mouse"); f.sb.setXp(id, j("{\"xp\":150}"));
        @SuppressWarnings("unchecked") List<Map<String, Object>> o = (List<Map<String, Object>>) g(f.sb.choices(id), "options"); assertEquals(true, g(f.sb.choices(id), "open")); assertFalse(o.isEmpty());
        assertEquals(o.get(0).get("name"), g(f.sb.choose(id, j("0")), "animal")); assertEquals(false, g(f.sb.choices(id), "open")); assertEquals("no_such_choice", code(() -> f.sb.choose(id, j("5"))));
        select(f, "Mouse"); @SuppressWarnings("unchecked") List<Map<String, Object>> o2 = (List<Map<String, Object>>) g(f.sb.choices(id), "options"); assertEquals(o2.get(0).get("name"), g(f.sb.choose(id, j("\"" + o2.get(0).get("name") + "\"")), "animal"));
    }
    @Test void aiCreaturesAndTextCommands() {
        Fx f = mk(); JsonNode id = id(f.e); @SuppressWarnings("unchecked") List<Map<String, Object>> types = (List<Map<String, Object>>) g(f.sb.aiTypes(), "types"); Set<Object> keys = new HashSet<>(); for (var t : types) keys.add(t.get("key"));
        for (String k : List.of("snail", "deer", "frog", "ostrich", "baby_ostrich", "pelican", "falcon", "snowy_owl", "pigeon", "toucan")) assertTrue(keys.contains(k), k);
        int before = f.s.game.ai.size(); assertEquals(3, ((List<?>) g(f.sb.spawnAi(j("{\"type\":\"toucan\",\"count\":3,\"near\":" + f.e.id + "}")), "spawned")).size()); assertEquals(before + 3, f.s.game.ai.size());
        assertEquals(f.s.game.ai.size(), f.s.game.ai.stream().map(c -> c.id).distinct().count());
        assertEquals("unknown_ai_type", code(() -> f.sb.spawnAi(j("{\"type\":\"unicorn\"}")))); assertEquals("bad_value:count", code(() -> f.sb.spawnAi(j("{\"type\":\"deer\",\"count\":99}"))));
        assertEquals(2, ((List<?>) g((Map<String, Object>) f.sb.command(j("\"ai pelican 2 " + f.e.id + "\"")), "spawned")).size());
        select(f, "Black Dragon"); assertEquals(20_000_000L, ((Number) g((Map<String, Object>) f.sb.command(j("\"upgrade " + f.e.id + "\"")), "xp")).longValue());
        assertEquals(true, g((Map<String, Object>) f.sb.command(j("\"apex " + f.e.id + " fill\"")), "kingDragon"));
    }
    @Test void newContentAndForestCorner() {
        Fx f = mk(); Set<Object> names = new HashSet<>(); for (Object a : f.sb.animals()) names.add(((Map<?, ?>) a).get("name"));
        for (String n : List.of("King Dragon", "Phoenix", "Sea Monster", "Lava Monster", "Ice Monster", "Dino Monster", "Giant Scorpion", "Pterodactyl")) assertTrue(names.contains(n), n);
        assertEquals("King Dragon", g(f.sb.select(id(f.e), j("\"King Dragon\"")), "animal"));
        assertTrue(List.of("top-left", "top-right", "bottom-left", "bottom-right").contains(g(f.sb.worldInfo(), "forestCorner")));
        f.sb.generate(j("{\"seed\":1}")); assertEquals("bottom-right", g(f.sb.worldInfo(), "forestCorner"));
    }
}
