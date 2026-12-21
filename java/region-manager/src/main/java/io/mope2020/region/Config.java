package io.mope2020.region;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import java.util.regex.Pattern;

/** Region/instance configuration (port of region-manager/src/config.ts). Secrets come from the environment, never the file. */
public final class Config {
    public record Instance(String id, String name, int port, Integer wssPort, long seed, int capacity, String mode, Integer controlPort, Map<String, String> env) {}
    public record Region(String id, List<Instance> instances) {}
    public record Restart(double maxPerWindow, double windowMs, List<Long> backoffMs) {}
    public record Manager(String masterUrl, String publicHost, String serverEntry, String javaBin, String sandboxDataDir, List<Region> regions, Restart restart, long drainTimeoutMs, long killTimeoutMs) {}
    public static final Restart DEFAULT_RESTART = new Restart(5, 60_000, List.of(500L, 1000L, 2000L, 5000L));

    private Config() {}
    private static ConfigError bad(String m) { return new ConfigError(m); }
    private static final Pattern HOST = Pattern.compile("^[\\w.-]+$"), RID = Pattern.compile("^[\\w ./-]{1,32}$"), IID = Pattern.compile("^[\\w.-]{1,48}$");
    private static double num(JsonNode v, double d) { if (v == null || v.isNull()) return d; if (v.isNumber()) return v.asDouble(); if (v.isTextual()) { try { return v.asText().trim().isEmpty() ? 0 : Double.parseDouble(v.asText()); } catch (NumberFormatException e) { return Double.NaN; } } if (v.isBoolean()) return v.asBoolean() ? 1 : 0; return Double.NaN; }
    private static boolean isInt(double d) { return !Double.isNaN(d) && !Double.isInfinite(d) && d == Math.floor(d); }

    public static Manager parse(JsonNode raw) {
        if (raw == null || !raw.isObject()) throw bad("config must be an object");
        if (!raw.hasNonNull("serverEntry") || !raw.get("serverEntry").isTextual() || raw.get("serverEntry").asText().isEmpty()) throw bad("serverEntry required");
        if (!raw.hasNonNull("publicHost") || !raw.get("publicHost").isTextual() || !HOST.matcher(raw.get("publicHost").asText()).matches()) throw bad("publicHost required (hostname or IP)");
        if (!raw.has("regions") || !raw.get("regions").isArray() || raw.get("regions").isEmpty()) throw bad("regions must be a non-empty array");
        Set<String> ids = new HashSet<>(); Set<Integer> ports = new HashSet<>(); List<Region> regions = new ArrayList<>();
        for (JsonNode r : raw.get("regions")) {
            if (!r.hasNonNull("id") || !r.get("id").isTextual() || !RID.matcher(r.get("id").asText()).matches()) throw bad("region id invalid");
            String rid = r.get("id").asText(); if (!r.has("instances") || !r.get("instances").isArray() || r.get("instances").isEmpty()) throw bad("region " + rid + ": instances required");
            List<Instance> l = new ArrayList<>(); for (JsonNode i : r.get("instances")) l.add(checkInstance(i, ids, ports)); regions.add(new Region(rid, l));
        }
        JsonNode rs = raw.get("restart"); double max = DEFAULT_RESTART.maxPerWindow(), win = DEFAULT_RESTART.windowMs(); List<Long> back = DEFAULT_RESTART.backoffMs();
        if (rs != null && rs.isObject()) { max = num(rs.get("maxPerWindow"), max); win = num(rs.get("windowMs"), win);
            if (rs.has("backoffMs")) { if (!rs.get("backoffMs").isArray()) throw bad("restart policy invalid"); List<Long> bl = new ArrayList<>(); for (JsonNode b : rs.get("backoffMs")) bl.add((long) b.asDouble()); back = bl; } }
        if (!(max >= 0) || !(win > 0) || back.isEmpty()) throw bad("restart policy invalid");
        String sd = raw.hasNonNull("sandboxDataDir") ? raw.get("sandboxDataDir").asText() : null;
        return new Manager(raw.hasNonNull("masterUrl") ? raw.get("masterUrl").asText() : null, raw.get("publicHost").asText(), raw.get("serverEntry").asText(), raw.hasNonNull("javaBin") ? raw.get("javaBin").asText() : null, sd,
            regions, new Restart(max, win, back), (long) num(raw.get("drainTimeoutMs"), 30_000), (long) num(raw.get("killTimeoutMs"), 5_000));
    }
    public static Instance checkInstance(JsonNode i, Set<String> ids, Set<Integer> ports) {
        if (i == null || !i.hasNonNull("id") || !i.get("id").isTextual() || !IID.matcher(i.get("id").asText()).matches()) throw bad("instance id invalid");
        String id = i.get("id").asText(); if (ids.contains(id)) throw bad("duplicate instance id " + id);
        double p = num(i.get("port"), Double.NaN), w = num(i.get("wssPort"), 0);
        if (!isInt(p) || p < 1 || p > 65535) throw bad(id + ": bad port"); int port = (int) p; if (ports.contains(port)) throw bad(id + ": port " + port + " already used");
        if (w != 0 && (!isInt(w) || w < 1 || w > 65535 || ports.contains((int) w) || (int) w == port)) throw bad(id + ": bad wssPort"); int wss = (int) w;
        double cap = num(i.get("capacity"), 50); if (!isInt(cap) || cap < 1 || cap > 1000) throw bad(id + ": capacity 1-1000");
        double seed = num(i.get("seed"), 1); if (!isInt(seed)) throw bad(id + ": seed must be an integer");
        ids.add(id); ports.add(port); if (wss != 0) ports.add(wss);
        String mode = i.hasNonNull("mode") ? i.get("mode").asText() : "normal"; if (!mode.equals("normal") && !mode.equals("sandbox")) throw bad(id + ": mode must be normal|sandbox");
        double cp = num(i.get("controlPort"), 0);
        if (cp != 0) { if (!mode.equals("sandbox")) throw bad(id + ": controlPort only for sandbox"); if (!isInt(cp) || cp < 1 || cp > 65535 || ports.contains((int) cp) || (int) cp == port || (int) cp == wss) throw bad(id + ": bad controlPort"); ports.add((int) cp); }
        Map<String, String> env = null; if (i.has("env") && i.get("env").isObject()) { env = new LinkedHashMap<>(); for (var it = i.get("env").fields(); it.hasNext();) { var e = it.next(); env.put(e.getKey(), e.getValue().asText()); } }
        return new Instance(id, i.hasNonNull("name") ? i.get("name").asText() : null, port, wss != 0 ? wss : null, (long) seed, (int) cap, mode, cp != 0 ? (int) cp : null, env);
    }
}
