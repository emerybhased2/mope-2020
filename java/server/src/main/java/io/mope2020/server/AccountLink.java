package io.mope2020.server;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.regex.Pattern;

/**
 * Game server <-> account server link (port of server/src/accounts-link.ts). After connecting, the client sends c2s opcode 250
 * `[250][u16 length][token utf8]`; the server verifies it via `/internal/verify` and reports finished lives via `/internal/record`.
 */
public class AccountLink {
    public record Verified(String id, String nickname, Map<String, String> skins) {}
    public record GameRecord(long xp, int kills, boolean died, int tier, int bonusCoins) {}
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Pattern ITEM = Pattern.compile("^[a-z0-9_]{1,64}$");
    private final String url, secret; private final long timeoutMs; private final HttpClient http = HttpClient.newHttpClient();

    public AccountLink(String url, String secret) { this(url, secret, 4000); }
    public AccountLink(String url, String secret, long timeoutMs) { this.url = url.replaceAll("/$", ""); this.secret = secret; this.timeoutMs = timeoutMs; }

    private CompletableFuture<JsonNode> post(String path, Object body) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(url + path)).timeout(Duration.ofMillis(timeoutMs)).header("content-type", "application/json")
                .header("authorization", "Bearer " + secret).POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body))).build();
            return http.sendAsync(req, HttpResponse.BodyHandlers.ofString()).thenApply(r -> { try { return r.statusCode() / 100 == 2 ? JSON.readTree(r.body()) : null; } catch (Exception e) { return null; } }).exceptionally(e -> null);
        } catch (Exception e) { return CompletableFuture.completedFuture(null); }
    }
    public CompletableFuture<Verified> verify(String token) {
        if (token == null || token.isEmpty() || token.length() > 200) return CompletableFuture.completedFuture(null);
        return post("/internal/verify", Map.of("token", token)).thenApply(j -> {
            if (j == null || !j.hasNonNull("account")) return null; JsonNode a = j.get("account");
            return new Verified(a.get("id").asText(), a.path("nickname").asText(""), cleanSkins(a.get("skins")));
        });
    }
    public CompletableFuture<Boolean> record(String accountId, GameRecord r) {
        Map<String, Object> b = new LinkedHashMap<>(); b.put("accountId", accountId); b.put("xp", r.xp()); b.put("kills", r.kills()); b.put("died", r.died()); b.put("tier", r.tier()); b.put("bonusCoins", r.bonusCoins());
        return post("/internal/record", b).thenApply(Objects::nonNull);
    }
    /** item ids are [a-z0-9_]; anything else from the account server is dropped (they are sent to other clients and used as file names) */
    public static Map<String, String> cleanSkins(JsonNode x) {
        Map<String, String> out = new LinkedHashMap<>(); if (x == null || !x.isObject()) return out;
        x.fields().forEachRemaining(e -> { if (e.getValue().isTextual() && ITEM.matcher(e.getValue().asText()).matches() && e.getKey().length() <= 40) out.put(e.getKey(), e.getValue().asText()); });
        return out;
    }
}
