package io.mope2020.server;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.Executors;

/** Authenticated HTTP control port of a sandbox game server (env CONTROL_PORT + SANDBOX_SECRET). Never exposed on normal servers. Port of server/src/control.ts. */
public final class Control {
    private static final ObjectMapper JSON = Settings.JSON;
    private final Sandbox sb; private final String secret; private HttpServer http;
    public Control(GameServer srv, String secret, String dataDir) { this.sb = new Sandbox(srv, dataDir); this.secret = secret; sb.restoreSettings(); }
    public Sandbox sandbox() { return sb; }

    private static boolean eq(String a, String b) { return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8)) && a.length() == b.length(); }
    public int listen(int port, String host) throws IOException {
        http = HttpServer.create(new InetSocketAddress(host, port), 0); http.setExecutor(Executors.newFixedThreadPool(4));
        http.createContext("/", this::handle); http.start(); return http.getAddress().getPort();
    }
    public void stop() { if (http != null) http.stop(0); }
    private static void send(HttpExchange x, int status, Object o) throws IOException {
        byte[] b = JSON.writeValueAsBytes(o); x.getResponseHeaders().set("content-type", "application/json"); x.getResponseHeaders().set("cache-control", "no-store"); x.sendResponseHeaders(status, b.length); x.getResponseBody().write(b); x.close();
    }
    private static Map<String, Object> error(String m) { return Map.of("error", m); }

    private void handle(HttpExchange x) throws IOException {
        try {
            String auth = x.getRequestHeaders().getFirst("authorization"); String tok = auth == null ? "" : auth.replaceFirst("(?i)^Bearer ", "");
            if (secret.isEmpty() || tok.isEmpty() || !eq(tok, secret)) { send(x, 401, error("unauthorized")); return; }
            JsonNode b = JSON.createObjectNode(); String method = x.getRequestMethod(), path = x.getRequestURI().getPath();
            if (method.equals("POST")) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream(); try (InputStream in = x.getRequestBody()) { byte[] buf = new byte[4096]; int n; while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); if (bo.size() > 65536) { send(x, 413, error("too_large")); return; } } }
                String s = bo.toString(StandardCharsets.UTF_8); if (!s.isEmpty()) b = JSON.readTree(s);
            }
            Object[] r = route(method + " " + path, b, x.getRequestURI().getQuery());
            if (r == null) { send(x, 404, error("not_found")); return; }
            send(x, (Integer) r[0], r[1]);
        } catch (SandboxError e) { send(x, e.status, error(e.getMessage())); }
        catch (JsonProcessingException e) { send(x, 400, error("bad_json")); }
        catch (Throwable e) { e.printStackTrace(); send(x, 500, error("internal")); }
    }
    private static Object[] ok(int st, Object o) { return new Object[] { st, o }; }
    private static JsonNode f(JsonNode b, String k) { return b.get(k); }
    private Object[] route(String key, JsonNode b, String query) {
        switch (key) {
            case "GET /status": return ok(200, sb.status());
            case "POST /rules": return ok(200, Map.of("rules", sb.setRules(b)));
            case "POST /rules/reset": return ok(200, Map.of("rules", sb.resetRules()));
            case "POST /pause": return ok(200, Map.of("rules", sb.setRules(JSON.createObjectNode().put("paused", true))));
            case "POST /resume": return ok(200, Map.of("rules", sb.setRules(JSON.createObjectNode().put("paused", false))));
            case "POST /reset": return ok(200, sb.resetWorld(f(b, "seed")));
            case "GET /animals": return ok(200, Map.of("animals", sb.animals()));
            case "POST /spawn": return ok(201, sb.spawn(b));
            case "POST /despawn": return ok(200, sb.despawn(b));
            case "POST /animal/select": return ok(200, sb.select(f(b, "id"), f(b, "animal")));
            case "POST /animal/evolve": return ok(200, sb.evolve(f(b, "id"), f(b, "animal"), f(b, "force") != null && f(b, "force").isBoolean() && f(b, "force").asBoolean()));
            case "POST /player/upgrade": return ok(200, sb.upgrade(f(b, "id"), b));
            case "POST /player/apex": return ok(200, sb.apex(f(b, "id"), b));
            case "GET /player/choices": { String id = null; if (query != null) for (String p : query.split("&")) if (p.startsWith("id=")) id = p.substring(3); return ok(200, sb.choices(id == null ? JSON.getNodeFactory().numberNode(Double.NaN) : JSON.getNodeFactory().numberNode(parse(id)))); }
            case "POST /player/choose": return ok(200, sb.choose(f(b, "id"), f(b, "pick")));
            case "GET /ai/types": return ok(200, sb.aiTypes());
            case "POST /ai/spawn": return ok(201, sb.spawnAi(b));
            case "POST /animal/devolve": return ok(200, sb.devolve(f(b, "id")));
            case "POST /animal-config": return ok(200, sb.setAnimalConfig(f(b, "animal"), b));
            case "POST /animal-config/reset": return ok(200, sb.resetAnimalConfig(f(b, "animal")));
            case "GET /world": return ok(200, sb.worldInfo());
            case "POST /world/generate": return ok(200, sb.generate(b));
            case "POST /environment": return ok(200, Map.of("environment", sb.setEnvironment(b)));
            case "POST /environment/reset": return ok(200, Map.of("environment", sb.resetEnvironment()));
            case "POST /biome/food": return ok(200, sb.setBiomeFood(f(b, "biome"), f(b, "multiplier")));
            case "POST /food/spawn": return ok(201, sb.spawnFood(b));
            case "POST /food/clear": return ok(200, sb.clearFood(b));
            case "POST /food/rescatter": return ok(200, sb.rescatterFood());
            case "POST /ai/population": return ok(200, sb.setAiPopulation(f(b, "perBiome")));
            case "GET /audit": { List<Object> a; synchronized (sb.audit) { a = new ArrayList<>(); for (var e : sb.audit) a.add(auditMap(e)); } return ok(200, Map.of("audit", a)); }
            case "POST /command": return ok(200, Map.of("result", sb.command(f(b, "line"))));
            case "GET /player": { String id = null; if (query != null) for (String p : query.split("&")) if (p.startsWith("id=")) id = p.substring(3); return ok(200, sb.playerInfo(id == null ? JSON.getNodeFactory().numberNode(Double.NaN) : JSON.getNodeFactory().numberNode(parse(id)))); }
            case "POST /player/xp": return ok(200, sb.setXp(f(b, "id"), b));
            case "POST /player/health": return ok(200, sb.setHealth(f(b, "id"), f(b, "hp")));
            case "POST /player/heal": return ok(200, sb.heal(f(b, "id")));
            case "POST /player/kill": return ok(200, sb.kill(f(b, "id")));
            case "POST /player/revive": return ok(200, sb.revive(f(b, "id")));
            case "POST /player/god": return ok(200, sb.setGod(f(b, "id"), f(b, "on")));
            case "POST /player/freeze": return ok(200, sb.setFrozen(f(b, "id"), f(b, "on")));
            case "POST /player/teleport": return ok(200, sb.teleport(f(b, "id"), b));
            case "POST /player/kick": return ok(200, sb.kick(f(b, "id")));
            case "GET /settings": return ok(200, sb.getSettings());
            case "POST /settings": return ok(200, Map.of("settings", sb.applySettings(b)));
            case "POST /settings/reset": return ok(200, Map.of("settings", sb.resetSettings()));
            case "GET /settings/presets": return ok(200, sb.listPresets());
            case "POST /settings/presets/save": return ok(201, sb.savePreset(f(b, "name")));
            case "POST /settings/presets/load": return ok(200, Map.of("settings", sb.loadPreset(f(b, "name"))));
            case "POST /settings/presets/delete": return ok(200, sb.deletePreset(f(b, "name")));
            default: return null;
        }
    }
    private static double parse(String s) { try { return Double.parseDouble(s); } catch (Exception e) { return Double.NaN; } }
    private static Map<String, Object> auditMap(Sandbox.AuditEntry e) { Map<String, Object> m = new LinkedHashMap<>(); m.put("at", e.at()); m.put("action", e.action()); m.put("args", e.args()); m.put("ok", e.ok()); if (e.ok()) m.put("result", e.result()); else m.put("error", e.error()); return m; }
}
