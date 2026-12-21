package io.mope2020.master;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.Executors;

/** Master HTTP API (port of master-server/src/http.ts): server list, matchmaking, client config.js, registration, drain. */
public final class MasterHttp {
    public record Opts(String secret, String adminSecret, List<String> allowedOrigins, Map<String, Object> clientConfig) {}
    private static final ObjectMapper JSON = new ObjectMapper();
    private final Registry reg; private final Opts o; private HttpServer http;
    public MasterHttp(Registry reg, Opts o) { this.reg = reg; this.o = o; }

    private static boolean eq(String a, String b) { return a.length() == b.length() && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8)); }
    public int listen(int port, String host) throws IOException {
        http = HttpServer.create(new InetSocketAddress(host, port), 0); http.setExecutor(Executors.newFixedThreadPool(8)); http.createContext("/", this::handle); http.start(); return http.getAddress().getPort();
    }
    public void stop() { if (http != null) http.stop(0); }

    Map<String, Object> view(Registry.GameServer s) {
        Map<String, Object> m = new LinkedHashMap<>(); m.put("id", s.id); m.put("name", s.name); m.put("region", s.region); m.put("mode", s.mode); m.put("host", s.host); m.put("ipv4", s.ipv4); m.put("port", s.port); m.put("wssPort", s.wssPort);
        m.put("players", s.players); m.put("capacity", s.capacity); m.put("status", s.status.name()); m.put("joinable", reg.joinable(s)); return m;
    }
    private void send(HttpExchange x, int st, Object body, String type) throws IOException {
        String origin = x.getRequestHeaders().getFirst("origin"); var h = x.getResponseHeaders(); h.set("content-type", type); h.set("cache-control", "no-store");
        if (origin != null && (o.allowedOrigins.contains("*") || o.allowedOrigins.contains(origin))) { h.set("access-control-allow-origin", origin); h.set("vary", "Origin"); h.set("access-control-allow-headers", "authorization,content-type"); }
        byte[] b = (type.equals("application/json") ? JSON.writeValueAsString(body) : String.valueOf(body)).getBytes(StandardCharsets.UTF_8);
        if (st == 204) { x.sendResponseHeaders(204, -1); x.close(); return; }
        x.sendResponseHeaders(st, b.length); x.getResponseBody().write(b); x.close();
    }
    private JsonNode body(HttpExchange x) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[2048]; int n; try (InputStream in = x.getRequestBody()) { while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); if (bo.size() > 8192) throw new RegistryError(413, "too_large"); } }
        if (bo.size() == 0) return JSON.createObjectNode(); try { JsonNode j = JSON.readTree(bo.toByteArray()); return j == null || j.isMissingNode() ? JSON.createObjectNode() : j; } catch (IOException e) { throw new RegistryError(400, "bad_json"); }
    }
    private static Map<String, String> query(String q) { Map<String, String> m = new HashMap<>(); if (q != null) for (String p : q.split("&")) { int i = p.indexOf('='); if (i > 0) m.put(URLDecoder.decode(p.substring(0, i), StandardCharsets.UTF_8), URLDecoder.decode(p.substring(i + 1), StandardCharsets.UTF_8)); } return m; }
    private void need(HttpExchange x, String secret) { String a = x.getRequestHeaders().getFirst("authorization"); String t = a == null ? "" : a.replaceFirst("(?i)^Bearer ", ""); if (secret.isEmpty() || t.isEmpty() || !eq(t, secret)) throw new RegistryError(401, "unauthorized"); }
    private static String idOf(JsonNode b) { return b.has("id") ? (b.get("id").isTextual() ? b.get("id").asText() : b.get("id").toString()) : "undefined"; }

    private void handle(HttpExchange x) throws IOException {
        try {
            if (x.getRequestMethod().equals("OPTIONS")) { send(x, 204, Map.of(), "application/json"); return; }
            String key = x.getRequestMethod() + " " + x.getRequestURI().getPath(); Map<String, String> q = query(x.getRequestURI().getRawQuery()); reg.sweep();
            switch (key) {
                case "GET /health": send(x, 200, Map.of("ok", true, "servers", reg.servers.size()), "application/json"); return;
                case "GET /servers": { List<Object> l = new ArrayList<>(); for (var s : reg.list()) l.add(view(s)); send(x, 200, Map.of("total", reg.totalPlayers(), "servers", l), "application/json"); return; }
                case "GET /matchmake": {
                    List<String> ex = new ArrayList<>(); for (String e : q.getOrDefault("exclude", "").split(",")) if (!e.isEmpty()) ex.add(e);
                    var s = reg.matchmake(q.get("region"), ex, "sandbox".equals(q.get("mode")) ? "sandbox" : "normal");
                    if (s != null) send(x, 200, Map.of("server", view(s)), "application/json"); else send(x, 503, Map.of("error", "no_server_available"), "application/json"); return; }
                case "GET /config.js": {
                    List<Object> servers = new ArrayList<>(); for (var s : reg.list()) if (s.status != Registry.Status.offline) { Map<String, Object> m = new LinkedHashMap<>(); m.put("name", s.name); m.put("host", s.host); m.put("region", s.region); servers.add(m); }
                    Map<String, Object> cfg = new LinkedHashMap<>(o.clientConfig); cfg.put("servers", servers); send(x, 200, "window.MOPE_CONFIG=" + JSON.writeValueAsString(cfg) + ";", "application/javascript"); return; }
                case "POST /register": need(x, o.secret); send(x, 200, Map.of("server", view(reg.register(body(x)))), "application/json"); return;
                case "POST /heartbeat": { need(x, o.secret); JsonNode b = body(x); send(x, 200, Map.of("server", view(reg.heartbeat(idOf(b), b.get("players")))), "application/json"); return; }
                case "POST /deregister": { need(x, o.secret); send(x, 200, Map.of("removed", reg.deregister(idOf(body(x)))), "application/json"); return; }
                case "POST /admin/drain": { need(x, o.adminSecret); JsonNode b = body(x); boolean on = !(b.has("on") && b.get("on").isBoolean() && !b.get("on").asBoolean()); send(x, 200, Map.of("server", view(reg.setDraining(idOf(b), on))), "application/json"); return; }
                default: throw new RegistryError(404, "not_found");
            }
        } catch (RegistryError e) { send(x, e.status, Map.of("error", e.code), "application/json"); }
        catch (Throwable e) { e.printStackTrace(); send(x, 500, Map.of("error", "internal"), "application/json"); }
    }
}
