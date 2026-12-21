package io.mope2020.server;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.world.WorldConfig;
import java.io.InputStream;
import java.util.*;
import org.junit.jupiter.api.Test;

/** buildTick / broadcastInfo must produce the same packets (byte for byte) as the TypeScript server over a scripted session. */
class SessionParityTest {
    static final JsonNode golden;
    static { try (InputStream in = SessionParityTest.class.getResourceAsStream("/golden-session.json")) { golden = new ObjectMapper().readTree(in); } catch (Exception e) { throw new RuntimeException(e); } }
    static List<String> hex(List<byte[]> l) { List<String> o = new ArrayList<>(); for (byte[] b : l) o.add(HexFormat.of().formatHex(b)); return o; }

    @Test void packetsMatchTypeScript() {
        Game g = new Game(WorldConfig.original(4)); Entity a = g.join("Alpha", false), b = g.join("Bee", false); g.spawnBot("Rabbit", a.x + 100, a.y, Game.BotBehavior.IDLE);
        Session s = new Session(a.id), s2 = new Session(b.id); int idx = 0, checked = 0;
        for (int t = 1; t <= 120; t++) {
            if (t % 25 == 1) { g.setTarget(a.id, a.x + 600, a.y + 200); g.setTarget(b.id, b.x - 300, b.y + 100); }
            if (t == 40) g.award(a, 400, false); if (t == 70 && a.prog.pendingChoices != null) g.pickUpgrade(a.id, 0); if (t == 90) g.abilityInput(a.id, 0, true); if (t == 100) a.hp = 61.5;
            g.step();
            if (t == 1 || t % 20 == 0 || t == 41 || t == 71) {
                for (int who = 0; who < 2; who++) { JsonNode exp = golden.get(idx++); List<String> e = new ArrayList<>(); exp.get("pk").forEach(x -> e.add(x.asText()));
                    List<String> got = hex(Session.buildTick(g, who == 0 ? a : b, who == 0 ? s : s2)); assertEquals(e, got, "tick " + t + " player " + who); checked += got.size(); }
            }
        }
        List<String> e = new ArrayList<>(); golden.get(idx).get("pk").forEach(x -> e.add(x.asText())); assertEquals(e, hex(Session.broadcastInfo(g)));
        assertTrue(checked >= 24);
    }
}
