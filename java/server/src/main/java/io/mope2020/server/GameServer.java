package io.mope2020.server;

import io.mope2020.server.Wire.Row;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;
import org.eclipse.jetty.server.Server;
import org.eclipse.jetty.server.ServerConnector;
import org.eclipse.jetty.websocket.api.Callback;
import org.eclipse.jetty.websocket.api.Session.Listener;
import org.eclipse.jetty.websocket.server.WebSocketUpgradeHandler;

/**
 * WebSocket game server (port of server/src/net.ts): one 25 Hz simulation tick, world updates every `netEvery` ticks, spawn/move/chat/
 * ability/upgrade packets from the 2018 client. All game state is touched under one lock (the TypeScript server was single-threaded).
 */
public final class GameServer {
    public static final class Options {
        public int port; public String host = "0.0.0.0"; public Integer maxPlayers, netEvery; public long seed = 1; public Game.GameMode mode = Game.GameMode.NORMAL;
        public AccountLink accounts; public Integer maxPacketsPerSecond; public Consumer<String> log = m -> {};
    }
    public static final class Stats { public volatile long packetsIn, badPackets, spawns, rateLimited; }
    public static final class Perf { public long ticks, overruns; public double totalMs, maxMs, stepMs; }

    private final Options o; public volatile Game game; public final Object lock = new Object();
    private final Map<org.eclipse.jetty.websocket.api.Session, Session> conns = new ConcurrentHashMap<>();
    public final Stats stats = new Stats(); public final Perf perf = new Perf();
    private Server server; private ServerConnector connector; private ScheduledExecutorService timer;

    public GameServer(Options o) { this.o = o; this.game = new Game(io.mope2020.world.WorldConfig.original(o.seed), o.mode); }

    public int netEvery() { return o.netEvery != null ? o.netEvery : 4; }
    public int maxPlayers() { return o.maxPlayers != null ? o.maxPlayers : 50; }
    public void setNetSettings(Integer netEvery, Integer maxPlayers) { if (netEvery != null) o.netEvery = netEvery; if (maxPlayers != null) o.maxPlayers = maxPlayers; }
    public int connectionCount() { return conns.size(); }
    public int port() { return connector.getLocalPort(); }
    public boolean isConnected(int id) { for (Session s : conns.values()) if (s.id == id) return true; return false; }
    public boolean kickPlayer(int id) { for (var e : conns.entrySet()) if (e.getValue().id == id) { e.getKey().close(); return true; } return false; }
    public void kickAll() { for (var ws : conns.keySet()) ws.close(); }
    /** replace the world (sandbox reset/generate); every client is kicked and reconnects to the fresh world */
    public void replaceGame(Game g) { synchronized (lock) { kickAll(); this.game = g; } }

    private void send(org.eclipse.jetty.websocket.api.Session ws, byte[] b) { if (ws.isOpen()) ws.sendBinary(ByteBuffer.wrap(b), Callback.NOOP); }

