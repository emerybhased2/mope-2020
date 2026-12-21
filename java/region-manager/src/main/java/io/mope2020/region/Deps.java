package io.mope2020.region;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BiConsumer;

/** Injectable side effects (process spawning, time, master HTTP) so the supervisor logic is unit-testable. */
public interface Deps {
    /** A supervised child process. Callbacks may be invoked on any thread. */
    interface Child { Long pid(); void kill(String signal); void onSpawn(Runnable r); void onExit(BiConsumer<Integer, String> r); }
    interface Timer { void cancel(); }
    interface Master { void drain(String id, boolean on) throws Exception; Integer players(String id) throws Exception; boolean registered(String id) throws Exception; }

    Child spawn(String cmd, List<String> args, Map<String, String> env);
    Timer setTimeout(Runnable f, long ms);
    long now();
    void sleep(long ms) throws InterruptedException;
    Master master();               // null when instances run unregistered
    void log(String m);

    static Deps real(Config.Manager cfg, String adminSecret) {
        ScheduledExecutorService ses = Executors.newScheduledThreadPool(2, r -> { Thread t = new Thread(r, "region-timer"); t.setDaemon(true); return t; });
        HttpClient http = HttpClient.newHttpClient(); ObjectMapper J = new ObjectMapper();
        Master m = cfg.masterUrl() == null ? null : new Master() {
            public void drain(String id, boolean on) throws Exception {
                var r = HttpRequest.newBuilder(URI.create(cfg.masterUrl() + "/admin/drain")).timeout(Duration.ofSeconds(4)).header("content-type", "application/json").header("authorization", "Bearer " + adminSecret)
                    .POST(HttpRequest.BodyPublishers.ofString(J.writeValueAsString(Map.of("id", id, "on", on)))).build();
                int s = http.send(r, HttpResponse.BodyHandlers.discarding()).statusCode(); if (s / 100 != 2 && s != 404) throw new IllegalStateException("drain " + s);
            }
            private JsonNode servers() throws Exception { return J.readTree(http.send(HttpRequest.newBuilder(URI.create(cfg.masterUrl() + "/servers")).timeout(Duration.ofSeconds(4)).build(), HttpResponse.BodyHandlers.ofString()).body()).get("servers"); }
            public Integer players(String id) throws Exception { for (JsonNode s : servers()) if (s.get("id").asText().equals(id)) return s.get("players").asInt(); return null; }
            public boolean registered(String id) throws Exception { for (JsonNode s : servers()) if (s.get("id").asText().equals(id) && s.get("status").asText().equals("online")) return true; return false; }
        };
        return new Deps() {
            public Child spawn(String cmd, List<String> args, Map<String, String> env) {
                List<String> c = new ArrayList<>(); c.add(cmd); c.addAll(args); ProcessBuilder pb = new ProcessBuilder(c).inheritIO(); pb.environment().clear(); pb.environment().putAll(env);
                final Process[] proc = new Process[1]; final List<Runnable> spawnCbs = new CopyOnWriteArrayList<>(); final List<BiConsumer<Integer, String>> exitCbs = new CopyOnWriteArrayList<>(); final boolean[] killedWith = { false };
                final String[] sig = { null };
                try { proc[0] = pb.start(); } catch (Exception e) { log("spawn error " + e.getMessage()); }
                Child ch = new Child() {
                    public Long pid() { return proc[0] == null ? null : proc[0].pid(); }
                    public void kill(String s) { if (proc[0] == null) return; sig[0] = s; if (s.equals("SIGKILL")) proc[0].destroyForcibly(); else proc[0].destroy(); }
                    public void onSpawn(Runnable r) { if (proc[0] != null) r.run(); }
                    public void onExit(BiConsumer<Integer, String> r) { if (proc[0] == null) { ses.execute(() -> r.accept(null, null)); return; } proc[0].onExit().thenAccept(p -> r.accept(p.exitValue(), sig[0])); }
                };
                return ch;
            }
            public Timer setTimeout(Runnable f, long ms) { ScheduledFuture<?> h = ses.schedule(f, ms, TimeUnit.MILLISECONDS); return () -> h.cancel(false); }
            public long now() { return System.currentTimeMillis(); }
            public void sleep(long ms) throws InterruptedException { Thread.sleep(ms); }
            public Master master() { return m; }
            public void log(String s) { System.out.println(s); }
        };
    }
}
