package io.mope2020.server;

import com.fasterxml.jackson.databind.JsonNode;
import io.mope2020.common.Repo;
import java.util.*;
import java.util.function.DoubleSupplier;

/** Dec-2020 rare animal forms (port of server/src/seasonal.ts; data in shared/data/seasonal-2020.json). */
public final class Seasonal {
    private Seasonal() {}
    public record Subspecies(String form, String base, String name, int chanceNum, int chanceDen, int coins, String art) {}
    public static final List<Subspecies> SUBSPECIES = new ArrayList<>();
    static {
        for (JsonNode s : Repo.read("shared/data/seasonal-2020.json").get("subspecies"))
            SUBSPECIES.add(new Subspecies(s.get("form").asText(), s.get("base").asText(), s.get("name").asText(), s.get("chance").get(0).asInt(), s.get("chance").get(1).asInt(), s.get("coins").asInt(), s.hasNonNull("art") ? s.get("art").asText() : null));
    }
    /** Independent per-form odds, first hit wins, rarest first. rng yields [0,1). */
    public static String rollForm(String animal, DoubleSupplier rng) {
        List<Subspecies> c = new ArrayList<>(); for (Subspecies s : SUBSPECIES) if (s.base().equalsIgnoreCase(animal)) c.add(s);
        c.sort(Comparator.comparingDouble(s -> (double) s.chanceNum() / s.chanceDen()));   // stable, like Array.sort
        double r = rng.getAsDouble(), acc = 0;
        for (Subspecies s : c) { acc += (double) s.chanceNum() / s.chanceDen(); if (r < acc) return s.form(); }
        return null;
    }
    public static int formCoins(String form) { if (form == null) return 0; for (Subspecies s : SUBSPECIES) if (s.form().equals(form)) return s.coins(); return 0; }
    /** skin item id the client resolves to bundled 2020 art; null when the form has no archived art */
    public static String formSkin(String form) {
        if (form == null) return null; String a = null; for (Subspecies s : SUBSPECIES) if (s.form().equals(form)) { a = s.art(); break; }
        if (a == null || a.isEmpty()) return null;
        return a.startsWith("frame:") ? "frame_" + a.substring(6) : "y2020_" + a.replaceAll("\\.png$", "");
    }
}
