package io.mope2020.server;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.server.p2020.Codec2020;
import io.mope2020.server.p2020.Codec2020.*;
import java.io.InputStream;
import java.util.*;
import org.junit.jupiter.api.Test;

/** The 2020-protocol encoders must emit the exact bytes of the TypeScript codec (golden-p2020.json, generated from server/src/p2020/codec.ts). */
class P2020ParityTest {
    static final JsonNode g;
    static { try (InputStream in = P2020ParityTest.class.getResourceAsStream("/golden-p2020.json")) { g = new ObjectMapper().readTree(in); } catch (Exception e) { throw new RuntimeException(e); } }
    static String hex(byte[] b) { return HexFormat.of().formatHex(b); }
    static void same(String key, byte[] actual) { assertEquals(g.get(key).asText(), hex(actual), key); }

    @Test void simplePackets() {
        same("hello", Codec2020.encodeHello("abc123", 0, 0, 7, 1));
        same("spawnOk", Codec2020.encodeSpawnResult(true, "")); same("spawnErr", Codec2020.encodeSpawnResult(false, "Server full"));
        same("map", Codec2020.encodeMap(false, new MapInfo(6000, 4000, new int[] { 800, 3600 }, new int[] { 1800, 700 }, new int[] { 1500, 600 }, new int[] { 3000, 2500 }), 0, 123.5, 456.25, 1.5));
        same("animal", Codec2020.encodeAnimal(18, 0, 1, 77, 1234));
        same("leaderboard", Codec2020.encodeLeaderboard(3, List.of(new Row(1, "A", 99), new Row(2, "B\u00e9", 5))));
        same("players", Codec2020.encodePlayers(42)); same("death", Codec2020.encodeDeath(2, 555, "Wolf"));
        same("menu", Codec2020.encodeUpgradeMenu(0, 1, 15, List.of(new Choice(2, 0), new Choice(9, 1)))); same("menuClose", Codec2020.encodeUpgradeMenu(5, 0, 0, List.of()));
    }
    @Test void oneVsOneAndBanner() {
        same("spectate", Codec2020.encodeSpectateMode(true)); same("banner", Codec2020.encodeBanner(50, "H\u00e9"));
        same("iface", Codec2020.encodePlayerInterface(2, 20, new int[] { 1, 0, 1, 2 }));
        Header h = new Header(1, 2, 1, 5, 6, 7, "s", null, null);
        same("worldInvite", Codec2020.encodeWorld(h, List.of(), List.of(), List.of(), 0, true, List.of(new Invite1v1(3, "Bob", 5, 2, 1, 4, 12.5))));
        assertEquals("accept", Codec2020.decode1v1Reply(new byte[] { 53, 1, 7 }).action());
    }
    @Test void animalExtras() {
        int[] secs = { 29, 58, 69, 72, 76, 77, 89, 32, 46, 95, 96, 100, 106, 1 }; String[] keys = { "extrasNone", "extrasUsing", "extrasFlying" };
        List<Set<String>> sets = List.of(Set.of(), Set.of("usingAbility"), Set.of("usingAbility", "flying"));
        for (int k = 0; k < 3; k++) {
            List<NewObj> news = new ArrayList<>(); List<UpdObj> upds = new ArrayList<>();
            for (int i = 0; i < secs.length; i++) {
                news.add(new NewObj(100 + i, 2, secs[i], 10, 10, 20, 0, 0, Double.NaN, 1, null, null, 0, new AnimalNew("a", 0, 0, 0, 0)));
                upds.add(new UpdObj(100 + i, 2, secs[i], 11, 10, 20, -1, false, Double.NaN, new AnimalUpd(0, 0, sets.get(k))));
            }
            same(keys[k], Codec2020.encodeWorld(new Header(0, 0, 1, 0, 0, 0, "", null, null), news, upds, List.of(), 0));
        }
    }
    @Test void foodOTypes() {
        assertEquals(20, Codec2020.foodOType("berry", Wire.FOOD_OTYPE)); assertEquals(82, Codec2020.foodOType("cactus", Wire.FOOD_OTYPE)); assertEquals(90, Codec2020.foodOType("date", Wire.FOOD_OTYPE));
        assertNull(Codec2020.foodOType("plankton", Wire.FOOD_OTYPE)); assertNull(Codec2020.foodOType("mushroom_bush", Wire.FOOD_OTYPE));
        assertEquals(List.of(82, 90, 91, 92, 93, 95, 96, 97), Codec2020.DESERT_FOOD_OTYPE.values().stream().sorted().toList());
    }
    @Test void minimapDecorations() {
        var mi = new MapInfo(14000, 12000, new int[] { 800, 3600 }, new int[] { 1800, 700 }, new int[] { 1500, 600 }, new int[] { 3000, 2500 },
            List.of(new io.mope2020.world.Shapes.River(7000, 3621.6, 6664, 240, 0)), List.of(new io.mope2020.world.Shapes.Circle(4143.87, 6872.04, 297.58)),
            List.of(new io.mope2020.world.Shapes.Circle(8876.33, 4984.9, 121.04), new io.mope2020.world.Shapes.Circle(13990, 11990, 9000)),
            List.of(new io.mope2020.world.Shapes.Circle(2000, 500, 80)), List.of(new io.mope2020.world.Shapes.Circle(7000, 11000, 150)));
        same("mapDeco", Codec2020.encodeMap(false, mi, 0, 1, 2, 1));
    }
    @Test void chat() {
        same("chat", Codec2020.encodeChat(17763, "h\u00e9llo"));
        assertEquals(g.get("sanitized").asText(), Codec2020.sanitizeChat("  hi <b>there</b>\u0007 " + "x".repeat(100)));
        assertEquals(g.get("chatDec").asText(), Codec2020.decodeChat(new byte[] { 19, 0, 3, 97, 98, 99 }));
    }
    @Test void world() {
        double NA = Double.NaN;
        List<NewObj> news = List.of(
            NewObj.of(5, 20, 10.5, 20.25, 12), NewObj.of(6, 10, 100, 200, 80),
            new NewObj(7, 40, 0, 300, 400, 60, 0, 0, NA, 1, 500.0, 90.0, 1, null), new NewObj(8, 70, 0, 1, 2, 30, 0, 3, NA, 1, null, null, 0, null),
            new NewObj(9, 2, 58, 50, 60, 20, 0, 0, NA, 1, null, null, 0, new AnimalNew("D\u00fcck", 0, 0, 0, 0)),
            new NewObj(10, 2, 100, 70, 80, 25, 0, 0, 90, 1, null, null, 0, new AnimalNew("", 1, 2, 0, 3)));
        List<UpdObj> upds = List.of(
            new UpdObj(9, 2, 58, 51, 61, 20.5, 80, true, NA, new AnimalUpd(45, 2, Set.of("invincible", "usingAbility", "isDevMode", "statue", "zombieInfection"))),
            new UpdObj(10, 2, 29, 71, 81, 25, -1, false, 30, new AnimalUpd(270, 0, Set.of())));
        Header h = new Header(99.25, 88.5, 1, 4321, 77, 5, "GO", new Ability(true, true, false, true, 4), new Ability(true, false, true, false, 0));
        same("world", Codec2020.encodeWorld(h, news, upds, List.of(new Removed(3, 0), new Removed(4, 9)), 0));
    }
}
