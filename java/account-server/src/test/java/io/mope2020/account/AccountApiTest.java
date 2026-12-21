package io.mope2020.account;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Port of account-server/test/account.test.ts over real HTTP. */
class AccountApiTest {
    static final ObjectMapper J = new ObjectMapper();
    record Res(int status, JsonNode json, HttpHeaders headers) {}
    static final class Rig {
        final Http http; final String base; final HttpClient h = HttpClient.newHttpClient(); final Store store;
        Rig(String file, int rateMax) throws Exception { store = new Store(file); store.load(); var acc = new Accounts(store); http = new Http(acc, new Http.Opts("s3cret", "adm1n", List.of("http://ok.test"), 60_000, rateMax)); base = "http://127.0.0.1:" + http.listen(0, "127.0.0.1"); }
        Rig() throws Exception { this(null, 60); }
        Res call(String m, String p, Object body, String token, String... extra) throws Exception {
            var b = HttpRequest.newBuilder(URI.create(base + p)).header("content-type", "application/json"); if (token != null) b.header("authorization", "Bearer " + token); for (int i = 0; i < extra.length; i += 2) b.header(extra[i], extra[i + 1]);
            b.method(m, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(J.writeValueAsString(body))); var r = h.send(b.build(), HttpResponse.BodyHandlers.ofString());
            JsonNode j; try { j = J.readTree(r.body()); } catch (Exception e) { j = J.createObjectNode(); } return new Res(r.statusCode(), j == null ? J.createObjectNode() : j, r.headers());
        }
        void close() { http.stop(); }
    }
    static Map<String, Object> m(Object... kv) { Map<String, Object> o = new LinkedHashMap<>(); for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]); return o; }

    @Test void registerLoginMeLogout() throws Exception {
        var s = new Rig(); try {
            assertEquals(201, s.call("POST", "/api/register", m("username", "Bob_1", "password", "hunter22!"), null).status);
            assertEquals(409, s.call("POST", "/api/register", m("username", "bob_1", "password", "hunter22!"), null).status);
            assertEquals("bad_username", s.call("POST", "/api/register", m("username", "a", "password", "hunter22!"), null).json.get("error").asText());
            assertEquals("bad_password", s.call("POST", "/api/register", m("username", "okname", "password", "short"), null).json.get("error").asText());
            assertEquals(401, s.call("POST", "/api/login", m("username", "bob_1", "password", "wrongpass"), null).status);
            var ok = s.call("POST", "/api/login", m("username", "BOB_1", "password", "hunter22!"), null); assertEquals(200, ok.status); assertFalse(ok.json.toString().contains("passwordHash"));
            String tok = ok.json.get("token").asText(); var me = s.call("GET", "/api/me", null, tok); assertEquals("Bob_1", me.json.at("/account/username").asText()); assertEquals("Bob_1", me.json.at("/account/profile/nickname").asText());
            assertEquals(401, s.call("GET", "/api/me", null, null).status); s.call("POST", "/api/logout", m(), tok); assertEquals(401, s.call("GET", "/api/me", null, tok).status);
        } finally { s.close(); }
    }
    @Test void profilePasswordChange() throws Exception {
        var s = new Rig(); try {
            s.call("POST", "/api/register", m("username", "carol", "password", "password1"), null); String t = s.call("POST", "/api/login", m("username", "carol", "password", "password1"), null).json.get("token").asText();
            var p = s.call("PATCH", "/api/profile", m("nickname", "<b>Carol the Great and Powerful</b>"), t); String nick = p.json.at("/account/profile/nickname").asText(); assertEquals("bCarol the Great".length() > 15 ? "bCarol the Grea" : "bCarol the Great", nick); assertFalse(nick.contains("<"));
            assertEquals(403, s.call("PATCH", "/api/profile", m("skin", "gold"), t).status);
            assertEquals(401, s.call("POST", "/api/password", m("oldPassword", "nope", "newPassword", "newpassw0rd"), t).status);
            assertEquals(200, s.call("POST", "/api/password", m("oldPassword", "password1", "newPassword", "newpassw0rd"), t).status); assertEquals(401, s.call("GET", "/api/me", null, t).status);
            assertEquals(200, s.call("POST", "/api/login", m("username", "carol", "password", "newpassw0rd"), null).status);
        } finally { s.close(); }
    }
    @Test void lockout() throws Exception {
        var s = new Rig(); try { s.call("POST", "/api/register", m("username", "dave", "password", "password1"), null);
            for (int i = 0; i < 5; i++) assertEquals(401, s.call("POST", "/api/login", m("username", "dave", "password", "bad-bad-bad"), null).status);
            assertEquals(429, s.call("POST", "/api/login", m("username", "dave", "password", "password1"), null).status);
        } finally { s.close(); }
    }
    @Test void persistenceNoPlaintext() throws Exception {
        Path f = Files.createTempDirectory("acc-").resolve("a.json"); var s = new Rig(f.toString(), 60);
        s.call("POST", "/api/register", m("username", "erin", "password", "plaintext-pw-1"), null); String tok = s.call("POST", "/api/login", m("username", "erin", "password", "plaintext-pw-1"), null).json.get("token").asText(); s.close();
        String file = Files.readString(f); assertFalse(file.contains("plaintext-pw-1")); assertFalse(file.contains(tok));
        s = new Rig(f.toString(), 60); try { assertEquals("erin", s.call("GET", "/api/me", null, tok).json.at("/account/username").asText()); } finally { s.close(); }
    }
    @Test void internalVerifyRecord() throws Exception {
        var s = new Rig(); try {
            s.call("POST", "/api/register", m("username", "fay", "password", "password1"), null); var lg = s.call("POST", "/api/login", m("username", "fay", "password", "password1"), null); String tok = lg.json.get("token").asText(), id = lg.json.at("/account/id").asText();
            assertEquals(401, s.call("POST", "/internal/verify", m("token", tok), null).status); assertEquals(401, s.call("POST", "/internal/verify", m("token", tok), "wrong").status);
            assertEquals(id, s.call("POST", "/internal/verify", m("token", tok), "s3cret").json.at("/account/id").asText());
            s.call("POST", "/internal/record", m("accountId", id, "xp", 1200, "kills", 3, "died", true, "tier", 4, "coins", 5), "s3cret");
            var p = s.call("POST", "/internal/record", m("accountId", id, "xp", 300, "kills", 1, "died", true, "tier", 2, "coins", -9), "s3cret").json.at("/account/profile");
            assertEquals(List.of(1200L, 1500L, 4L, 2L, 2L, 4L, 5L), List.of(p.get("bestXp").asLong(), p.get("totalXp").asLong(), p.get("kills").asLong(), p.get("deaths").asLong(), p.get("gamesPlayed").asLong(), p.get("highestTier").asLong(), p.get("coins").asLong()));
            assertEquals("fay", s.call("GET", "/api/leaderboard", null, null).json.at("/top/0/username").asText());
        } finally { s.close(); }
    }
    @Test void deleteCorsRateLimit() throws Exception {
        var s = new Rig(null, 6); try {
            s.call("POST", "/api/register", m("username", "gus", "password", "password1"), null); String t = s.call("POST", "/api/login", m("username", "gus", "password", "password1"), null).json.get("token").asText();
            assertEquals("http://ok.test", s.call("GET", "/api/me", null, t, "origin", "http://ok.test").headers.firstValue("access-control-allow-origin").orElse(null));
            assertTrue(s.call("GET", "/api/me", null, t, "origin", "http://evil.test").headers.firstValue("access-control-allow-origin").isEmpty());
            assertEquals(401, s.call("DELETE", "/api/account", m("password", "wrong-pass"), t).status); assertEquals(200, s.call("DELETE", "/api/account", m("password", "password1"), t).status);
            assertEquals(429, s.call("POST", "/api/login", m("username", "gus", "password", "password1"), null).status);
        } finally { s.close(); }
    }
    @Test void adminApi() throws Exception {
        var s = new Rig(); try {
            s.call("POST", "/api/register", m("username", "alice", "password", "password1"), null); s.call("POST", "/api/register", m("username", "bobby", "password", "password2"), null);
            String tok = s.call("POST", "/api/login", m("username", "alice", "password", "password1"), null).json.get("token").asText();
            assertEquals(401, s.call("GET", "/admin/accounts", null, null).status); assertEquals(401, s.call("GET", "/admin/accounts", null, "s3cret").status); assertEquals(401, s.call("GET", "/admin/accounts", null, tok).status);
            var l = s.call("GET", "/admin/accounts?q=ali", null, "adm1n"); assertEquals(1, l.json.get("total").asInt()); String id = l.json.at("/accounts/0/id").asText(); assertTrue(l.json.at("/accounts/0/passwordHash").isMissingNode());
            assertEquals(2, s.call("GET", "/admin/stats", null, "adm1n").json.get("accounts").asInt());
            var b = s.call("POST", "/admin/accounts/" + id + "/ban", m("reason", "cheating <b>"), "adm1n"); assertEquals("cheating b", b.json.at("/banned/reason").asText()); assertEquals(401, s.call("GET", "/api/me", null, tok).status);
            var lg = s.call("POST", "/api/login", m("username", "alice", "password", "password1"), null); assertEquals(403, lg.status); assertEquals("banned", lg.json.get("error").asText());
            assertTrue(s.call("POST", "/admin/accounts/" + id + "/unban", m(), "adm1n").json.get("banned").isNull()); assertEquals(200, s.call("POST", "/api/login", m("username", "alice", "password", "password1"), null).status);
            assertEquals(250, s.call("POST", "/admin/accounts/" + id + "/coins", m("coins", 250), "adm1n").json.at("/profile/coins").asInt()); assertEquals(400, s.call("POST", "/admin/accounts/" + id + "/coins", m("coins", -1), "adm1n").status);
            String t2 = s.call("POST", "/api/login", m("username", "alice", "password", "password1"), null).json.get("token").asText(); s.call("POST", "/admin/accounts/" + id + "/revoke-sessions", m(), "adm1n"); assertEquals(401, s.call("GET", "/api/me", null, t2).status);
            assertEquals(200, s.call("DELETE", "/admin/accounts/" + id, null, "adm1n").status); assertEquals(404, s.call("GET", "/admin/accounts/" + id, null, "adm1n").status); assertEquals(404, s.call("GET", "/admin/nope", null, "adm1n").status);
        } finally { s.close(); }
    }
}
