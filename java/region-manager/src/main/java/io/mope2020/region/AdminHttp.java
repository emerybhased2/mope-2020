package io.mope2020.region;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.Executors;

/** Admin API (bearer ADMIN_SECRET): GET /instances, POST /instances {region,instance,start}, POST /instances/:id/{start,stop,restart}, DELETE /instances/:id, POST /regions/:id/rolling-restart */
public final class AdminHttp {
    private static final ObjectMapper J = new ObjectMapper(); private final Manager m; private final String secret; private HttpServer http;
    public AdminHttp(Manager m, String adminSecret) { this.m = m; this.secret = adminSecret; }
    private static boolean eq(String a, String b) { return a.length() == b.length() && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8)); }
    public int listen(int port, String host) throws IOException { http = HttpServer.create(new InetSocketAddress(host, port), 0); http.setExecutor(Executors.newCachedThreadPool()); http.createContext("/", this::handle); http.start(); return http.getAddress().getPort(); }
    public void stop() { if (http != null) http.stop(0); }
    private static void send(HttpExchange x, int s, Object o) throws IOException { byte[] b = J.writeValueAsBytes(o); x.getResponseHeaders().set("content-type", "application/json"); x.getResponseHeaders().set("cache-control", "no-store"); x.sendResponseHeaders(s, b.length); x.getResponseBody().write(b); x.close(); }
    private void handle(HttpExchange x) throws IOException {
        try {
            String method = x.getRequestMethod(), path = x.getRequestURI().getPath(); String a = x.getRequestHeaders().getFirst("authorization"), tok = a == null ? "" : a.replaceFirst("(?i)^Bearer ", "");
            if (method.equals("GET") && path.equals("/health")) { send(x, 200, Map.of("ok", true)); return; }
            if (secret.isEmpty() || tok.isEmpty() || !eq(tok, secret)) { send(x, 401, Map.of("error", "unauthorized")); return; }
            JsonNode body = J.createObjectNode();
            if (method.equals("POST")) { ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[2048]; int n; try (InputStream in = x.getRequestBody()) { while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); if (bo.size() > 8192) { send(x, 413, Map.of("error", "too_large")); return; } } } if (bo.size() > 0) body = J.readTree(bo.toByteArray()); }
            String[] p = Arrays.stream(path.split("/")).filter(s -> !s.isEmpty()).toArray(String[]::new);
            boolean graceful = !(body.has("graceful") && body.get("graceful").isBoolean() && !body.get("graceful").asBoolean());
            if (method.equals("GET") && p.length == 1 && p[0].equals("instances")) { send(x, 200, Map.of("instances", m.list())); return; }
            if (method.equals("POST") && p.length == 1 && p[0].equals("instances")) { var i = m.add(body.has("region") ? body.get("region").asText() : "undefined", body.get("instance")); if (body.has("start") && body.get("start").asBoolean()) m.start(i.cfg.id()); send(x, 201, Map.of("instances", m.list())); return; }
            if (method.equals("POST") && p.length == 3 && p[0].equals("instances") && p[2].equals("start")) { m.start(p[1]); send(x, 200, Map.of("instances", m.list())); return; }
            if (method.equals("POST") && p.length == 3 && p[0].equals("instances") && p[2].equals("stop")) { m.stop(p[1], graceful); send(x, 200, Map.of("instances", m.list())); return; }
            if (method.equals("POST") && p.length == 3 && p[0].equals("instances") && p[2].equals("restart")) { m.restart(p[1], graceful); send(x, 200, Map.of("instances", m.list())); return; }
            if (method.equals("DELETE") && p.length == 2 && p[0].equals("instances")) { m.remove(p[1]); send(x, 200, Map.of("instances", m.list())); return; }
            if (method.equals("POST") && p.length == 3 && p[0].equals("regions") && p[2].equals("rolling-restart")) { Thread t = new Thread(() -> { try { m.rollingRestart(p[1], 15_000); } catch (Exception e) { } }, "rolling-restart"); t.setDaemon(true); t.start(); send(x, 202, Map.of("started", true)); return; }
            send(x, 404, Map.of("error", "not_found"));
        } catch (ConfigError e) { send(x, 400, Map.of("error", e.getMessage())); }
        catch (JsonProcessingException e) { send(x, 400, Map.of("error", "bad_json")); }
        catch (Throwable e) { e.printStackTrace(); send(x, 500, Map.of("error", "internal")); }
    }
}
