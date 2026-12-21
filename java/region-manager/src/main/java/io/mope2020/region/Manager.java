package io.mope2020.region;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import java.util.concurrent.*;

/** Supervisor for independent game-server processes: one OS process per instance, restart policy, graceful drain/stop, rolling restarts (port of manager.ts). */
public final class Manager {
    public enum State { stopped, starting, running, draining, stopping, crashed, failed }
    public static final class Instance {
        public final Config.Instance cfg; public final String region; public volatile State state = State.stopped; public volatile Long pid; public Long startedAt; public int restarts;
        public List<Long> crashTimes = new ArrayList<>(); public Map<String, Object> lastExit; public String desired = "stopped";
        Instance(Config.Instance c, String r) { cfg = c; region = r; }
    }
    public final Config.Manager cfg; private final Deps d; private final String masterSecret, sandboxSecret;
    public final Map<String, Instance> instances = new LinkedHashMap<>(); private final Map<String, Deps.Child> procs = new HashMap<>(); private final Map<String, Deps.Timer> timers = new HashMap<>();
    private final Map<String, CompletableFuture<Void>> exited = new HashMap<>(); private final Set<String> ids = new HashSet<>(); private final Set<Integer> ports = new HashSet<>();

    public Manager(Config.Manager cfg, Deps d, String masterSecret, String sandboxSecret) {
        this.cfg = cfg; this.d = d; this.masterSecret = masterSecret; this.sandboxSecret = sandboxSecret;
        for (var r : cfg.regions()) for (var i : r.instances()) { ids.add(i.id()); ports.add(i.port()); if (i.wssPort() != null) ports.add(i.wssPort()); if (i.controlPort() != null) ports.add(i.controlPort());
            instances.put(i.id(), new Instance(i, r.id())); }
    }
    public Manager(Config.Manager cfg, Deps d) { this(cfg, d, "", ""); }

