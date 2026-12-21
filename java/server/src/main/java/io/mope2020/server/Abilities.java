package io.mope2020.server;

import com.fasterxml.jackson.databind.JsonNode;
import io.mope2020.common.Repo;
import java.util.*;

/**
 * Ability state machine driven by the DECODED modern-bundle table (shared/data/animals-modern.json). RECONSTRUCTED semantics; the only
 * gameplay effect is the `usingAbility` flag + HUD state (port of server/src/abilities.ts).
 */
public final class Abilities {
    public static final double PULSE_MS = 400;
    public record Def(double cooldownMs, Double durationMs, boolean toggle, Double cancelCooldownMs) {}
    public static final class State { public boolean active; public double endsAt, cdEnd, cdTotal; }

    private static final Map<String, String> ALIAS = Map.ofEntries(Map.entry("croc", "crocodile"), Map.entry("hippo", "hippopotamus"), Map.entry("the kraken", "kraken"), Map.entry("killer whale", "orca"),
        Map.entry("stringray", "stingray"), Map.entry("t-rex", "trex"), Map.entry("the yeti!", "yeti"), Map.entry("rhino", "rhinoceros"), Map.entry("blackwidow spider", "black_widow"),
        Map.entry("rattlesnake", "rattle_snake"), Map.entry("boa constrictor", "boa"), Map.entry("sea-horse", "sea_horse"), Map.entry("snow leopard", "snow_leopard"));
    private static String norm(String s) { return s.toLowerCase().replaceAll("[^a-z0-9]+", "_").replaceAll("^_|_$", ""); }
    public static String modernKey(String name) { String a = ALIAS.get(name.toLowerCase()); return a != null ? a : norm(name); }
    private static Double num(JsonNode n) { if (n == null || n.isNull()) return null; if (n.isTextual()) return n.asText().equals("inf") ? Double.POSITIVE_INFINITY : null; return n.isNumber() ? n.asDouble() : null; }

    private final Map<String, Def[]> table = new HashMap<>();
    private final Map<String, Map<String, Double>> comfort = new HashMap<>();
    public Abilities() {
        JsonNode animals = Repo.read("shared/data/animals-modern.json").get("animals");
        animals.fields().forEachRemaining(e -> {
            JsonNode r = e.getValue();
            table.put(e.getKey(), new Def[] { mk(r, 1), r.path("hasAbility2").asBoolean(false) ? mk(r, 2) : null });
            if (r.has("terrainSpeedComfort")) { Map<String, Double> m = new HashMap<>(); r.get("terrainSpeedComfort").fields().forEachRemaining(t -> m.put(t.getKey(), t.getValue().asDouble())); comfort.put(e.getKey(), m); }
        });
    }
    private static Def mk(JsonNode r, int n) {
        JsonNode mode = r.get("ability" + n + "InputMode"); if (mode == null || mode.isNull() || mode.asText().isEmpty()) return null;
        Double cd = num(r.get("ability" + n + "Cooldown"));
        return new Def(cd == null ? 0 : cd, num(r.get("ability" + n + "Duration")), mode.asText().equals("toggle"), num(r.get("ability" + n + "CancelCooldown")));
    }
    /** explicit per-species terrain speed multiplier ("land" | "water" | "mud"), or null when there is no override */
    public Double terrainMul(String animalName, String terrain) { Map<String, Double> m = comfort.get(modernKey(animalName)); return m == null ? null : m.get(terrain); }
    public Def[] defs(String animalName) { Def[] d = table.get(modernKey(animalName)); return d != null ? d : new Def[] { null, null }; }
    public State[] fresh() { return new State[] { new State(), new State() }; }
    public boolean ready(State s, double now) { return !s.active && now >= s.cdEnd; }
    private void begin(Def def, State s, double now) { s.active = true; s.endsAt = def.durationMs() == null ? now + PULSE_MS : Double.isInfinite(def.durationMs()) ? Double.POSITIVE_INFINITY : now + def.durationMs(); }
    private Double finish(Def def, State s, double now, boolean cancelled) {
        s.active = false; double cd = cancelled && def.cancelCooldownMs() != null ? def.cancelCooldownMs() : def.cooldownMs();
        s.cdTotal = Double.isFinite(cd) ? cd : 0; s.cdEnd = now + s.cdTotal; return s.cdTotal > 0 ? s.cdTotal : null;
    }
    private static boolean infCancel(Def d) { return d.cancelCooldownMs() != null && Double.isInfinite(d.cancelCooldownMs()) && !(d.durationMs() != null && Double.isInfinite(d.durationMs())); }
    /** key press / release for a slot. Returns a started cooldown in ms, or null. */
    public Double input(Def def, State s, boolean pressed, double now) {
        if (!def.toggle()) {
            if (pressed) { if (ready(s, now)) begin(def, s, now); return null; }
            if (s.active && def.durationMs() != null && !infCancel(def)) return finish(def, s, now, true);
            return null;
        }
        if (!pressed) return null;
        if (s.active) return infCancel(def) ? null : finish(def, s, now, true);
        if (ready(s, now)) begin(def, s, now); return null;
    }
    /** natural expiry; returns a started cooldown in ms, or null */
    public Double tick(Def def, State s, double now) { return s.active && now >= s.endsAt ? finish(def, s, now, false) : null; }
}
