package io.mope2020.master;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import java.util.function.LongSupplier;
import java.util.function.Function;
import java.util.regex.Pattern;

/** Server registry: regional game servers register, heartbeat, drain and expire here (port of master-server/src/registry.ts). */
public final class Registry {
    public enum Status { online, draining, offline }
    public static final class GameServer {
        public String id, name, region, mode, host, ipv4; public int port, wssPort, capacity, players; public Status status; public long registeredAt, lastSeen;
    }
    public static final long TTL_MS = 15_000, PURGE_MS = 10 * 60_000; public static final int UNKNOWN_COUNT = 60000;
    private static final Pattern IPV4 = Pattern.compile("^(25[0-5]|2[0-4]\\d|1?\\d?\\d)(\\.(25[0-5]|2[0-4]\\d|1?\\d?\\d)){3}$"), ID = Pattern.compile("^[\\w.-]+$"), BADCHAR = Pattern.compile("[\\u0000-\\u001f<>]");

    public final Map<String, GameServer> servers = new LinkedHashMap<>();
    private final LongSupplier now; private final Function<String, String> resolve4;
    public Registry() { this(System::currentTimeMillis, Registry::defaultResolve4); }
    public Registry(LongSupplier now, Function<String, String> resolve4) { this.now = now; this.resolve4 = resolve4; }

    public static boolean isIPv4(String h) { return IPV4.matcher(h).matches(); }
    private static String str(JsonNode v, int max, String code) { if (v == null || !v.isTextual() || v.asText().isEmpty() || v.asText().length() > max || BADCHAR.matcher(v.asText()).find()) throw new RegistryError(400, code); return v.asText(); }
    private static int num(JsonNode v, int lo, int hi, String code) {
        double n; if (v == null) n = Double.NaN; else if (v.isNull()) n = 0; else if (v.isNumber()) n = v.asDouble(); else if (v.isTextual()) { try { n = v.asText().trim().isEmpty() ? 0 : Double.parseDouble(v.asText()); } catch (NumberFormatException e) { n = Double.NaN; } } else if (v.isBoolean()) n = v.asBoolean() ? 1 : 0; else n = Double.NaN;
        if (Double.isNaN(n) || n != Math.floor(n) || Double.isInfinite(n) || n < lo || n > hi) throw new RegistryError(400, code); return (int) n;
    }
    private static JsonNode orElse(JsonNode v, JsonNode d) { return v == null || v.isNull() ? d : v; }

    public synchronized GameServer register(JsonNode b) {
        String id = str(b.get("id"), 48, "bad_id"); if (!ID.matcher(id).matches()) throw new RegistryError(400, "bad_id");
        String host = str(b.get("host"), 253, "bad_host"); GameServer prev = servers.get(id); long t = now.getAsLong();
        var nf = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance;
        GameServer s = new GameServer(); s.id = id; s.name = str(orElse(b.get("name"), nf.textNode(id)), 32, "bad_name"); s.region = str(b.get("region"), 32, "bad_region");
        s.mode = b.hasNonNull("mode") && b.get("mode").asText().equals("sandbox") ? "sandbox" : "normal"; s.host = host; s.ipv4 = isIPv4(host) ? host : resolve4.apply(host);
        s.port = num(orElse(b.get("port"), nf.numberNode(7020)), 1, 65535, "bad_port"); s.wssPort = num(orElse(b.get("wssPort"), nf.numberNode(7021)), 1, 65535, "bad_port");
        s.capacity = num(orElse(b.get("capacity"), nf.numberNode(100)), 1, 10000, "bad_capacity"); s.players = 0;
        s.status = prev != null && prev.status == Status.draining ? Status.draining : Status.online; s.registeredAt = prev != null ? prev.registeredAt : t; s.lastSeen = t;
        servers.put(id, s); return s;
    }
    public synchronized GameServer heartbeat(String id, JsonNode players) {
        GameServer s = servers.get(id); if (s == null) throw new RegistryError(404, "unknown_server");
        s.players = num(players, 0, 100000, "bad_players"); s.lastSeen = now.getAsLong(); if (s.status == Status.offline) s.status = Status.online; return s;
    }
    public synchronized boolean deregister(String id) { return servers.remove(id) != null; }
    public synchronized GameServer setDraining(String id, boolean on) { GameServer s = servers.get(id); if (s == null) throw new RegistryError(404, "unknown_server"); s.status = on ? Status.draining : Status.online; return s; }
    public synchronized void sweep() {
        long t = now.getAsLong();
        for (Iterator<GameServer> it = servers.values().iterator(); it.hasNext();) { GameServer s = it.next();
            if (t - s.lastSeen > PURGE_MS) it.remove(); else if (t - s.lastSeen > TTL_MS && s.status != Status.offline) s.status = Status.offline; }
    }
    public synchronized List<GameServer> list() { return new ArrayList<>(servers.values()); }
    public boolean full(GameServer s) { return s.players >= s.capacity; }
    public boolean joinable(GameServer s) { return s.status == Status.online && !full(s); }
    public synchronized int totalPlayers() { int n = 0; for (GameServer s : servers.values()) if (s.status != Status.offline) n += s.players; return n; }

    /** Reconstructed matchmaking policy: joinable only; prefer region; fill the busiest server below 80%, else the emptiest. */
    public synchronized GameServer matchmake(String region, Collection<String> exclude, String mode) {
        List<GameServer> ok = new ArrayList<>(); for (GameServer s : servers.values()) if (joinable(s) && !exclude.contains(s.id) && s.mode.equals(mode)) ok.add(s);
        List<GameServer> inRegion = region == null || region.isEmpty() ? List.of() : ok.stream().filter(s -> s.region.equals(region)).toList();
        List<GameServer> pool = new ArrayList<>(inRegion.isEmpty() ? ok : inRegion); if (pool.isEmpty()) return null;
        List<GameServer> warm = new ArrayList<>(); for (GameServer s : pool) if (s.players < s.capacity * 0.8) warm.add(s);
        warm.sort((a, b) -> b.players != a.players ? Integer.compare(b.players, a.players) : a.id.compareTo(b.id));
        if (!warm.isEmpty()) return warm.get(0);
        pool.sort((a, b) -> a.players != b.players ? Integer.compare(a.players, b.players) : a.id.compareTo(b.id)); return pool.get(0);
    }
    private static String defaultResolve4(String host) { try { for (var a : java.net.InetAddress.getAllByName(host)) if (a instanceof java.net.Inet4Address) return a.getHostAddress(); } catch (Exception e) { } return null; }
}