    public void start() throws Exception {
        server = new Server(); connector = new ServerConnector(server); connector.setPort(o.port); connector.setHost(o.host); server.addConnector(connector);
        server.setHandler(WebSocketUpgradeHandler.from(server, container -> {
            container.setMaxBinaryMessageSize(1024); container.setMaxTextMessageSize(1024);
            container.addMapping("/*", (req, resp, cb) -> new Conn());
        }));
        server.start();
        timer = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "game-tick"); t.setDaemon(true); return t; });
        timer.scheduleAtFixedRate(() -> { try { tick(); } catch (Throwable t) { o.log.accept("tick error: " + t); } }, 0, 1000 / Game.TICK_HZ, TimeUnit.MILLISECONDS);
    }
    public void stop() throws Exception { if (timer != null) timer.shutdownNow(); if (server != null) server.stop(); }

    /** tick timing (ms) for load testing / ops; `overruns` = ticks that took longer than the 40 ms budget */
    public void tick() {
        long t0 = System.nanoTime(); synchronized (lock) { tickInner(); }
        double d = (System.nanoTime() - t0) / 1e6; synchronized (perf) { perf.ticks++; perf.totalMs += d; if (d > perf.maxMs) perf.maxMs = d; if (d > 1000.0 / Game.TICK_HZ) perf.overruns++; }
    }
    private void reportLife(Session sess, boolean died) {
        if (!sess.lifeOpen) return; sess.lifeOpen = false; Entity e = game.players.get(sess.id);
        if (e == null || sess.accountId == null || o.accounts == null) return;
        o.accounts.record(sess.accountId, new AccountLink.GameRecord((long) Math.floor(e.prog.xp), e.kills, died, e.prog.tier, e.bonusCoins));
    }
    private void tickInner() {
        Game g = game; long s0 = System.nanoTime(); g.step(); perf.stepMs += (System.nanoTime() - s0) / 1e6;
        for (Game.AbilityEvent ev : g.abilityEvents) for (var c : conns.entrySet()) if (c.getValue().id == ev.id()) send(c.getKey(), Wire.encodeRecharge(ev.slot(), ev.ms()));
        g.abilityEvents.clear();
        Set<Integer> deaths = new HashSet<>(); Set<Integer> levelups = new HashSet<>();
        for (Game.GameEvent e : g.events) { if (e instanceof Game.Killed k) deaths.add(k.victim()); if (e instanceof Game.LevelUp l) levelups.add(l.id()); }
        boolean doInfo = g.tick % (Game.TICK_HZ * 2) == 0; List<byte[]> info = doInfo ? Session.broadcastInfo(g) : null;
        // leaderboard computed once per broadcast: sorted XP of living players + binary-search rank
        List<Entity> alive = null; List<Row> top = null;
        if (doInfo) { alive = new ArrayList<>(); for (Entity p : g.players.values()) if (p.alive) alive.add(p); alive.sort((a, b) -> Double.compare(b.prog.xp, a.prog.xp)); top = new ArrayList<>(); for (int i = 0; i < Math.min(10, alive.size()); i++) top.add(new Row(i + 1, alive.get(i).name, (long) Math.floor(alive.get(i).prog.xp))); }
        for (Session s : conns.values()) { Entity pe = g.players.get(s.id); if (pe != null) pe.skin = !s.skins.isEmpty() ? s.skins.get(pe.prog.name) : null; }
        for (Entity pe : g.players.values()) if (pe.skin == null || pe.skin.isEmpty()) pe.skin = Seasonal.formSkin(pe.form);   // Dec-2020 rare-form art when no shop skin is equipped
        for (var c : conns.entrySet()) {
            var ws = c.getKey(); Session s = c.getValue(); if (!ws.isOpen()) continue;
            Entity e = g.players.get(s.id); if (e == null) continue;
            if (deaths.contains(s.id)) { send(ws, Wire.encodeDeath(e.deathReason != 0 ? e.deathReason : 1, (long) e.keptXp)); reportLife(s, true); }
            // simulation runs at TICK_HZ; world updates go out every `netEvery` ticks, immediately on death/level-up
            boolean urgent = deaths.contains(s.id) || levelups.contains(s.id) || s.known.isEmpty();
            if (urgent || (g.tick + s.id) % netEvery() == 0) for (byte[] p : Session.buildTick(g, e, s)) send(ws, p);
            if ((g.tick + s.id) % 12 == 0) for (int id : new ArrayList<>(s.known)) {
                Entity oe = g.players.get(id); String want = oe != null && oe.skin != null ? oe.skin : "";
                if (oe != null && !s.skinSent.getOrDefault(id, "").equals(want)) { s.skinSent.put(id, want); send(ws, Wire.encodeSkin(id, want)); }
            }
            if (doInfo) {
                send(ws, info.get(0));
                if (e.alive) { int lo = 0, hi = alive.size(); while (lo < hi) { int m = (lo + hi) >> 1; if (alive.get(m).prog.xp > e.prog.xp) lo = m + 1; else hi = m; } send(ws, Wire.encodeLeaderboard(1 + lo, top)); }
                else send(ws, info.get(1));
            }
        }
    }

    public final class Conn implements Listener.AutoDemanding {
        private org.eclipse.jetty.websocket.api.Session ws; private Session sess; private Entity entity;
        @Override public void onWebSocketOpen(org.eclipse.jetty.websocket.api.Session s) {
            this.ws = s; s.setMaxBinaryMessageSize(1024);
            synchronized (lock) {
                if (conns.size() >= maxPlayers()) { send(s, Protocol.encodeSpawnResult(new Protocol.SpawnResult(false, false, 0, 0, 0, 0, 0, 1, null))); s.close(); return; }
                entity = game.join("", true); sess = new Session(entity.id); conns.put(s, sess); send(s, Protocol.encodeInfo(conns.size()));
            }
        }
        @Override public void onWebSocketBinary(ByteBuffer payload, Callback callback) {
            if (sess == null) return; byte[] msg = new byte[payload.remaining()]; payload.get(msg);
            stats.packetsIn++; long t = System.currentTimeMillis();
            if (t - sess.rateStart >= 1000) { sess.rateStart = t; sess.rateCount = 0; }
            int limit = o.maxPacketsPerSecond != null ? o.maxPacketsPerSecond : 240;
            if (++sess.rateCount > limit) { stats.rateLimited++; ws.close(1008, "rate", Callback.NOOP); return; }   // the real client sends at most one move packet per frame (<=60/s)
            try { synchronized (lock) { onMessage(ws, sess, msg); } } catch (RuntimeException e) { stats.badPackets++; }
        }
        @Override public void onWebSocketClose(int code, String reason) {
            if (sess == null) return;
            synchronized (lock) { reportLife(sess, false); game.leave(entity.id); conns.remove(ws); }
        }
        @Override public void onWebSocketError(Throwable cause) { if (ws != null) ws.disconnect(); }
    }

    private void onMessage(org.eclipse.jetty.websocket.api.Session ws, Session sess, byte[] msg) {
        int id = sess.id; if (msg.length == 0) return;
        switch (msg[0] & 255) {
            case Protocol.C2S_PING -> send(ws, new byte[] { (byte) Protocol.S2C_PING });
            case Protocol.C2S_SPAWN -> {
                Protocol.SpawnRequest r = Protocol.decodeSpawn(msg); Game g = game; var w = g.world.config();
                if (r.flag() == 0) { g.play(id, !r.name().isEmpty() ? r.name() : sess.accountNick != null ? sess.accountNick : ""); sess.reset(); stats.spawns++; reportLife(sess, false); sess.lifeOpen = true; }
                sess.reset();   // the client drops its whole object table on ANY spawn result (client fn Q), so the server must forget what it sent
                Entity e = g.players.get(id); boolean spectating = !e.alive;
                send(ws, Protocol.encodeSpawnResult(new Protocol.SpawnResult(true, spectating, w.width(), w.height(), 0, e.x, e.y, 1, spectating ? null : g.mapBlock())));
            }
            case Protocol.C2S_MOVE -> { Protocol.Move m = Protocol.decodeMove(msg); game.setTarget(id, m.x(), m.y()); }
            case Protocol.C2S_AUTH -> {
                if (o.accounts == null || sess.accountId != null) break;
                int n = ((msg[1] & 255) << 8) | (msg[2] & 255); String tok = new String(msg, 3, Math.min(n, msg.length - 3), StandardCharsets.UTF_8);
                o.accounts.verify(tok).thenAccept(v -> { if (v != null && sess.accountId == null) { sess.accountId = v.id(); sess.accountNick = v.nickname(); sess.skins = v.skins(); } });
            }
            case Protocol.C2S_CHAT -> chat(sess, msg);
            case Protocol.C2S_ABILITY1, Protocol.C2S_ABILITY2 -> { if (msg.length >= 2) game.abilityInput(id, (msg[0] & 255) == Protocol.C2S_ABILITY1 ? 0 : 1, msg[1] == 1); }
            case 24 -> { String name = game.pickUpgrade(id, msg.length > 1 ? msg[1] & 255 : -1); if (name != null) sess.menuOpen = true; }   // menu closes (opcode 24/5) in the next tick
            default -> {}
        }
    }
    /** c2s 19: `[19][u16 n][n bytes]`. Alive players only, 1 message/second, control chars and angle brackets stripped, 80 chars max; delivered to connections within view of the sender. */
    private void chat(Session sess, byte[] msg) {
        Game g = game; Entity e = g.players.get(sess.id); long now = System.currentTimeMillis(); if (e == null || !e.alive || now - sess.lastChat < 1000) return;
        if (msg.length < 3) return; int n = ((msg[1] & 255) << 8) | (msg[2] & 255); if (n > 400 || msg.length < 3 + n) return;
        String text = new String(msg, 3, n, StandardCharsets.UTF_8).replaceAll("[\\u0000-\\u001f\\u007f<>]", "").strip(); if (text.length() > 80) text = text.substring(0, 80); if (text.isEmpty()) return;
        sess.lastChat = now; byte[] pkt = Wire.encodeChat(e.id, text); double R2 = g.gameplay.viewRadius * g.gameplay.viewRadius;
        for (var c : conns.entrySet()) { Entity o2 = g.players.get(c.getValue().id); if (o2 != null && c.getKey().isOpen() && (o2.id == e.id || Math.pow(o2.x - e.x, 2) + Math.pow(o2.y - e.y, 2) <= R2)) send(c.getKey(), pkt); }
    }
}
