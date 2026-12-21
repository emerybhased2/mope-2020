package io.mope2020.region;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BiConsumer;
import org.junit.jupiter.api.Test;

class ManagerTest {
    static final ObjectMapper J = new ObjectMapper();
    static JsonNode js(String s) { try { return J.readTree(s); } catch (Exception e) { throw new RuntimeException(e); } }
    static final String BASE = "{\"serverEntry\":\"x.jar\",\"publicHost\":\"h.example\",\"regions\":[{\"id\":\"EU\",\"instances\":[{\"id\":\"eu-1\",\"port\":7020,\"capacity\":10},{\"id\":\"eu-2\",\"port\":7030,\"seed\":5}]},{\"id\":\"US\",\"instances\":[{\"id\":\"us-1\",\"port\":7040}]}]}";
    static Config.Manager cfg(String json) { return Config.parse(js(json)); }

    static final class Fake implements Deps.Child {
        final List<String> killed = new ArrayList<>(); volatile boolean autoExit = true; final long pid; BiConsumer<Integer, String> exit; Runnable spawn;
        Fake(long pid) { this.pid = pid; }
        public Long pid() { return pid; } public void onSpawn(Runnable r) { r.run(); } public void onExit(BiConsumer<Integer, String> r) { exit = r; }
        public void kill(String s) { killed.add(s); if (autoExit || s.equals("SIGKILL")) exit.accept(null, s); }
        void crash(int code) { exit.accept(code, null); }
    }
    public static final class Rig implements Deps {
        long t = 0; int n = 0; final List<long[]> timers = new ArrayList<>(); final Map<Long, Runnable> fs = new HashMap<>(); final List<Fake> spawned = new ArrayList<>(); final List<Map<String, String>> envs = new ArrayList<>();
        Master master; final List<String> logs = new ArrayList<>();
        public synchronized Child spawn(String c, List<String> a, Map<String, String> env) { Fake f = new Fake(100 + spawned.size()); spawned.add(f); envs.add(env); return f; }
        public synchronized Timer setTimeout(Runnable f, long ms) { long id = ++n; timers.add(new long[] { t + ms, id }); fs.put(id, f); return () -> { synchronized (Rig.this) { timers.removeIf(x -> x[1] == id); fs.remove(id); } }; }
        public synchronized long now() { return t; } public synchronized void sleep(long ms) { advance(ms); }
        public Master master() { return master; } public void log(String m) { logs.add(m); }
        void advance(long ms) { Runnable run; synchronized (this) { t += ms; } for (;;) { synchronized (this) { long[] d = timers.stream().filter(x -> x[0] <= t).findFirst().orElse(null); if (d == null) return; timers.remove(d); run = fs.remove(d[1]); } run.run(); } }
    }

