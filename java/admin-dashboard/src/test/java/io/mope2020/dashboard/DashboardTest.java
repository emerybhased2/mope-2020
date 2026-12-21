package io.mope2020.dashboard;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.common.Repo;
import java.net.URI;
import java.net.http.*;
import java.util.*;
import java.util.function.Function;
import org.junit.jupiter.api.Test;

/** Port of admin-dashboard/test/dashboard.test.ts (backends are faked at the Fetcher seam). */
class DashboardTest {
    static final ObjectMapper J = new ObjectMapper(); static final HttpClient H = HttpClient.newHttpClient();
    record Rec(String url, String method, String auth, JsonNode body) {}
    static JsonNode js(String s) { try { return J.readTree(s); } catch (Exception e) { throw new RuntimeException(e); } }
    static Dashboard.Resp ok(String json) { return new Dashboard.Resp(200, js(json)); }
    static Dashboard.Resp defaults(Rec r) {
        return switch (r.url) {
            case "http://m/servers" -> ok("{\"servers\":[{\"id\":\"eu-1\",\"name\":\"EU\",\"region\":\"EU\",\"mode\":\"normal\",\"host\":\"h\",\"port\":1,\"players\":3,\"capacity\":50,\"status\":\"online\"}]}");
            case "http://r/instances" -> ok("{\"instances\":[{\"id\":\"eu-1\",\"mode\":\"normal\",\"state\":\"running\",\"port\":7020},{\"id\":\"sb-1\",\"mode\":\"sandbox\",\"state\":\"running\",\"controlPort\":7130,\"port\":7030}]}");
            case "http://a/admin/stats" -> ok("{\"accounts\":4,\"banned\":1,\"activeLastDay\":2}");
            case "http://sbhost:7130/status" -> ok("{\"tick\":9,\"seed\":1,\"rules\":{\"paused\":false},\"players\":[{},{}],\"food\":5,\"ai\":2,\"connections\":1}");
            default -> ok("{\"echoed\":\"" + r.url + "\"}");
        };
    }
    static final class Rig { String base; Dashboard d; final List<Rec> log = Collections.synchronizedList(new ArrayList<>()); long[] t = { 1000 }; void close() { d.stop(); } boolean saw(String url, String method) { return log.stream().anyMatch(r -> r.url.equals(url) && r.method.equals(method)); } }
    interface Cfg { void apply(Dashboard.Opts o); }
    static Rig boot(Cfg cfg, Function<Rec, Dashboard.Resp> backend) throws Exception {
        Rig rig = new Rig(); var o = new Dashboard.Opts(); o.password = "correct horse battery"; o.master = new Dashboard.Backend("http://m", "MSEC"); o.region = new Dashboard.Backend("http://r", "RSEC"); o.accounts = new Dashboard.Backend("http://a", "ASEC");
        o.sandboxHost = "sbhost"; o.sandboxSecret = "SBSEC"; o.publicDir = Repo.ROOT.resolve("admin-dashboard/public"); o.now = () -> rig.t[0];
        o.fetch = (url, method, auth, body, timeout) -> { Rec r = new Rec(url, method, auth, body == null ? null : js(body)); rig.log.add(r); Dashboard.Resp x = backend == null ? null : backend.apply(r); return x != null ? x : defaults(r); };
        if (cfg != null) cfg.apply(o); rig.d = new Dashboard(o); rig.base = "http://127.0.0.1:" + rig.d.listen(0, "127.0.0.1"); return rig;
    }
    record S(String cookie, String csrf, String setCookie) {}
    static HttpResponse<String> raw(String m, String url, String body, String... hdr) throws Exception {
        var b = HttpRequest.newBuilder(URI.create(url)); for (int i = 0; i < hdr.length; i += 2) b.header(hdr[i], hdr[i + 1]); b.method(m, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)); return H.send(b.build(), HttpResponse.BodyHandlers.ofString());
    }
    static S login(String base, String pw) throws Exception {
        var r = raw("POST", base + "/api/login", "{\"user\":\"admin\",\"password\":\"" + pw + "\"}"); String sc = r.headers().firstValue("set-cookie").orElse(""); var mt = java.util.regex.Pattern.compile("sid=([\\w-]+)").matcher(sc); mt.find();
        return new S("sid=" + mt.group(1), js(r.body()).get("csrf").asText(), sc);
    }
    static S login(String base) throws Exception { return login(base, "correct horse battery"); }
    static HttpResponse<String> call(String base, S s, String m, String p, String body, String csrf) throws Exception { return raw(m, base + "/api" + p, body, "cookie", s.cookie, "x-csrf-token", csrf); }
    static HttpResponse<String> call(String base, S s, String m, String p, String body) throws Exception { return call(base, s, m, p, body, s.csrf); }

    @Test void staticUiAndHeaders() throws Exception {
        var s = boot(null, null); try {
            var r = raw("GET", s.base + "/", null); assertEquals(200, r.statusCode()); assertTrue(r.body().contains("mopeio-2020 admin")); assertTrue(r.headers().firstValue("content-security-policy").get().contains("default-src 'self'")); assertEquals("DENY", r.headers().firstValue("x-frame-options").get());
            assertEquals(200, raw("GET", s.base + "/app.js", null).statusCode()); assertEquals(404, raw("GET", s.base + "/../package.json", null).statusCode()); assertEquals(404, raw("GET", s.base + "/nope", null).statusCode());
        } finally { s.close(); }
    }
    @Test void authCsrfExpiry() throws Exception {
        var s = boot(o -> { o.sessionMs = 5000; o.secureCookie = true; }, null); try {
            assertEquals(401, raw("GET", s.base + "/api/overview", null).statusCode()); assertEquals(401, raw("POST", s.base + "/api/login", "{\"user\":\"admin\",\"password\":\"x\"}").statusCode());
            var a = login(s.base); assertTrue(a.setCookie.contains("HttpOnly")); assertTrue(a.setCookie.contains("SameSite=Strict")); assertTrue(a.setCookie.contains("Secure"));
            assertEquals(200, call(s.base, a, "GET", "/session", null).statusCode()); assertEquals(403, call(s.base, a, "POST", "/master/drain", "{\"id\":\"eu-1\",\"on\":true}", "wrong").statusCode()); assertEquals(403, call(s.base, a, "POST", "/master/drain", "{\"id\":\"eu-1\",\"on\":true}", "").statusCode());
            assertEquals(200, call(s.base, a, "POST", "/master/drain", "{\"id\":\"eu-1\",\"on\":true}").statusCode());
            s.t[0] += 6000; assertEquals(401, call(s.base, a, "GET", "/session", null).statusCode(), "expired"); var b = login(s.base); call(s.base, b, "POST", "/logout", "{}"); assertEquals(401, call(s.base, b, "GET", "/session", null).statusCode());
        } finally { s.close(); }
    }
    @Test void loginRateLimitAndNoPassword() throws Exception {
        var s = boot(null, null); try { for (int i = 0; i < 5; i++) assertEquals(401, raw("POST", s.base + "/api/login", "{\"user\":\"admin\",\"password\":\"no" + i + "\"}").statusCode()); assertEquals(429, raw("POST", s.base + "/api/login", "{\"user\":\"admin\",\"password\":\"correct horse battery\"}").statusCode()); } finally { s.close(); }
        var n = boot(o -> o.password = "", null); try { assertEquals(401, raw("POST", n.base + "/api/login", "{\"user\":\"admin\",\"password\":\"\"}").statusCode()); } finally { n.close(); }
    }
    @Test void overviewAggregatesAndHidesSecrets() throws Exception {
        var s = boot(null, r -> r.url.startsWith("http://a/") ? new Dashboard.Resp(502, js("{\"error\":\"backend_unreachable\"}")) : null); try {
            var a = login(s.base); String txt = call(s.base, a, "GET", "/overview", null).body(); JsonNode j = js(txt);
            assertTrue(j.at("/master/ok").asBoolean()); assertEquals("eu-1", j.at("/master/data/0/id").asText()); assertEquals(2, j.at("/instances/data").size()); assertFalse(j.at("/accounts/ok").asBoolean()); assertEquals("sb-1", j.at("/sandboxes/0/id").asText()); assertEquals(2, j.at("/sandboxes/0/status/players").asInt());
            for (String sec : List.of("MSEC", "RSEC", "ASEC", "SBSEC", "correct horse")) assertFalse(txt.contains(sec), "no secret in response");
            assertTrue(s.log.stream().anyMatch(x -> x.url.equals("http://m/servers") && "Bearer MSEC".equals(x.auth))); assertTrue(s.log.stream().anyMatch(x -> x.url.equals("http://sbhost:7130/status") && "Bearer SBSEC".equals(x.auth)));
        } finally { s.close(); }
    }
    @Test void proxyRoutes() throws Exception {
        var s = boot(null, null); try {
            var a = login(s.base);
            assertEquals(400, call(s.base, a, "POST", "/master/drain", "{\"id\":\"../x\",\"on\":true}").statusCode()); assertEquals(400, call(s.base, a, "POST", "/master/drain", "{\"id\":\"eu-1\",\"on\":\"yes\"}").statusCode());
            call(s.base, a, "POST", "/region/instances/sb-1/restart", "{}"); assertTrue(s.log.stream().anyMatch(x -> x.url.equals("http://r/instances/sb-1/restart") && x.method.equals("POST") && "Bearer RSEC".equals(x.auth)));
            assertEquals(404, call(s.base, a, "GET", "/region/secrets", null).statusCode()); assertEquals(404, call(s.base, a, "POST", "/region/instances/a%2F..%2Fb/start", "{}").statusCode());
            call(s.base, a, "GET", "/accounts/accounts?q=bob&limit=5", null); assertTrue(s.saw("http://a/admin/accounts?q=bob&limit=5", "GET")); call(s.base, a, "POST", "/accounts/accounts/abc-1/ban", "{\"reason\":\"x\"}");
            assertTrue(s.log.stream().anyMatch(x -> x.url.equals("http://a/admin/accounts/abc-1/ban") && x.body.get("reason").asText().equals("x")));
            assertEquals(404, call(s.base, a, "POST", "/accounts/internal/verify", "{}").statusCode()); assertEquals(404, call(s.base, a, "DELETE", "/accounts/accounts/a/ban", null).statusCode());
            call(s.base, a, "POST", "/sandbox/sb-1/player/teleport", "{\"id\":3,\"x\":1,\"y\":2}"); assertTrue(s.log.stream().anyMatch(x -> x.url.equals("http://sbhost:7130/player/teleport") && x.body.get("x").asInt() == 1));
            call(s.base, a, "GET", "/sandbox/sb-1/player?id=7", null); assertTrue(s.saw("http://sbhost:7130/player?id=7", "GET"));
            assertEquals(404, call(s.base, a, "POST", "/sandbox/eu-1/pause", "{}").statusCode(), "normal instances have no sandbox API"); assertEquals(404, call(s.base, a, "POST", "/sandbox/sb-1/shutdown", "{}").statusCode()); assertEquals(404, call(s.base, a, "GET", "/sandbox/sb-1/../../etc", null).statusCode());
        } finally { s.close(); }
        var e = boot(null, r -> r.url.startsWith("http://sbhost") ? new Dashboard.Resp(400, js("{\"error\":\"unknown_rule:x\"}")) : null); try { var a = login(e.base); var r = call(e.base, a, "POST", "/sandbox/sb-1/rules", "{\"x\":1}"); assertEquals(400, r.statusCode()); assertEquals("unknown_rule:x", js(r.body()).get("error").asText()); } finally { e.close(); }
    }
    @Test void unreachableAndAudit() throws Exception {
        var s = boot(o -> o.region = null, null); try { var a = login(s.base); assertEquals(503, call(s.base, a, "POST", "/region/instances/x/start", "{}").statusCode()); call(s.base, a, "POST", "/master/drain", "{\"id\":\"eu-1\",\"on\":true}");
            assertTrue(js(call(s.base, a, "GET", "/audit", null).body()).get("audit").toString().contains("\"/api/master/drain\"")); } finally { s.close(); }
        Rig bad = new Rig(); var o = new Dashboard.Opts(); o.password = "correct horse battery"; o.master = new Dashboard.Backend("http://m", "x"); o.region = new Dashboard.Backend("http://r", "x"); o.accounts = new Dashboard.Backend("http://a", "x"); o.publicDir = Repo.ROOT.resolve("admin-dashboard/public");
        o.fetch = (u, m, a, b, t) -> { throw new RuntimeException("boom"); }; bad.d = new Dashboard(o); bad.base = "http://127.0.0.1:" + bad.d.listen(0, "127.0.0.1");
        try { var a = login(bad.base); assertEquals(502, call(bad.base, a, "POST", "/master/drain", "{\"id\":\"eu-1\",\"on\":true}").statusCode()); assertFalse(js(call(bad.base, a, "GET", "/overview", null).body()).at("/master/ok").asBoolean()); } finally { bad.close(); }
    }
}
