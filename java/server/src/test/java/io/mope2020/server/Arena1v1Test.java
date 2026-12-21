package io.mope2020.server;

import static org.junit.jupiter.api.Assertions.*;

import io.mope2020.world.WorldConfig;
import org.junit.jupiter.api.Test;

/** Same scripted duel as the TypeScript test (server/test/p2020-codec.test.ts "1v1 duel"). */
class Arena1v1Test {
    @Test void duel() {
        Game g = new Game(WorldConfig.original(4)); Arena1v1 ar = new Arena1v1(g);
        Entity a = g.join("alice", false), b = g.join("bobby", false); g.play(a.id, "alice"); g.play(b.id, "bobby"); b.x = a.x + 200; b.y = a.y; a.invulnUntilTick = b.invulnUntilTick = 0;
        var ev = ar.request(a.id); assertEquals(2, ev.size()); assertEquals(b.id, ev.get(1).to()); assertTrue(ev.get(1).text().contains("challenges you"));
        assertFalse(ar.canChallenge(a.id), "requester already has a pending invite"); assertEquals(1, ar.invitesFor(b.id).size());
        var inv = ar.invitesFor(b.id).get(0); double[] oa = { a.x, a.y }, ob = { b.x, b.y };
        ev = ar.reply(b.id, inv.id, "accept"); assertTrue(ev.get(0).text().contains("FIGHT")); assertNotNull(ar.matchOf(a.id));
        b.x = a.x + 5; b.y = a.y; a.angle = 0; b.angle = 0;   // alice faces bobby, bobby faces away
        java.util.List<Arena1v1.Event> all = new java.util.ArrayList<>(); for (int i = 0; i < 400 && ar.matchOf(a.id) != null; i++) { g.tick++; all.addAll(ar.step()); }
        assertNull(ar.matchOf(a.id), "match over"); assertEquals(1, ar.winsOf(a.id)); assertEquals(0, ar.winsOf(b.id));
        assertTrue(all.stream().anyMatch(e -> e.to() == a.id && e.text().equals("You won the 1v1!"))); assertTrue(all.stream().anyMatch(e -> e.to() == b.id && e.text().startsWith("You lost")));
        assertEquals(100, a.hp); assertEquals(100, b.hp); assertEquals(oa[0], a.x, 1e-9); assertEquals(ob[0], b.x, 1e-9);
        assertTrue(ar.request(a.id).get(0).text().startsWith("Nobody") || ar.request(a.id).size() > 0);
    }
    @Test void rejectAndExpiry() {
        Game g = new Game(WorldConfig.original(4)); Arena1v1 ar = new Arena1v1(g);
        Entity a = g.join("a", false), b = g.join("b", false); g.play(a.id, "a"); g.play(b.id, "b"); b.x = a.x + 100; b.y = a.y;
        ar.request(a.id); var inv = ar.invitesFor(b.id).get(0); var ev = ar.reply(b.id, inv.id, "reject"); assertTrue(ev.get(0).text().contains("declined")); assertTrue(ar.canChallenge(a.id));
        ar.request(a.id); g.tick += Arena1v1.INVITE_TICKS + 1; ar.step(); assertTrue(ar.invitesFor(b.id).isEmpty(), "invite expired");
    }
}
