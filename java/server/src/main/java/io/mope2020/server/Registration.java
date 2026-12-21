package io.mope2020.server;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.IntSupplier;

/** Optional registration with the master server (port of server/src/registration.ts); env MASTER_URL enables it. */
public final class Registration {
    public record Opts(String url, String secret, String id, String name, String region, String host, int port, int wssPort, int capacity, String mode, long intervalMs) {}
    private static final ObjectMapper JSON = new ObjectMapper();
    private final Opts o; private final IntSupplier players; private final java.util.function.Consumer<String> log; private final HttpClient http = HttpClient.newHttpClient();
    private final ScheduledExecutorService ses = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "registration"); t.setDaemon(true); return t; });
    private volatile boolean registered = false;

    public Registration(Opts o, IntSupplier players, java.util.function.Consumer<String> log) {
        this.o = o; this.players = players; this.log = log;
        ses.scheduleWithFixedDelay(this::beat, 0, o.intervalMs() > 0 ? o.intervalMs() : 5000, TimeUnit.MILLISECONDS);
    }
    private int post(String path, Object body) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(o.url() + path)).timeout(Duration.ofSeconds(4)).header("content-type", "application/json").header("authorization", "Bearer " + o.secret())
            .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body))).build();
        return http.send(req, HttpResponse.BodyHandlers.discarding()).statusCode();
    }
    private void beat() {
        try {
            if (!registered) {
                Map<String, Object> b = new LinkedHashMap<>(); b.put("id", o.id()); b.put("name", o.name()); b.put("region", o.region()); b.put("host", o.host()); b.put("port", o.port()); b.put("wssPort", o.wssPort()); b.put("capacity", o.capacity()); b.put("mode", o.mode());
                int s = post("/register", b); if (s / 100 != 2) throw new IllegalStateException("register " + s); log.accept("registered with master as " + o.id()); registered = true;
            }
            if (post("/heartbeat", Map.of("id", o.id(), "players", players.getAsInt())) == 404) registered = false;   // master restarted / purged us: register again next beat
        } catch (Exception e) { registered = false; log.accept("master unreachable: " + e.getMessage()); }
    }
    public void stop() { ses.shutdownNow(); try { post("/deregister", Map.of("id", o.id())); } catch (Exception ignored) {} }
}