    public synchronized Instance add(String region, JsonNode raw) { var c = Config.checkInstance(raw, ids, ports); var i = new Instance(c, region); instances.put(c.id(), i); return i; }
    public synchronized void remove(String id) {
        Instance i = get(id); if (i.state != State.stopped && i.state != State.failed && i.state != State.crashed) throw new ConfigError(id + " is " + i.state + "; stop it first");
        instances.remove(id); ids.remove(id); ports.remove(i.cfg.port()); if (i.cfg.wssPort() != null) ports.remove(i.cfg.wssPort()); if (i.cfg.controlPort() != null) ports.remove(i.cfg.controlPort());
    }
    public synchronized Instance get(String id) { Instance i = instances.get(id); if (i == null) throw new ConfigError("unknown instance " + id); return i; }
    public synchronized List<Map<String, Object>> list() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Instance i : instances.values()) { Map<String, Object> m = new LinkedHashMap<>(); var c = i.cfg; m.put("id", c.id()); m.put("region", i.region); m.put("state", i.state.name()); m.put("pid", i.pid); m.put("port", c.port()); m.put("name", c.name() != null ? c.name() : c.id());
            m.put("mode", c.mode()); m.put("controlPort", c.mode().equals("sandbox") ? (c.controlPort() != null ? c.controlPort() : c.port() + 100) : null); m.put("capacity", c.capacity()); m.put("seed", c.seed()); m.put("restarts", i.restarts); m.put("startedAt", i.startedAt); m.put("lastExit", i.lastExit); out.add(m); }
        return out;
    }

    Map<String, String> env(Instance i) {
        var c = i.cfg; Map<String, String> e = new LinkedHashMap<>(System.getenv()); if (c.env() != null) e.putAll(c.env());
        e.put("PORT", "" + c.port()); e.put("WSS_PORT", "" + (c.wssPort() != null ? c.wssPort() : c.port() + 1)); e.put("SEED", "" + c.seed()); e.put("MAX_PLAYERS", "" + c.capacity()); e.put("SERVER_ID", c.id()); e.put("MODE", c.mode());
        if (c.mode().equals("sandbox")) { e.put("CONTROL_PORT", "" + (c.controlPort() != null ? c.controlPort() : c.port() + 100)); e.put("SANDBOX_SECRET", sandboxSecret); e.put("SANDBOX_DATA", (cfg.sandboxDataDir() != null ? cfg.sandboxDataDir() : "./sandbox-data") + "/" + c.id()); }
        e.put("SERVER_NAME", c.name() != null ? c.name() : c.id()); e.put("SERVER_REGION", i.region); e.put("PUBLIC_HOST", cfg.publicHost());
        if (cfg.masterUrl() != null) { e.put("MASTER_URL", cfg.masterUrl()); e.put("MASTER_SECRET", masterSecret); } return e;
    }
    public synchronized Instance start(String id) {
        Instance i = get(id); if (i.state == State.starting || i.state == State.running || i.state == State.draining) return i; if (i.state == State.stopping) throw new ConfigError(id + " is stopping");
        clearTimer(id); i.desired = "running"; i.state = State.starting;
        Deps.Child child = d.spawn(cfg.javaBin() != null ? cfg.javaBin() : "java", List.of("-jar", cfg.serverEntry()), env(i));
        procs.put(id, child); var done = new CompletableFuture<Void>(); exited.put(id, done); i.pid = child.pid(); i.startedAt = d.now();
        child.onSpawn(() -> { synchronized (this) { if (procs.get(id) == child && i.state == State.starting) i.state = State.running; } });
        child.onExit((code, signal) -> { try { onExit(i, child, code, signal); } finally { done.complete(null); } });
        d.log(id + ": started (pid " + child.pid() + ")"); return i;
    }
    private synchronized void onExit(Instance i, Deps.Child child, Integer code, String signal) {
        String id = i.cfg.id(); if (procs.get(id) != child) return; procs.remove(id); i.pid = null;
        i.lastExit = new LinkedHashMap<>(); i.lastExit.put("code", code); i.lastExit.put("signal", signal); i.lastExit.put("at", d.now());
        if (i.desired.equals("stopped") || i.state == State.stopping) { i.state = State.stopped; d.log(id + ": stopped"); return; }
        long t = d.now(); var p = cfg.restart(); i.crashTimes.removeIf(x -> t - x >= p.windowMs()); i.crashTimes.add(t);
        if (i.crashTimes.size() > p.maxPerWindow()) { i.state = State.failed; d.log(id + ": crash loop (" + i.crashTimes.size() + " in " + (long) p.windowMs() + "ms), giving up"); return; }
        i.state = State.crashed; long wait = p.backoffMs().get(Math.min(i.crashTimes.size() - 1, p.backoffMs().size() - 1));
        d.log(id + ": exited (code " + code + ", signal " + signal + "); restart in " + wait + "ms");
        timers.put(id, d.setTimeout(() -> { synchronized (this) { timers.remove(id); if (i.desired.equals("running")) { i.restarts++; start(id); } } }, wait));
    }
    private void clearTimer(String id) { var t = timers.remove(id); if (t != null) t.cancel(); }

    /** Graceful stop: drain at the master, wait for players to leave (up to drainTimeoutMs), SIGTERM, SIGKILL after killTimeoutMs. Blocks until the process is gone. */
    public Instance stop(String id, boolean graceful) throws InterruptedException {
        Instance i; Deps.Child child; CompletableFuture<Void> done;
        synchronized (this) { i = get(id); i.desired = "stopped"; clearTimer(id); child = procs.get(id); done = exited.get(id);
            if (child == null) { i.state = i.state == State.failed ? State.failed : State.stopped; return i; }
            if (graceful && d.master() != null && i.state == State.running) i.state = State.draining; else graceful = false; }
        if (graceful) {
            try { d.master().drain(id, true); long until = d.now() + cfg.drainTimeoutMs();
                while (d.now() < until) { synchronized (this) { if (procs.get(id) != child) break; } Integer n = d.master().players(id); if (n == null || n == 0) break; d.sleep(1000); }
            } catch (InterruptedException e) { throw e; } catch (Exception e) { d.log(id + ": drain skipped (" + e.getMessage() + ")"); }
        }
        synchronized (this) { if (procs.get(id) != child) return i; i.state = State.stopping; d.log(id + ": SIGTERM"); }
        child.kill("SIGTERM");
        Deps.Timer killer = d.setTimeout(() -> { synchronized (this) { if (procs.get(id) == child) { d.log(id + ": SIGKILL"); child.kill("SIGKILL"); } } }, cfg.killTimeoutMs());
        try { done.get(); } catch (ExecutionException e) { } killer.cancel(); return i;
    }
    public Instance stop(String id) throws InterruptedException { return stop(id, true); }
    public Instance restart(String id, boolean graceful) throws InterruptedException { stop(id, graceful); synchronized (this) { get(id).state = State.stopped; return start(id); } }
    /** Rolling restart of one region: one instance at a time; waits (up to waitMs) for it to re-register before moving on. */
    public void rollingRestart(String region, long waitMs) throws InterruptedException {
        List<Instance> l; synchronized (this) { l = instances.values().stream().filter(x -> x.region.equals(region)).toList(); }
        for (Instance i : l) { restart(i.cfg.id(), true);
            if (d.master() != null) { long until = d.now() + waitMs; for (;;) { if (d.now() >= until) break; boolean ok; try { ok = d.master().registered(i.cfg.id()); } catch (Exception e) { ok = false; } if (ok) break; d.sleep(500); } } }
    }
    public synchronized void startAll() { for (String id : new ArrayList<>(instances.keySet())) start(id); }
    public void stopAll() throws InterruptedException { for (String id : new ArrayList<>(instances.keySet())) stop(id, false); }
}
