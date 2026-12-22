package io.mope2020.server.p2020;

import io.mope2020.gameplay.Rules;
import io.mope2020.gameplay.GameData;
import io.mope2020.server.*;
import io.mope2020.server.p2020.Codec2020.*;
import io.mope2020.world.Biome;
import io.mope2020.world.Shapes;
import java.nio.ByteBuffer;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;
import org.eclipse.jetty.server.Server;
import org.eclipse.jetty.server.ServerConnector;
import org.eclipse.jetty.websocket.api.Callback;
import org.eclipse.jetty.websocket.api.Session.Listener;
import org.eclipse.jetty.websocket.server.WebSocketUpgradeHandler;

/** 2020-protocol front end for the one game engine (port of server/src/p2020/game-server.ts): same world, food, AI, evolution and abilities as {@link GameServer}, replicated with the 2020 client's wire format. */
public final class GameServer2020 {
    /** seconds the upgrade menu stays open before the server auto-picks (sent in s2c 24, shown by the client as "auto in Ns") */
    public static final int MENU_SECONDS = 15;
    public static final class Options { public int port; public String host = "0.0.0.0"; public long seed = 1; public int maxPlayers = 50; public int netEvery = 2; public Consumer<String> log = m -> {}; }
    private static final class Conn2020 {
        final org.eclipse.jetty.websocket.api.Session ws; final int id; final String sessionId; Set<Long> known = new HashSet<>(); String lastAnimal = ""; boolean menuOpen, spectating = true; long menuAt; long lastChat; boolean apexOpen; long apexUntil; String apexSent = ""; String buffAnimal = ""; int buffLevel; String msAnimal = ""; boolean msActive; final Map<Long, Integer> types = new HashMap<>(); final Map<Integer, Boolean> keys = new HashMap<>();
        Conn2020(org.eclipse.jetty.websocket.api.Session ws, int id, String sessionId) { this.ws = ws; this.id = id; this.sessionId = sessionId; }
    }
    public Arena1v1 arena; private final Options o; public final Object lock = new Object(); public volatile Game game;
    private final Map<org.eclipse.jetty.websocket.api.Session, Conn2020> conns = new ConcurrentHashMap<>();
    private Server server; private ServerConnector connector; private ScheduledExecutorService timer; private final SecureRandom rnd = new SecureRandom();

    public GameServer2020(Options o) { this.o = o; this.game = new Game(io.mope2020.world.WorldConfig.original(o.seed), Game.GameMode.NORMAL); this.game.compat = Game::clientCompatible2020; this.arena = new Arena1v1(this.game); }
    public int port() { return connector.getLocalPort(); }
    public int connectionCount() { return conns.size(); }

