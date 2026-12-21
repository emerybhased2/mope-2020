package io.mope2020.master;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;

class MasterTest {
    static final ObjectMapper J = new ObjectMapper(); static long[] t = { 1_000_000 };
    static Registry mk() { t[0] = 1_000_000; return new Registry(() -> t[0], h -> h.equals("eu.example") ? "203.0.113.9" : null); }
    static JsonNode srv(String id, String... kv) throws Exception { var o = J.createObjectNode(); o.put("id", id); o.put("name", id); o.put("region", "USA-East"); o.put("host", "10.0.0.1"); o.put("capacity", 10); for (int i = 0; i < kv.length; i += 2) o.put(kv[i], kv[i + 1]); return o; }
    static JsonNode n(int v) { return J.getNodeFactory().numberNode(v); }
    interface Thrower { void run() throws Exception; }
    static String code(Thrower r) { try { r.run(); return ""; } catch (RegistryError e) { return e.code; } catch (Exception e) { throw new RuntimeException(e); } }

    @Test void registerValidatesAndResolves() throws Exception {
        Registry r = mk();
        assertEquals("10.0.0.1", r.register(srv("a")).ipv4); assertEquals("203.0.113.9", r.register(srv("b", "host", "eu.example")).ipv4); assertNull(r.register(srv("c", "host", "nowhere.invalid")).ipv4);
        assertEquals("bad_id", code(() -> r.register(srv("bad id!")))); var o = (com.fasterxml.jackson.databind.node.ObjectNode) srv("x"); o.put("port", 99999);
        assertEquals("bad_port", code(() -> r.register(o))); assertEquals("bad_region", code(() -> r.register(srv("x", "region", "<script>"))));
    }
    @Test void heartbeatTtlPurge() throws Exception {
        Registry r = mk(); r.register(srv("a")); r.heartbeat("a", n(3));
        t[0] += Registry.TTL_MS + 1; r.sweep(); assertEquals(Registry.Status.offline, r.servers.get("a").status); assertEquals(0, r.totalPlayers());
        r.heartbeat("a", n(4)); assertEquals(Registry.Status.online, r.servers.get("a").status);
        t[0] += Registry.PURGE_MS + 1; r.sweep(); assertEquals(0, r.servers.size()); assertEquals("unknown_server", code(() -> r.heartbeat("a", n(1))));
    }
    @Test void matchmaking() throws Exception {
        Registry r = mk(); r.register(srv("us1")); r.register(srv("us2")); r.register(srv("eu1", "region", "Europe"));
        r.heartbeat("us1", n(2)); r.heartbeat("us2", n(5)); r.heartbeat("eu1", n(0));
        assertEquals("us2", r.matchmake("USA-East", List.of(), "normal").id); assertEquals("eu1", r.matchmake("Europe", List.of(), "normal").id);
        r.heartbeat("us2", n(9)); assertEquals("us1", r.matchmake("USA-East", List.of(), "normal").id);
        r.heartbeat("us2", n(10)); r.heartbeat("us1", n(10)); assertEquals("eu1", r.matchmake("USA-East", List.of(), "normal").id);
        r.setDraining("eu1", true); assertNull(r.matchmake("USA-East", List.of(), "normal"));
        r.setDraining("eu1", false); assertNull(r.matchmake("USA-East", List.of("eu1"), "normal"));
    }
    @Test void sandboxOnlyOnRequest() throws Exception {
        Registry r = mk(); r.register(srv("n1")); r.register(srv("sb", "mode", "sandbox"));
        assertEquals("n1", r.matchmake("USA-East", List.of(), "normal").id); assertEquals("sb", r.matchmake("USA-East", List.of(), "sandbox").id);
        r.setDraining("n1", true); assertNull(r.matchmake("USA-East", List.of(), "normal"));
    }
    /** decode exactly as the 2018 client */
    static Map<String, Object> client(byte[] b) {
        ByteBuffer d = ByteBuffer.wrap(b); Map<String, Object> out = new HashMap<>(); int op = d.get() & 255; out.put("op", op); List<String> rows = new ArrayList<>();
        if (op == 100) { out.put("total", d.getInt() & 0xffffffffL); int n = d.getShort() & 0xffff; for (int i = 0; i < n; i++) { String ip = (d.get() & 255) + "." + (d.get() & 255) + "." + (d.get() & 255) + "." + (d.get() & 255); int c = d.getShort() & 0xffff; rows.add(ip + "=" + (c == 60000 ? -1 : c)); } }
        if (op == 101) { int n = d.getShort() & 0xffff; for (int i = 0; i < n; i++) { int l = d.get() & 255; byte[] h = new byte[l]; d.get(h); int c = d.getShort() & 0xffff; rows.add(new String(h) + "=" + (c == 60000 ? -1 : c)); } }
        out.put("rows", rows); return out;
    }
    @Test void binaryReply() throws Exception {
        Registry r = mk(); r.register(srv("a", "host", "192.168.1.5")); r.register(srv("b", "host", "eu.example")); r.register(srv("c", "host", "10.9.8.7"));
        r.heartbeat("a", n(7)); r.heartbeat("b", n(12)); r.heartbeat("c", n(1));
        var rep = MasterReply.encode(r); var p100 = client(rep.get(0)); var p101 = client(rep.get(1));
        assertEquals(20L, p100.get("total")); assertEquals(Set.of("10.9.8.7=1", "192.168.1.5=7", "203.0.113.9=12"), new HashSet<>((List<?>) p100.get("rows")));
        assertEquals(List.of("eu.example=12"), p101.get("rows"));
        t[0] += Registry.TTL_MS + 1; r.sweep(); r.heartbeat("a", n(7)); var after = MasterReply.encode(r);
        assertEquals(List.of("eu.example=-1"), client(after.get(1)).get("rows")); assertTrue(((List<?>) client(after.get(0)).get("rows")).contains("10.9.8.7=-1"));
    }
    static String[] call(HttpClient h, String base, String m, String p, String body, String tok) throws Exception {
        var b = HttpRequest.newBuilder(URI.create(base + p)).header("content-type", "application/json"); if (tok != null) b.header("authorization", "Bearer " + tok);
        b.method(m, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)); var r = h.send(b.build(), HttpResponse.BodyHandlers.ofString()); return new String[] { "" + r.statusCode(), r.body() };
    }
    @Test void httpAndWs() throws Exception {
        Registry r = mk(); var http = new MasterHttp(r, new MasterHttp.Opts("s", "adm", List.of("*"), new LinkedHashMap<>(Map.of("gamePort", 7020)))); int port = http.listen(0, "127.0.0.1"); String base = "http://127.0.0.1:" + port; var h = HttpClient.newHttpClient();
        var jetty = Main.startWs(r, 0, "127.0.0.1");
        try {
            String reg = "{\"id\":\"g1\",\"name\":\"g1\",\"region\":\"USA-East\",\"host\":\"10.0.0.1\",\"capacity\":10}";
            assertEquals("401", call(h, base, "POST", "/register", reg, null)[0]); assertEquals("401", call(h, base, "POST", "/register", reg, "nope")[0]); assertEquals("200", call(h, base, "POST", "/register", reg, "s")[0]);
            assertEquals(3, J.readTree(call(h, base, "POST", "/heartbeat", "{\"id\":\"g1\",\"players\":3}", "s")[1]).get("server").get("players").asInt());
            assertEquals("404", call(h, base, "POST", "/heartbeat", "{\"id\":\"zz\",\"players\":3}", "s")[0]);
            assertEquals("g1", J.readTree(call(h, base, "GET", "/matchmake?region=USA-East", null, null)[1]).get("server").get("id").asText());
            String cfg = call(h, base, "GET", "/config.js", null, null)[1]; assertTrue(cfg.startsWith("window.MOPE_CONFIG=")); assertTrue(cfg.contains("\"servers\":[{\"name\":\"g1\",\"host\":\"10.0.0.1\",\"region\":\"USA-East\"}]"), cfg);
            assertEquals("401", call(h, base, "POST", "/admin/drain", "{\"id\":\"g1\"}", "s")[0]);
            assertEquals("draining", J.readTree(call(h, base, "POST", "/admin/drain", "{\"id\":\"g1\"}", "adm")[1]).get("server").get("status").asText());
            assertEquals("503", call(h, base, "GET", "/matchmake", null, null)[0]); assertEquals("400", call(h, base, "POST", "/register", "{bad", "s")[0]); assertEquals("404", call(h, base, "GET", "/zzz", null, null)[0]);
            int wsPort = ((ServerConnectorHolder.port(jetty))); CompletableFuture<byte[]> got = new CompletableFuture<>();
            var ws = h.newWebSocketBuilder().buildAsync(URI.create("ws://127.0.0.1:" + wsPort + "/"), new java.net.http.WebSocket.Listener() {
                @Override public void onOpen(java.net.http.WebSocket w) { w.request(1); }
                @Override public CompletionStage<?> onBinary(java.net.http.WebSocket w, ByteBuffer d, boolean last) { byte[] b = new byte[d.remaining()]; d.get(b); got.complete(b); return null; } }).get(5, TimeUnit.SECONDS);
            ws.sendBinary(ByteBuffer.wrap(new byte[] { (byte) 200 }), true); assertEquals(100, client(got.get(5, TimeUnit.SECONDS)).get("op"));
        } finally { http.stop(); jetty.stop(); }
    }
    static final class ServerConnectorHolder { static int port(org.eclipse.jetty.server.Server s) { return ((org.eclipse.jetty.server.ServerConnector) s.getConnectors()[0]).getLocalPort(); } }
}
