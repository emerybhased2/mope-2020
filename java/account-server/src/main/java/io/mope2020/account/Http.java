package io.mope2020.account;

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
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;

/** Account HTTP API (port of account-server/src/http.ts): /api/* for players, /internal/* for game servers, /admin/* for the dashboard. */
public final class Http {
    public record Opts(String internalSecret, String adminSecret, List<String> allowedOrigins, int rateWindowMs, int rateMax) {
        public Opts(String internalSecret, String adminSecret, List<String> allowedOrigins) { this(internalSecret, adminSecret, allowedOrigins, 60_000, 60); }
    }
    private static final ObjectMapper JSON = new ObjectMapper();
    private final Accounts acc; private final Opts o; private HttpServer http; private final Map<String, long[]> hits = new ConcurrentHashMap<>();
    public Http(Accounts acc, Opts o) { this.acc = acc; this.o = o; }

    private static boolean eq(String a, String b) { return a.length() == b.length() && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8)); }
    private boolean limited(String ip) {
        long t = System.currentTimeMillis(); long[] h = hits.compute(ip, (k, v) -> v == null || v[1] <= t ? new long[] { 0, t + o.rateWindowMs() } : v);
        if (hits.size() > 10_000) hits.values().removeIf(v -> v[1] <= t); synchronized (h) { return ++h[0] > o.rateMax(); }
    }
    public int listen(int port, String host) throws IOException { http = HttpServer.create(new InetSocketAddress(host, port), 0); http.setExecutor(Executors.newFixedThreadPool(16)); http.createContext("/", this::handle); http.start(); return http.getAddress().getPort(); }
    public void stop() { if (http != null) http.stop(0); }

    private void send(HttpExchange x, int st, Object body) throws IOException {
        var h = x.getResponseHeaders(); String origin = x.getRequestHeaders().getFirst("origin");
        h.set("content-type", "application/json"); h.set("cache-control", "no-store"); h.set("x-content-type-options", "nosniff");
        if (origin != null && (o.allowedOrigins().contains("*") || o.allowedOrigins().contains(origin))) { h.set("access-control-allow-origin", origin); h.set("vary", "Origin"); h.set("access-control-allow-headers", "authorization,content-type"); h.set("access-control-allow-methods", "GET,POST,PATCH,DELETE,OPTIONS"); }
        byte[] b = JSON.writeValueAsBytes(body); if (st == 204) { x.sendResponseHeaders(204, -1); x.close(); return; } x.sendResponseHeaders(st, b.length); x.getResponseBody().write(b); x.close();
    }
    private JsonNode body(HttpExchange x) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[4096]; int n; try (InputStream in = x.getRequestBody()) { while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); if (bo.size() > 16_384) throw new Errors.Account(413, "too_large"); } }
        if (bo.size() == 0) return JSON.createObjectNode(); try { JsonNode j = JSON.readTree(bo.toByteArray()); return j == null || j.isMissingNode() || !j.isObject() ? (j != null && j.isNull() ? JSON.createObjectNode() : j == null ? JSON.createObjectNode() : j) : j; } catch (IOException e) { throw new Errors.Account(400, "bad_json"); }
    }
    private static String text(JsonNode b, String k) { JsonNode v = b.get(k); return v == null ? null : v.isTextual() ? v.asText() : null; }
    private static String str(JsonNode b, String k) { JsonNode v = b.get(k); return v == null ? "undefined" : v.isTextual() ? v.asText() : v.toString(); }
    private static Map<String, String> query(String q) { Map<String, String> m = new HashMap<>(); if (q != null) for (String p : q.split("&")) { int i = p.indexOf('='); if (i > 0) m.put(URLDecoder.decode(p.substring(0, i), StandardCharsets.UTF_8), URLDecoder.decode(p.substring(i + 1), StandardCharsets.UTF_8)); } return m; }
    private static double numOr0(String s) { try { double d = Double.parseDouble(s); return Double.isNaN(d) ? 0 : d; } catch (Exception e) { return 0; } }

    private void handle(HttpExchange x) throws IOException {
        try {
            String method = x.getRequestMethod(); if (method.equals("OPTIONS")) { send(x, 204, Map.of()); return; }
            String path = x.getRequestURI().getPath(), route = method + " " + path; String ip = x.getRemoteAddress().getAddress().getHostAddress();
            String auth = x.getRequestHeaders().getFirst("authorization"); String bearer = auth == null ? null : auth.replaceFirst("(?i)^Bearer ", ""); if (bearer != null && bearer.isEmpty()) bearer = null;
            if (route.equals("GET /health")) { send(x, 200, Map.of("ok", true)); return; }
            if (route.startsWith("POST /internal/")) {
                if (o.internalSecret().isEmpty() || bearer == null || !eq(bearer, o.internalSecret())) throw new Errors.Account(401, "unauthenticated"); JsonNode b = body(x);
                if (path.equals("/internal/verify")) { var a = acc.authenticate(text(b, "token")); Map<String, Object> m = new LinkedHashMap<>(); m.put("id", a.id); m.put("nickname", a.profile.nickname); m.put("skin", a.profile.skin); m.put("skins", acc.skinMap(a)); send(x, 200, Map.of("account", m)); return; }
                if (path.equals("/internal/record")) { send(x, 200, Map.of("account", acc.recordGame(str(b, "accountId"), b))); return; }
                throw new Errors.Account(404, "not_found");
            }
            if (path.startsWith("/admin/")) {
                if (o.adminSecret() == null || o.adminSecret().isEmpty() || bearer == null || !eq(bearer, o.adminSecret())) throw new Errors.Account(401, "unauthenticated");
                String[] p = Arrays.stream(path.split("/")).filter(s -> !s.isEmpty()).toArray(String[]::new); JsonNode b = method.equals("POST") ? body(x) : JSON.createObjectNode(); Map<String, String> q = query(x.getRequestURI().getRawQuery());
                if (route.equals("GET /admin/stats")) { send(x, 200, acc.stats()); return; }
                if (route.equals("GET /admin/accounts")) { int off = (int) Math.max(0, numOr0(q.getOrDefault("offset", "0"))); double l = numOr0(q.getOrDefault("limit", "0")); int lim = (int) Math.min(200, Math.max(1, l == 0 ? 50 : l)); send(x, 200, acc.adminList(q.getOrDefault("q", ""), off, lim)); return; }
                if (p.length >= 3 && p[1].equals("accounts")) { String id = p[2], act = p.length > 3 ? p[3] : null;
                    if (method.equals("GET") && act == null) { send(x, 200, acc.adminGet(id)); return; }
                    if (method.equals("POST") && act != null) switch (act) {
                        case "ban": send(x, 200, acc.adminBan(id, b.get("reason"))); return; case "unban": send(x, 200, acc.adminUnban(id)); return; case "revoke-sessions": send(x, 200, acc.adminRevokeSessions(id)); return;
                        case "wallet": send(x, 200, acc.adminSetWallet(id, b.get("currency"), b.get("amount"))); return; case "grant": send(x, 200, acc.adminGrantItem(id, b.get("itemId"))); return; case "coins": send(x, 200, acc.adminSetCoins(id, b.get("coins"))); return; default: }
                    if (method.equals("DELETE") && act == null) { send(x, 200, acc.adminDelete(id)); return; } }
                throw new Errors.Account(404, "not_found");
            }
            if (limited(ip)) throw new Errors.Account(429, "rate_limited");
            switch (route) {
                case "POST /api/register": { JsonNode b = body(x); send(x, 201, Map.of("account", acc.register(b.get("username"), b.get("password")))); return; }
                case "POST /api/login": { JsonNode b = body(x); send(x, 200, acc.login(b.get("username"), b.get("password"))); return; }
                case "POST /api/logout": acc.logout(bearer); send(x, 200, Map.of("ok", true)); return;
                case "GET /api/me": { var a = acc.authenticate(bearer); Map<String, Object> m = new LinkedHashMap<>(); m.put("id", a.id); m.put("username", a.username); m.put("createdAt", a.createdAt); m.put("profile", a.profile); send(x, 200, Map.of("account", m)); return; }
                case "PATCH /api/profile": { var a = acc.authenticate(bearer); send(x, 200, Map.of("account", acc.updateProfile(a, body(x)))); return; }
                case "POST /api/password": { var a = acc.authenticate(bearer); JsonNode b = body(x); acc.changePassword(a, b.get("oldPassword"), b.get("newPassword")); send(x, 200, Map.of("ok", true)); return; }
                case "DELETE /api/account": { var a = acc.authenticate(bearer); JsonNode b = body(x); acc.deleteAccount(a, b.get("password")); send(x, 200, Map.of("ok", true)); return; }
                case "GET /api/store": send(x, 200, acc.shopView(acc.authenticate(bearer))); return;
                case "POST /api/store/purchase": { var a = acc.authenticate(bearer); send(x, 200, acc.shopPurchase(a, body(x).get("productId"))); return; }
                case "POST /api/store/packs/purchase": { var a = acc.authenticate(bearer); send(x, 200, acc.shopPack(a, body(x).get("sku"))); return; }
                case "POST /api/loadout/equip": { var a = acc.authenticate(bearer); send(x, 200, acc.shopEquip(a, body(x).get("itemId"))); return; }
                case "POST /api/loadout/unequip": { var a = acc.authenticate(bearer); send(x, 200, acc.shopUnequip(a, body(x).get("animal"))); return; }
                case "GET /api/leaderboard": send(x, 200, Map.of("top", acc.leaderboard(10))); return;
                default: throw new Errors.Account(404, "not_found");
            }
        } catch (Errors.Api e) { send(x, e.status, Map.of("error", e.code, "message", e.getMessage())); }
        catch (Throwable e) { e.printStackTrace(); send(x, 500, Map.of("error", "internal")); }
    }
}
