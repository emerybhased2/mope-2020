package io.mope2020.dashboard;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.LongSupplier;
import java.util.regex.*;

/**
 * Central admin dashboard (port of admin-dashboard/src/server.ts): one authenticated web UI + API in front of the master server, the region manager,
 * the account server and every sandbox control API. The browser never sees any backend secret.
 */
public final class Dashboard {
    public record Backend(String url, String secret) {}
    public record Resp(int status, JsonNode json) {}
    /** backend HTTP; throws when unreachable */
    public interface Fetcher { Resp fetch(String url, String method, String auth, String body, int timeoutMs) throws Exception; }
    public static final class Opts {
        public String user = "admin", password = ""; public Backend master, region, accounts; public String sandboxHost = "127.0.0.1", sandboxSecret = "";
        public Path publicDir; public boolean secureCookie; public long sessionMs = 8 * 3600_000L; public Fetcher fetch; public LongSupplier now = System::currentTimeMillis;
    }
    private static final ObjectMapper J = new ObjectMapper();
    private static final Pattern ID = Pattern.compile("^[\\w.-]{1,64}$"), SID = Pattern.compile("(?:^|;\\s*)sid=([\\w-]+)");
    private record Rule(String method, Pattern re) {}
    private static Rule r(String m, String re) { return new Rule(m, Pattern.compile(re)); }
    private static final List<Rule> SANDBOX_ALLOW = List.of(r("GET", "^/(status|animals|world|audit|settings|settings/presets|player)$"),
        r("POST", "^/(rules|rules/reset|pause|resume|reset|spawn|despawn|animal/(select|evolve|devolve)|animal-config|animal-config/reset|world/generate|environment|environment/reset|biome/food|food/(spawn|clear|rescatter)|ai/population|command|player/(xp|health|heal|kill|revive|god|freeze|teleport|kick)|settings|settings/reset|settings/presets/(save|load|delete))$"));
    private static final List<Rule> REGION_ALLOW = List.of(r("GET", "^/instances$"), r("POST", "^/instances$"), r("POST", "^/instances/[\\w.-]+/(start|stop|restart)$"), r("DELETE", "^/instances/[\\w.-]+$"), r("POST", "^/regions/[\\w .-]+/rolling-restart$"));
    private static final List<Rule> ACCOUNT_ALLOW = List.of(r("GET", "^/admin/(stats|accounts)$"), r("GET", "^/admin/accounts/[\\w-]+$"), r("POST", "^/admin/accounts/[\\w-]+/(ban|unban|revoke-sessions|coins|wallet|grant)$"), r("DELETE", "^/admin/accounts/[\\w-]+$"));
    private static boolean allowed(List<Rule> rules, String m, String p) { for (Rule x : rules) if (x.method.equals(m) && x.re.matcher(p).find()) return true; return false; }
    private static final Map<String, String[]> STATIC = Map.of("/", new String[] { "index.html", "text/html; charset=utf-8" }, "/app.js", new String[] { "app.js", "text/javascript; charset=utf-8" }, "/style.css", new String[] { "style.css", "text/css; charset=utf-8" });
    private static final Map<String, String> SEC = Map.of("x-content-type-options", "nosniff", "x-frame-options", "DENY", "referrer-policy", "no-referrer",
        "content-security-policy", "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

    private final Opts o; private final Fetcher f; private final LongSupplier now; private final SecureRandom rng = new SecureRandom();
    private final Map<String, long[]> sessionExp = new ConcurrentHashMap<>(); private final Map<String, String> sessionCsrf = new ConcurrentHashMap<>(); private final Map<String, List<Long>> fails = new ConcurrentHashMap<>();
    public final List<Map<String, Object>> audit = Collections.synchronizedList(new ArrayList<>()); private volatile long instAt = -1; private volatile JsonNode instList; private HttpServer http;

    public Dashboard(Opts o) { this.o = o; this.f = o.fetch != null ? o.fetch : realFetcher(); this.now = o.now; }
    private static boolean eq(String a, String b) { byte[] x = a.getBytes(StandardCharsets.UTF_8), y = b.getBytes(StandardCharsets.UTF_8); return x.length == y.length && MessageDigest.isEqual(x, y); }
    private String token(int n) { byte[] b = new byte[n]; rng.nextBytes(b); return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }

    public static Fetcher realFetcher() {
        HttpClient c = HttpClient.newHttpClient();
        return (url, method, auth, body, timeout) -> { var b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofMillis(timeout)).header("authorization", auth).header("content-type", "application/json");
            b.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)); var r = c.send(b.build(), HttpResponse.BodyHandlers.ofString());
            JsonNode j; try { j = J.readTree(r.body()); if (j == null || j.isMissingNode()) j = J.createObjectNode(); } catch (Exception e) { j = J.createObjectNode(); } return new Resp(r.statusCode(), j); };
    }
    private static JsonNode obj(Object... kv) { var o = J.createObjectNode(); for (int i = 0; i < kv.length; i += 2) o.set((String) kv[i], J.valueToTree(kv[i + 1])); return o; }
    private Resp call(Backend b, String method, String p, JsonNode body, int timeout) {
        if (b == null) return new Resp(503, obj("error", "backend_not_configured"));
        try { return f.fetch(b.url().replaceAll("/$", "") + p, method, "Bearer " + b.secret(), body == null || method.equals("GET") ? null : J.writeValueAsString(body), timeout); }
        catch (Exception e) { return new Resp(502, obj("error", "backend_unreachable", "message", String.valueOf(e.getMessage()))); }
    }
    private synchronized JsonNode instances() {
        if (instList != null && now.getAsLong() - instAt < 3000) return instList;
        Resp r = call(o.region, "GET", "/instances", null, 5000); JsonNode l = r.status == 200 && r.json.has("instances") ? r.json.get("instances") : J.createArrayNode(); instList = l; instAt = now.getAsLong(); return l;
    }
    private Resp sandbox(String id, String method, String p, JsonNode body) {
        for (JsonNode i : instances()) if (i.path("id").asText().equals(id) && i.path("mode").asText().equals("sandbox") && i.hasNonNull("controlPort") && i.get("controlPort").asInt() != 0)
            return call(new Backend("http://" + o.sandboxHost + ":" + i.get("controlPort").asInt(), o.sandboxSecret), method, p, body, 15000);
        return new Resp(404, obj("error", "unknown_sandbox"));
    }

    public int listen(int port, String host) throws IOException { http = HttpServer.create(new InetSocketAddress(host, port), 0); http.setExecutor(Executors.newCachedThreadPool()); http.createContext("/", this::handle); http.start(); return http.getAddress().getPort(); }
    public void stop() { if (http != null) http.stop(0); }

    private void send(HttpExchange x, int st, Object body, String... extra) throws IOException {
        var h = x.getResponseHeaders(); h.set("content-type", "application/json"); h.set("cache-control", "no-store"); SEC.forEach(h::set); for (int i = 0; i < extra.length; i += 2) h.set(extra[i], extra[i + 1]);
        byte[] b = J.writeValueAsBytes(body); x.sendResponseHeaders(st, b.length); x.getResponseBody().write(b); x.close();
    }
    private static String filter(String q) { return q == null ? "" : ("?" + q).replaceAll("[^\\w?=&%.-]", ""); }

    private void handle(HttpExchange x) throws IOException {
        String ip = x.getRemoteAddress().getAddress().getHostAddress();
        try {
            String method = x.getRequestMethod(), path = x.getRequestURI().getRawPath(), rawQuery = x.getRequestURI().getRawQuery();
            String[] st = method.equals("GET") ? STATIC.get(path) : null;
            if (st != null) { byte[] b; try { b = Files.readAllBytes(o.publicDir.resolve(st[0])); } catch (IOException e) { send(x, 404, obj("error", "not_found")); return; }
                var h = x.getResponseHeaders(); h.set("content-type", st[1]); h.set("cache-control", "no-cache"); SEC.forEach(h::set); x.sendResponseHeaders(200, b.length); x.getResponseBody().write(b); x.close(); return; }
            if (!path.startsWith("/api/")) { send(x, 404, obj("error", "not_found")); return; }
            JsonNode body = J.createObjectNode();
            if (method.equals("POST") || method.equals("DELETE")) { ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n; try (InputStream in = x.getRequestBody()) { while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); if (bo.size() > 262144) { send(x, 413, obj("error", "too_large")); return; } } }
                if (bo.size() > 0) { try { body = J.readTree(bo.toByteArray()); if (body == null || body.isMissingNode()) body = J.createObjectNode(); } catch (IOException e) { send(x, 400, obj("error", "bad_json")); return; } } }

            if (method.equals("POST") && path.equals("/api/login")) {
                long t = now.getAsLong(); List<Long> recent = new ArrayList<>(); for (long v : fails.getOrDefault(ip, List.of())) if (t - v < 60000) recent.add(v); if (recent.size() >= 5) { send(x, 429, obj("error", "rate_limited")); return; }
                boolean ok = body.path("user").isTextual() && body.path("password").isTextual() && !o.password.isEmpty() && eq(body.get("user").asText(), o.user) && eq(body.get("password").asText(), o.password);
                if (!ok) { recent.add(t); fails.put(ip, recent); send(x, 401, obj("error", "invalid_credentials")); return; }
                fails.remove(ip); String sid = token(32), csrf = token(16); sessionExp.put(sid, new long[] { t + o.sessionMs }); sessionCsrf.put(sid, csrf);
                send(x, 200, obj("csrf", csrf), "set-cookie", "sid=" + sid + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + (o.sessionMs / 1000) + (o.secureCookie ? "; Secure" : "")); return;
            }
            String cookie = x.getRequestHeaders().getFirst("cookie"); Matcher cm = SID.matcher(cookie == null ? "" : cookie); String sid = cm.find() ? cm.group(1) : null; long[] exp = sid == null ? null : sessionExp.get(sid);
            if (exp == null || exp[0] <= now.getAsLong()) { if (sid != null) { sessionExp.remove(sid); sessionCsrf.remove(sid); } send(x, 401, obj("error", "unauthenticated")); return; }
            String csrf = sessionCsrf.get(sid); String hdr = x.getRequestHeaders().getFirst("x-csrf-token");
            if (!method.equals("GET") && !eq(hdr == null ? "" : hdr, csrf)) { send(x, 403, obj("error", "bad_csrf")); return; }
            String rest = path.substring(5); String[] seg = rest.split("/", -1);
            final JsonNode fbody = body;
            java.util.function.Function<Resp, Object> done = rs -> { try {
                if (!method.equals("GET")) { Map<String, Object> a = new LinkedHashMap<>(); a.put("at", now.getAsLong()); a.put("ip", ip); a.put("method", method); a.put("path", path); a.put("status", rs.status); audit.add(a); if (audit.size() > 200) audit.remove(0);
                    System.out.println(J.writeValueAsString(Map.of("dashboard", "action", "ip", ip, "method", method, "path", path, "status", rs.status))); }
                send(x, rs.status, rs.json); } catch (IOException e) { throw new UncheckedIOException(e); } return null; };

            if (method.equals("POST") && rest.equals("logout")) { sessionExp.remove(sid); sessionCsrf.remove(sid); send(x, 200, obj("ok", true), "set-cookie", "sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"); return; }
            if (method.equals("GET") && rest.equals("session")) { send(x, 200, obj("ok", true, "csrf", csrf, "backends", obj("master", o.master != null, "region", o.region != null, "accounts", o.accounts != null))); return; }
            if (method.equals("GET") && rest.equals("audit")) { send(x, 200, obj("audit", new ArrayList<>(audit))); return; }
            if (method.equals("GET") && rest.equals("overview")) { send(x, 200, overview()); return; }
            if (method.equals("POST") && rest.equals("master/drain")) {
                if (!body.path("id").isTextual() || !ID.matcher(body.get("id").asText()).find() || !body.path("on").isBoolean()) { send(x, 400, obj("error", "bad_request")); return; }
                done.apply(call(o.master, "POST", "/admin/drain", obj("id", body.get("id").asText(), "on", body.get("on").asBoolean()), 5000)); return; }
            if (seg[0].equals("region")) { StringBuilder p = new StringBuilder(); for (int i = 1; i < seg.length; i++) p.append('/').append(URLDecoder.decode(seg[i].replace("+", "%2B"), StandardCharsets.UTF_8)); String pp = p.length() == 0 ? "/" : p.toString();
                if (!allowed(REGION_ALLOW, method, pp)) { send(x, 404, obj("error", "not_found")); return; } synchronized (this) { instList = null; } done.apply(call(o.region, method, pp, method.equals("GET") ? null : fbody, 60000)); return; }
            if (seg[0].equals("accounts")) { String pp = "/admin/" + String.join("/", Arrays.copyOfRange(seg, 1, seg.length));
                if (!allowed(ACCOUNT_ALLOW, method, pp)) { send(x, 404, obj("error", "not_found")); return; } done.apply(call(o.accounts, method, pp + filter(rawQuery), method.equals("GET") ? null : fbody, 5000)); return; }
            if (seg[0].equals("sandbox") && seg.length > 1 && ID.matcher(seg[1]).find()) { String pp = "/" + String.join("/", Arrays.copyOfRange(seg, 2, seg.length));
                if (!allowed(SANDBOX_ALLOW, method, pp)) { send(x, 404, obj("error", "not_found")); return; } done.apply(sandbox(seg[1], method, pp + (method.equals("GET") ? filter(rawQuery) : ""), method.equals("GET") ? null : fbody)); return; }
            send(x, 404, obj("error", "not_found"));
        } catch (Throwable e) { e.printStackTrace(); send(x, 500, obj("error", "internal")); }
    }

    private Object overview() throws IOException {
        var ex = ForkJoinPool.commonPool(); CompletableFuture<Resp> m = CompletableFuture.supplyAsync(() -> call(o.master, "GET", "/servers", null, 5000), ex), rg = CompletableFuture.supplyAsync(() -> call(o.region, "GET", "/instances", null, 5000), ex), ac = CompletableFuture.supplyAsync(() -> call(o.accounts, "GET", "/admin/stats", null, 5000), ex);
        Resp master = m.join(), region = rg.join(), accounts = ac.join(); JsonNode list = region.status == 200 && region.json.has("instances") ? region.json.get("instances") : J.createArrayNode();
        synchronized (this) { instList = list; instAt = now.getAsLong(); }
        List<CompletableFuture<JsonNode>> sbs = new ArrayList<>();
        for (JsonNode i : list) if (i.path("mode").asText().equals("sandbox") && i.path("state").asText().equals("running")) { String id = i.path("id").asText();
            sbs.add(CompletableFuture.supplyAsync(() -> { Resp r = sandbox(id, "GET", "/status", null); var n = J.createObjectNode(); n.put("id", id); n.put("ok", r.status == 200);
                if (r.status == 200) { var s = J.createObjectNode(); s.set("tick", r.json.get("tick")); s.set("seed", r.json.get("seed")); s.set("rules", r.json.get("rules")); s.put("players", r.json.path("players").size()); s.set("food", r.json.get("food")); s.set("ai", r.json.get("ai")); s.set("connections", r.json.get("connections")); n.set("status", s); }
                else n.put("error", r.json.path("error").asText("http_" + r.status)); return n; }, ex)); }
        ArrayNode sb = J.createArrayNode(); for (var fut : sbs) sb.add(fut.join());
        var out = J.createObjectNode(); out.set("master", part(master, "servers")); out.set("instances", part(region, "instances")); out.set("accounts", part(accounts, "")); out.set("sandboxes", sb); return out;
    }
    private static JsonNode part(Resp r, String k) {
        var n = J.createObjectNode(); if (r.status == 200) { n.put("ok", true); n.set("data", !k.isEmpty() && r.json.hasNonNull(k) ? r.json.get(k) : r.json); } else { n.put("ok", false); n.put("error", r.json.hasNonNull("error") ? r.json.get("error").asText() : "http_" + r.status); } return n;
    }
}
