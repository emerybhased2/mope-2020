package io.mope2020.server;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.net.http.*;
import org.junit.jupiter.api.Test;

/** Sandbox + authenticated control API over real HTTP. */
class ControlTest {
    static JsonNode call(HttpClient h, String base, String m, String p, String body, String tok, int[] status) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(base + p)).header("authorization", "Bearer " + tok).header("content-type", "application/json");
        b.method(m, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
        HttpResponse<String> r = h.send(b.build(), HttpResponse.BodyHandlers.ofString()); status[0] = r.statusCode(); return Settings.JSON.readTree(r.body());
    }
    @Test void sandboxRefusesNormalServer() {
        GameServer.Options o = new GameServer.Options(); o.port = 0; GameServer s = new GameServer(o);
        SandboxError e = assertThrows(SandboxError.class, () -> new Sandbox(s)); assertEquals(403, e.status);
    }
    @Test void controlApi() throws Exception {
        GameServer.Options o = new GameServer.Options(); o.port = 0; o.host = "127.0.0.1"; o.seed = 5; o.mode = Game.GameMode.SANDBOX; GameServer s = new GameServer(o); s.start();
        Control c = new Control(s, "sek", java.nio.file.Files.createTempDirectory("sbx").toString()); int port = c.listen(0, "127.0.0.1"); String base = "http://127.0.0.1:" + port; HttpClient h = HttpClient.newHttpClient(); int[] st = new int[1];
        try {
            call(h, base, "GET", "/status", null, "wrong", st); assertEquals(401, st[0]);
            JsonNode status = call(h, base, "GET", "/status", null, "sek", st); assertEquals(200, st[0]); assertEquals("sandbox", status.get("mode").asText()); assertEquals(5, status.get("seed").asInt());
            call(h, base, "POST", "/rules", "{\"peaceful\":true}", "sek", st); assertEquals(200, st[0]); assertTrue(s.game.rules.peaceful);
            call(h, base, "POST", "/rules", "{\"bogus\":1}", "sek", st); assertEquals(400, st[0]);
            call(h, base, "POST", "/rules", "{bad", "sek", st); assertEquals(400, st[0]);
            call(h, base, "POST", "/pause", null, "sek", st); assertTrue(s.game.rules.paused); call(h, base, "POST", "/resume", null, "sek", st); assertFalse(s.game.rules.paused);
            call(h, base, "GET", "/nope", null, "sek", st); assertEquals(404, st[0]);
            JsonNode w = call(h, base, "GET", "/world", null, "sek", st); assertEquals(200, st[0]); assertEquals(14000, w.get("config").get("width").asInt());
            JsonNode sp = call(h, base, "POST", "/spawn", "{\"animal\":\"Mouse\",\"name\":\"Bot1\"}", "sek", st); assertEquals(201, st[0], sp.toString());
            JsonNode animals = call(h, base, "GET", "/animals", null, "sek", st); assertEquals(200, st[0]); assertTrue(animals.get("animals").size() > 10);
            JsonNode f = call(h, base, "POST", "/food/spawn", "{\"type\":\"berry\",\"count\":3,\"x\":4000,\"y\":4000}", "sek", st); assertTrue(st[0] == 201 || st[0] == 400, f.toString());
            call(h, base, "POST", "/command", "{\"line\":\"players\"}", "sek", st); assertEquals(200, st[0]);
            JsonNode set = call(h, base, "GET", "/settings", null, "sek", st); assertEquals(200, st[0]); assertTrue(set.has("settings"));
            call(h, base, "POST", "/settings/presets/save", "{\"name\":\"t1\"}", "sek", st); assertEquals(201, st[0]);
            call(h, base, "GET", "/audit", null, "sek", st); assertEquals(200, st[0]);
            Game old = s.game; JsonNode r = call(h, base, "POST", "/reset", "{\"seed\":77}", "sek", st); assertEquals(200, st[0]); assertEquals(77, r.get("seed").asInt());
            assertNotSame(old, s.game); assertEquals(77, s.game.world.config().seed()); assertTrue(s.game.rules.peaceful, "rules survive reset");
            call(h, base, "POST", "/reset", "{\"seed\":1.5}", "sek", st); assertEquals(400, st[0]);
        } finally { c.stop(); s.stop(); }
    }
}