    public void start() throws Exception {
        server = new Server(); connector = new ServerConnector(server); connector.setPort(o.port); connector.setHost(o.host); server.addConnector(connector);
        server.setHandler(WebSocketUpgradeHandler.from(server, c -> { c.setMaxBinaryMessageSize(2048); c.setMaxTextMessageSize(2048); c.addMapping("/*", (req, resp, cb) -> new Handler()); }));
        server.start();
        timer = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "game2020-tick"); t.setDaemon(true); return t; });
        timer.scheduleAtFixedRate(() -> { try { synchronized (lock) { tick(); } } catch (Throwable t) { o.log.accept("tick error: " + t); } }, 0, 1000 / Game.TICK_HZ, TimeUnit.MILLISECONDS);
    }
    public void stop() throws Exception { if (timer != null) timer.shutdownNow(); if (server != null) server.stop(); }
    private void send(org.eclipse.jetty.websocket.api.Session ws, byte[] b) { if (ws.isOpen()) ws.sendBinary(ByteBuffer.wrap(b), Callback.NOOP); }

    private MapInfo mapInfo() {
        var w = game.world; var cfg = w.config();
        java.util.function.Function<Biome, int[]> dim = k -> { var r = w.biome(k); return r == null ? new int[] { 0, 0 } : new int[] { (int) Math.round(r.w()), (int) Math.round(r.h()) }; };
        java.util.function.BiPredicate<Biome, Shapes.Circle> in = (k, c) -> { for (var b : w.biomes()) if (b.biome() == k && Math.abs(c.x() - b.x()) <= b.w() / 2 && Math.abs(c.y() - b.y()) <= b.h() / 2) return true; return false; };
        var lakes = new ArrayList<Shapes.Circle>(); var ice = new ArrayList<Shapes.Circle>(); var oases = new ArrayList<Shapes.Circle>();
        for (var l : w.lakes()) (in.test(Biome.ARCTIC, l) ? ice : in.test(Biome.DESERT, l) ? oases : lakes).add(l);
        return new MapInfo(cfg.width(), cfg.height(), dim.apply(Biome.OCEAN), dim.apply(Biome.ARCTIC), dim.apply(Biome.DESERT), dim.apply(Biome.LAND), w.rivers(), lakes, w.mud().stream().filter(m -> !in.test(Biome.DESERT, m)).toList(), ice, oases, w.hills(), java.util.stream.IntStream.range(0, w.berrySpots().size()).filter(i -> i % 10 == 0).mapToObj(w.berrySpots()::get).toList(), forests(w), w.mud().stream().filter(m -> in.test(Biome.DESERT, m)).toList());
    }
    /** the dense forest block sits in one corner of the land, picked per region from the world seed (0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right) */
    private static List<int[]> forests(io.mope2020.world.World w) {
        var l = w.biome(Biome.LAND); if (l == null) return List.of();
        int c = (int) Math.floorMod(w.config().seed() + 2, 4L); double fw = l.w() * 0.38, fh = l.h() * 0.36;
        return List.<int[]>of(new int[] { (int) Math.round((c & 1) != 0 ? l.x() + l.w() / 2 - fw / 2 : l.x() - l.w() / 2 + fw / 2), (int) Math.round((c & 2) != 0 ? l.y() + l.h() / 2 - fh / 2 : l.y() - l.h() / 2 + fh / 2), (int) Math.round(fw), (int) Math.round(fh) });
    }

    public final class Handler implements Listener.AutoDemanding {
        private org.eclipse.jetty.websocket.api.Session ws; private Conn2020 c;
        @Override public void onWebSocketOpen(org.eclipse.jetty.websocket.api.Session s) {
            ws = s;
            synchronized (lock) {
                if (conns.size() >= o.maxPlayers) { send(s, new byte[] { 102, 0, 0 }); s.close(); return; }
                Entity e = game.join("", true); byte[] sid = new byte[8]; rnd.nextBytes(sid);
                c = new Conn2020(s, e.id, HexFormat.of().formatHex(sid)); conns.put(s, c);
            }
        }
        @Override public void onWebSocketBinary(ByteBuffer payload, Callback callback) {
            if (c == null) return; byte[] m = new byte[payload.remaining()]; payload.get(m);
            try { synchronized (lock) { onMessage(c, m); } } catch (RuntimeException e) { o.log.accept("bad packet: " + e.getMessage()); }
        }
        @Override public void onWebSocketClose(int code, String reason) { if (c == null) return; synchronized (lock) { arena.forget(c.id); game.leave(c.id); conns.remove(ws); } }
        @Override public void onWebSocketError(Throwable cause) { if (ws != null) ws.disconnect(); }
    }

    private void onMessage(Conn2020 c, byte[] m) {
        if (m.length == 0) return; Game g = game;
        switch (m[0] & 255) {
            case Codec2020.PING -> send(c.ws, new byte[] { (byte) Codec2020.PING });
            case Codec2020.HELLO -> { send(c.ws, Codec2020.encodeHello(c.sessionId, 0, 0, conns.size(), 1)); send(c.ws, new byte[] { 65 }); }
            case Codec2020.SPAWN -> {
                Spawn r = Codec2020.decodeSpawn(m); c.known.clear(); c.lastAnimal = ""; c.menuOpen = false;
                if (r.spectate()) { c.spectating = true; Entity e = g.players.get(c.id); send(c.ws, Codec2020.encodeMap(true, mapInfo(), 0, e.x, e.y, 0.6)); break; }
                c.spectating = false; g.play(c.id, r.name()); Entity e = g.players.get(c.id);
                send(c.ws, Codec2020.encodeMap(false, mapInfo(), 0, e.x, e.y, 1)); send(c.ws, Codec2020.encodeAlive()); send(c.ws, Codec2020.encodeSpawnResult(true, ""));
            }
            case Codec2020.STEER -> { Steer s = Codec2020.decodeSteer(m); g.setTarget(c.id, s.x(), s.y()); }
            case 52 -> { if (!c.spectating) banners(arena.request(c.id)); }
            case 53 -> { var r = Codec2020.decode1v1Reply(m); banners(arena.reply(c.id, r.reqId(), r.action())); }
            case 56 -> {}
            case 59 -> { Entity e = game.players.get(c.id); if (e != null && e.alive && GameData.canon(e.prog.name).equals("black dragon")) { if (!c.apexOpen) { c.apexOpen = true; c.apexSent = ""; } c.apexUntil = System.currentTimeMillis() + 150_000; } }   // S key (down AND up): the client toggles the panel itself on every s2c 59, so only open it when closed
            case Codec2020.CHAT -> chat(c, m);
            case 26, 27, 28, 29, 30 -> c.keys.put(m[0] & 255, m.length < 2 || m[1] == 1);   // 26/27 admin-only, 28/29/30 held S/E/D: state tracked only
            case 21, 20 -> { if (m.length >= 2) g.abilityInput(c.id, (m[0] & 255) == 21 ? 0 : 1, m[1] == 1); }
            case Codec2020.UPGRADE_MENU -> { String n = g.pickUpgrade(c.id, m.length > 1 ? m[1] & 255 : -1); if (n != null) c.menuOpen = true; }
            default -> {}
        }
    }

    /** c2s 19 chat: alive players only, 1/s, delivered to connections whose animal is within view of the speaker (and the speaker). */
    private void chat(Conn2020 c, byte[] m) {
        Game g = game; Entity e = g.players.get(c.id); long now = System.currentTimeMillis(); if (e == null || !e.alive || now - c.lastChat < 1000) return;
        String text = Codec2020.sanitizeChat(Codec2020.decodeChat(m)); if (text.isEmpty()) return; c.lastChat = now;
        byte[] pkt = Codec2020.encodeChat(c.id, text); double R2 = g.gameplay.viewRadius * g.gameplay.viewRadius;
        for (Conn2020 o : conns.values()) { Entity p = g.players.get(o.id); if (p != null && o.ws.isOpen() && !o.spectating && (o.id == c.id || Math.pow(p.x - e.x, 2) + Math.pow(p.y - e.y, 2) <= R2)) send(o.ws, pkt); }
    }

    private void banners(List<Arena1v1.Event> evs) { for (var ev : evs) for (Conn2020 c : conns.values()) if (c.id == ev.to() && c.ws.isOpen()) send(c.ws, Codec2020.encodeBanner(30, ev.text())); }
    private void tick() {
        Game g = game; g.step(); banners(arena.step());
        Map<Integer, Integer> deaths = new HashMap<>(); for (Game.GameEvent ev : g.events) if (ev instanceof Game.Killed k) deaths.put(k.victim(), k.killer());
        boolean info = g.tick % (Game.TICK_HZ * 2) == 0; List<Entity> alive = new ArrayList<>();
        if (info) { for (Entity p : g.players.values()) if (p.alive) alive.add(p); alive.sort((a, b) -> Double.compare(b.prog.xp, a.prog.xp)); }
        for (Conn2020 c : conns.values()) {
            Entity e = g.players.get(c.id); if (e == null || !c.ws.isOpen()) continue;
            if (deaths.containsKey(c.id)) { Entity k = g.players.get(deaths.get(c.id)); send(c.ws, Codec2020.encodeDeath(e.deathReason != 0 ? e.deathReason : 1, (long) e.keptXp, k != null ? k.name : "")); c.known.clear(); }
            if (!c.spectating && ((g.tick + c.id) % o.netEvery == 0 || deaths.containsKey(c.id))) for (byte[] p : build(g, e, c)) send(c.ws, p);
            if (info) {
                send(c.ws, Codec2020.encodePlayers(conns.size()));
                int idx = -1; for (int i = 0; i < alive.size(); i++) if (alive.get(i).id == e.id) { idx = i; break; }
                List<Row> rows = new ArrayList<>(); for (int i = 0; i < Math.min(10, alive.size()); i++) rows.add(new Row(i + 1, alive.get(i).name, (long) Math.floor(alive.get(i).prog.xp)));
                send(c.ws, Codec2020.encodeLeaderboard(e.alive ? 1 + idx : 0, rows));
            }
        }
    }

    private List<byte[]> build(Game g, Entity e, Conn2020 c) {
        List<byte[]> out = new ArrayList<>(); final double R = g.gameplay.viewRadius;
        java.util.function.BiPredicate<double[], Long> near = (p, id) -> { double rr = (c.known.contains(id) ? R * 1.15 : R) + p[2]; return Math.pow(p[0] - e.x, 2) + Math.pow(p[1] - e.y, 2) <= rr * rr; };
        Rules.AbilityBuff ms = e.alive ? Rules.abilityBuff(e.prog.name, e.prog.xp) : null;   // tier 15 / 16 ability milestone: announce when it switches on
        if (ms == null) { c.msAnimal = ""; c.msActive = false; }
        else { String key = GameData.canon(e.prog.name); if (c.msAnimal.equals(key) && ms.active() && !c.msActive && ms.label() != null) { String t = (ms.label() + ": " + ms.text().split(",")[0].toUpperCase()); out.add(Codec2020.encodeBanner(30, t.length() > 80 ? t.substring(0, 80) : t)); } c.msAnimal = key; c.msActive = ms.active(); }
        Rules.DragonBuff fb = e.alive ? Rules.dragonBuff(e.prog.name, e.prog.xp) : null;   // announce each new dragon fire buff (not the one the animal starts with)
        if (fb == null) { c.buffAnimal = ""; c.buffLevel = 0; }
        else { String key = GameData.canon(e.prog.name); if (c.buffAnimal.equals(key) && fb.level() > c.buffLevel) out.add(Codec2020.encodeBanner(30, (fb.label() != null ? fb.label() : "FIRE UP") + ": " + fb.value() + (fb.stat().equals("fireballs") ? " FIREBALLS!" : " FIRE STREAMS!"))); c.buffAnimal = key; c.buffLevel = fb.level(); }
        if (c.apexOpen) {
            boolean bd = e.alive && GameData.canon(e.prog.name).equals("black dragon");
            if (!bd) { c.apexOpen = false; out.add(Codec2020.encodePlayerInterfaceClose(1)); }
            else if (System.currentTimeMillis() > c.apexUntil) c.apexOpen = false;
            else { int[] counts = Game.apexCounts(e); String sig = java.util.Arrays.toString(counts); if (!sig.equals(c.apexSent)) { if (!c.apexSent.isEmpty()) out.add(Codec2020.encodePlayerInterfaceClose(1)); c.apexSent = sig; out.add(Codec2020.encodePlayerInterface(1, 150, counts)); } }
        }
        if (e.alive && !c.lastAnimal.equals(e.prog.name)) { c.lastAnimal = e.prog.name; Integer t = Game.clientAnimalId(e.prog.name); out.add(Codec2020.encodeAnimal(t != null ? t : 1, 0, 1, e.id, 0)); }
        if (e.alive && e.prog.pendingChoices != null && !c.menuOpen) {
            List<Choice> ch = new ArrayList<>(); for (String n : e.prog.pendingChoices) if (Game.clientCompatible2020(n)) ch.add(new Choice(Game.clientAnimalId(n), Session.menuBiome(n)));
            if (!ch.isEmpty()) { out.add(Codec2020.encodeUpgradeMenu(0, 1, MENU_SECONDS, ch)); c.menuOpen = true; c.menuAt = g.tick; }
        }
        // the client prints "Choose an upgrade: (auto in Ns)" and expects the server to pick when it runs out: first (highlighted) option
        if (c.menuOpen && e.alive && e.prog.pendingChoices != null && g.tick - c.menuAt >= Game.TICK_HZ * MENU_SECONDS) g.pickUpgrade(c.id, 0);
        if (c.menuOpen && e.prog.pendingChoices == null) { out.add(Codec2020.encodeUpgradeMenu(5, 0, 0, List.of())); c.menuOpen = false; }
        List<NewObj> news = new ArrayList<>(); List<UpdObj> upds = new ArrayList<>(); Set<Long> visible = new LinkedHashSet<>();
        for (Game.StaticObj s : g.statics) {
            boolean big = s.rect != null; if (!big && !near.test(new double[] { s.x, s.y, s.rad }, (long) s.id)) continue; visible.add((long) s.id);
            if (!c.known.contains((long) s.id)) news.add(new NewObj(s.id, s.otype, 0, s.x, s.y, s.rad, 0, 0, Double.NaN, 1, s.rect != null ? s.rect.w() : null, s.rect != null ? s.rect.h() : null, s.riverSpec, null));
        }
        for (var f : g.foodNear(e.x, e.y, R * 1.15)) {
            Integer ot = Codec2020.foodOType(f.type(), Wire.FOOD_OTYPE); long fid = f.id(); if (ot == null || (!c.known.contains(fid) && !near.test(new double[] { f.x(), f.y(), 0 }, -1L))) continue;
            visible.add(fid); if (!c.known.contains(fid)) news.add(NewObj.of(fid, ot, f.x(), f.y(), 12));
        }
        for (Entity p : g.players.values()) if (p.alive && (p.id == e.id || near.test(new double[] { p.x, p.y, 0 }, (long) p.id))) {
            Integer t = Game.clientAnimalId(p.prog.name); animal(g, c, news, upds, visible, p.id, p.name, t != null ? t : 1, p.x, p.y, g.radiusFor(p), p.hp, p.god || p.invulnUntilTick > g.tick, 0);
        }
        for (var a : g.ai) { long id = Session.AI_ID_BASE + (long) a.id; if (near.test(new double[] { a.x, a.y, 0 }, id)) { Integer t = Game.AI_CLIENT_ID_2020.get(a.type); animal(g, c, news, upds, visible, id, "", t != null ? t : 45, a.x, a.y, Game.radiusOf(2), 100, false, a.angle * 180 / Math.PI); } }
        for (var f : g.fire.projectiles.values()) {            // dragon fireballs / firestream particles: FireBall objects (otype 18) with a heading
            if (!near.test(new double[] { f.x, f.y, f.rad }, f.id)) continue; visible.add(f.id); double ang = (((f.angle + 90) % 360) + 360) % 360;
            if (!c.known.contains(f.id)) news.add(new NewObj(f.id, 18, 0, f.x, f.y, f.rad, 0, f.species, ang, 1, null, null, 0, null)); else upds.add(new UpdObj(f.id, 18, 0, f.x, f.y, f.rad, -1, false, ang, null));
        }
        List<Removed> removed = new ArrayList<>(); for (long id : c.known) if (!visible.contains(id)) removed.add(new Removed(id, 0));
        c.known = visible;
        List<Invite1v1> invites = new ArrayList<>(); for (var i : arena.invitesFor(e.id)) { Entity f = g.players.get(i.from); if (f != null) invites.add(new Invite1v1(i.id, f.name, Optional.ofNullable(Game.clientAnimalId(f.prog.name)).orElse(1), arena.winsOf(f.id), 0, f.kills, arena.secondsLeft(i))); }
        out.add(0, Codec2020.encodeWorld(new Header(e.x, e.y, 1, (long) Math.floor(e.prog.xp), 100, 0, "", null, null), news, upds, removed, 0, arena.canChallenge(e.id) && g.players.size() > 1, invites));
        return out;
    }
    private void animal(Game g, Conn2020 c, List<NewObj> news, List<UpdObj> upds, Set<Long> visible, long id, String nick, int type, double x, double y, double rad, double hp, boolean god, double angle) {
        visible.add(id); boolean retyped = c.known.contains(id) && !Integer.valueOf(type).equals(c.types.get(id)); c.types.put(id, type);   // an evolved animal is a different client class: announce it again as a new object
        if (!c.known.contains(id) || retyped) { news.add(new NewObj(id, 2, type, x, y, rad, 0, 0, Double.NaN, 1, null, null, 0, new AnimalNew(nick, 0, 0, 0, 0))); return; }
        Set<String> flags = new HashSet<>(); if (god) flags.add("invincible"); { Entity pe = g.players.get((int) id); if (pe != null && pe.burnUntil > g.tick) flags.add("onFire"); } if (arena.matchOf((int) id) != null) flags.add("isInArena");
        upds.add(new UpdObj(id, 2, type, x, y, rad, hp < 100 ? (int) Math.max(0, Math.floor(hp + 0.5)) : -1, false, Double.NaN, new AnimalUpd(angle, 0, flags, arena.winsOf((int) id))));
    }
}