    @Test void configValid() { var c = cfg(BASE); assertEquals(2, c.regions().size()); assertEquals(50, c.regions().get(0).instances().get(1).capacity()); assertEquals(5, c.restart().maxPerWindow()); }
    @Test void configRejects() {
        for (String bad : List.of(BASE.replace("\"id\":\"us-1\"", "\"id\":\"eu-1\""), BASE.replace("\"port\":7040", "\"port\":7020"), BASE.replace("\"capacity\":10", "\"capacity\":0"), BASE.replace("\"regions\":[", "\"x\":[").replace("\"x\":[{\"id\":\"EU\"", "\"regions\":[],\"y\":[{\"id\":\"EU\""), "null"))
            assertThrows(ConfigError.class, () -> cfg(bad), bad);
    }
    @Test void startEnvIsolatedAndIdempotent() {
        Rig r = new Rig(); Manager m = new Manager(cfg(BASE), r, "ms", ""); m.start("eu-1"); m.start("us-1");
        assertEquals(Manager.State.running, m.get("eu-1").state); assertEquals(2, r.spawned.size());
        var e = r.envs.get(0); assertEquals("7020", e.get("PORT")); assertEquals("10", e.get("MAX_PLAYERS")); assertEquals("EU", e.get("SERVER_REGION")); assertEquals("eu-1", e.get("SERVER_ID")); assertEquals("US", r.envs.get(1).get("SERVER_REGION"));
        m.start("eu-1"); assertEquals(2, r.spawned.size());
    }
    @Test void crashBackoffAndCrashLoop() {
        Rig r = new Rig(); Manager m = new Manager(cfg(BASE.replace("\"regions\"", "\"restart\":{\"maxPerWindow\":2,\"windowMs\":60000,\"backoffMs\":[100,200]},\"regions\"")), r); m.start("eu-1");
        r.spawned.get(0).crash(1); assertEquals(Manager.State.crashed, m.get("eu-1").state); r.advance(99); assertEquals(1, r.spawned.size()); r.advance(1);
        assertEquals(2, r.spawned.size()); assertEquals(Manager.State.running, m.get("eu-1").state); assertEquals(1, m.get("eu-1").restarts);
        r.spawned.get(1).crash(1); r.advance(200); assertEquals(3, r.spawned.size());
        r.spawned.get(2).crash(1); assertEquals(Manager.State.failed, m.get("eu-1").state); r.advance(10000); assertEquals(3, r.spawned.size());
        m.start("eu-1"); assertEquals(4, r.spawned.size(), "manual start recovers a failed instance");
    }
    @Test void stopIsFinalAndIndependent() throws Exception {
        Rig r = new Rig(); Manager m = new Manager(cfg(BASE), r); m.startAll(); m.stop("eu-1", false);
        assertEquals(Manager.State.stopped, m.get("eu-1").state); assertEquals(List.of("SIGTERM"), r.spawned.get(0).killed); r.advance(60000); assertEquals(3, r.spawned.size());
        assertEquals(Manager.State.running, m.get("eu-2").state); assertEquals(Manager.State.running, m.get("us-1").state);
    }
    @Test void sigkillAfterTimeout() throws Exception {
        Rig r = new Rig(); Manager m = new Manager(cfg(BASE), r); m.start("eu-1"); r.spawned.get(0).autoExit = false;
        var ex = Executors.newSingleThreadExecutor(); Future<?> f = ex.submit(() -> { m.stop("eu-1", false); return null; });
        long end = System.currentTimeMillis() + 3000; while (r.spawned.get(0).killed.isEmpty() && System.currentTimeMillis() < end) Thread.sleep(5); r.advance(5000); f.get(3, TimeUnit.SECONDS);
        assertEquals(List.of("SIGTERM", "SIGKILL"), r.spawned.get(0).killed); assertEquals(Manager.State.stopped, m.get("eu-1").state); ex.shutdown();
    }
    @Test void gracefulDrainsAndWaitsForPlayers() throws Exception {
        Rig r = new Rig(); int[] players = { 2 }; List<String> calls = new ArrayList<>();
        r.master = new Deps.Master() { public void drain(String id, boolean on) { calls.add("drain:" + id + ":" + on); } public Integer players(String id) { int p = players[0]; players[0] = 0; return p; } public boolean registered(String id) { return true; } };
        Manager m = new Manager(cfg(BASE), r); m.start("eu-1"); m.stop("eu-1"); assertEquals(List.of("drain:eu-1:true"), calls); assertEquals(List.of("SIGTERM"), r.spawned.get(0).killed); assertTrue(r.t >= 1000, "waited a second for players to leave");
    }
    @Test void gracefulGivesUpAtDrainTimeout() throws Exception {
        Rig r = new Rig(); r.master = new Deps.Master() { public void drain(String id, boolean on) { } public Integer players(String id) { return 3; } public boolean registered(String id) { return true; } };
        Manager m = new Manager(cfg(BASE.replace("\"regions\"", "\"drainTimeoutMs\":3000,\"regions\"")), r); m.start("eu-1"); m.stop("eu-1"); assertEquals(List.of("SIGTERM"), r.spawned.get(0).killed); assertTrue(r.t >= 3000);
    }
    @Test void addRemoveValidateUniqueness() throws Exception {
        Rig r = new Rig(); Manager m = new Manager(cfg(BASE), r); assertThrows(ConfigError.class, () -> m.add("EU", js("{\"id\":\"n\",\"port\":7020}"))); m.add("EU", js("{\"id\":\"eu-3\",\"port\":7050}")); m.start("eu-3");
        assertThrows(ConfigError.class, () -> m.remove("eu-3")); m.stop("eu-3", false); m.remove("eu-3"); m.add("EU", js("{\"id\":\"eu-3\",\"port\":7050}"));
    }
    @Test void sandboxInstances() {
        String c = BASE.replace("{\"id\":\"us-1\",\"port\":7040}", "{\"id\":\"us-1\",\"port\":7040},{\"id\":\"sb-1\",\"port\":7060,\"mode\":\"sandbox\",\"controlPort\":7160}");
        Rig r = new Rig(); Manager m = new Manager(cfg(c), r, "ms", "sbs"); m.start("sb-1"); m.start("us-1"); var e = r.envs.get(0);
        assertEquals("sandbox", e.get("MODE")); assertEquals("7160", e.get("CONTROL_PORT")); assertEquals("sbs", e.get("SANDBOX_SECRET")); assertEquals("./sandbox-data/sb-1", e.get("SANDBOX_DATA")); assertEquals("normal", r.envs.get(1).get("MODE")); assertNull(r.envs.get(1).get("SANDBOX_SECRET"));
        assertThrows(ConfigError.class, () -> cfg(BASE.replace("\"id\":\"eu-1\",", "\"id\":\"eu-1\",\"controlPort\":9000,")));
        assertThrows(ConfigError.class, () -> cfg(BASE.replace("\"id\":\"eu-1\",", "\"id\":\"eu-1\",\"mode\":\"creative\",")));
    }
    @Test void shippedExampleIsValid() throws Exception {
        var c = Config.parse(io.mope2020.common.Repo.read("region-manager/regions.example.json"));
        assertEquals(List.of("USA-East", "USA-West", "Brazil/ USA-South", "Europe", "Asia/Australia"), c.regions().stream().map(Config.Region::id).toList());
    }
}
