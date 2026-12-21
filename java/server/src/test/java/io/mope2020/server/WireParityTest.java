package io.mope2020.server;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.server.Wire.*;
import java.io.InputStream;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Every 2018-client packet encoder must emit the exact bytes of the TypeScript server (golden-wire.json). */
class WireParityTest {
    static final JsonNode golden;
    static { try (InputStream in = WireParityTest.class.getResourceAsStream("/golden-wire.json")) { golden = new ObjectMapper().readTree(in); } catch (Exception e) { throw new RuntimeException(e); } }
    static String hex(byte[] b) { return HexFormat.of().formatHex(b); }
    static String misc(String name) { for (JsonNode n : golden) if (n.get("k").asText().equals("misc") && n.get("name").asText().equals(name)) return n.get("hex").asText(); throw new IllegalArgumentException(name); }

    @Test void worldUpdates() {
        List<NewObj> added = List.of(
            new NewObj(5, 1, 7000, 6000, 5000, 0, new Rect(9000, 7000), null, 0), new NewObj(6, 40, 7000, 3600, 100, 0, new Rect(9000, 240), null, 1),
            new NewObj(7, 20, 1234.5, 99.7, 12), new NewObj(8, 2, 400, 500, 33.3, 0, null, new AnimalNew(1, "Mope\u00e9".replace("Mope", "Mouse")), 0),
            new NewObj(9, 21, 10, 20, 12), new NewObj(10, 56, 10, 20, 12), new NewObj(11, 12, 1, 2, 3, 2, new Rect(5, 6), null, 0));
        List<UpdObj> upd = List.of(
            new UpdObj(8, 401.25, 500.5, 33.3, 55, true, new AnimalUpd("Rob", -45, 3, Set.of("invincible", "frozen", "isDevMode"), 1)),
            new UpdObj(9, 1, 2, 3, -1, false, new AnimalUpd("", 359.5, 0, Set.of(), 58)), new UpdObj(10, 5, 6, 7, -1, false, null));
        List<List<AbilityHud>> abil = Arrays.asList(
            List.of(new AbilityHud(true, true, false, true), new AbilityHud(true, false, true, false)), List.of(new AbilityHud(false, false, false, false)), null);
        int n = 0;
        for (int a = 0; a < 3; a++) for (boolean hud : new boolean[] { true, false }) {
            Hud h = hud ? new Hud(80, 70000.9, 42, abil.get(a)) : null;
            byte[] got = Wire.encodeWorldUpdate(new WorldUpdate(1234.5, 66.25, 1.5, h, added, upd, List.of(new Removed(3, 0), new Removed(4, 99))));
            JsonNode g = null; int idx = 0; for (JsonNode x : golden) if (x.get("k").asText().equals("world")) { if (idx++ == n) g = x; }
            assertEquals(g.get("hex").asText(), hex(got), "world a=" + a + " hud=" + hud); n++;
        }
    }
    @Test void smallPackets() {
        assertEquals(misc("animalChanged"), hex(Wire.encodeAnimalChanged(7, true, 77, 4000000000L, List.of(1, 2), List.of(3), List.of(1, 2), List.of(20, 21, 79))));
        assertEquals(misc("death"), hex(Wire.encodeDeath(3, 123456))); assertEquals(misc("count"), hex(Wire.encodePlayerCount(321)));
        assertEquals(misc("lb"), hex(Wire.encodeLeaderboard(4, List.of(new Row(1, "A\u00fc", 90000), new Row(2, "B", 5)))));
        assertEquals(misc("menu0"), hex(Wire.encodeUpgradeMenu(0, 15, List.of(new Choice(3, 1), new Choice(4, 2))))); assertEquals(misc("menu5"), hex(Wire.encodeUpgradeMenu(5, 0, List.of())));
        assertEquals(misc("skin"), hex(Wire.encodeSkin(70000, "y2020_x"))); assertEquals(misc("recharge"), hex(Wire.encodeRecharge(1, 4321))); assertEquals(misc("chat"), hex(Wire.encodeChat(9, "h\u00e9llo")));
        assertEquals(misc("info"), hex(Protocol.encodeInfo(12)));
        assertEquals(misc("spawn"), hex(Protocol.encodeSpawnResult(new Protocol.SpawnResult(true, false, 14000, 12000, 0, 7000.5, 6000, 1, new byte[] { 1, 2, 3 }))));
        assertEquals(misc("spawnSpec"), hex(Protocol.encodeSpawnResult(new Protocol.SpawnResult(true, true, 14000, 12000, 1, 5, 6, 0.5, null))));
        assertEquals(misc("spawnFull"), hex(Protocol.encodeSpawnResult(new Protocol.SpawnResult(false, false, 0, 0, 0, 0, 0, 0, null))));
    }
    @Test void decoders() {
        for (JsonNode n : golden) {
            byte[] in = n.has("hex") ? HexFormat.of().parseHex(n.get("hex").asText()) : null;
            if (n.get("k").asText().equals("decodeSpawn")) { var s = Protocol.decodeSpawn(in); assertEquals(n.get("v").get("name").asText(), s.name()); assertEquals(n.get("v").get("screenW").asInt(), s.screenW()); assertEquals(n.get("v").get("flag").asInt(), s.flag()); }
            if (n.get("k").asText().equals("decodeMove")) { var m = Protocol.decodeMove(in); assertEquals(n.get("v").get("x").asInt(), m.x()); assertEquals(n.get("v").get("y").asInt(), m.y()); assertEquals(n.get("v").get("zoom").asInt(), m.zoom()); }
        }
        assertThrows(IllegalArgumentException.class, () -> Protocol.decodeMove(new byte[] { 5, 0 }));
    }
    @Test void bitGroupRoundTrip() {
        Wire.BitGroup g = new Wire.BitGroup(); for (int i = 0; i < 20; i++) g.bool(i % 3 == 0);
        var r = Wire.readBitGroup(HexFormat.of().parseHex(HexFormat.of().formatHex(toBytes(g.bytes()))), 0);
        for (int i = 0; i < 20; i++) assertEquals(i % 3 == 0, r.bits().get(i)); assertEquals(3, r.next());
    }
    static byte[] toBytes(int[] a) { byte[] b = new byte[a.length]; for (int i = 0; i < a.length; i++) b[i] = (byte) a[i]; return b; }
}
