package io.mope2020.gameplay;

import com.fasterxml.jackson.databind.JsonNode;
import io.mope2020.common.Repo;
import java.util.*;

/** Port of gameplay/src/data.ts: tier windows, progression table, 2020 roster. */
public final class GameData {
    private GameData() {}
    public record Window(int[] prey, int[] predators) {}
    public record Prog(String animal, int tier, Integer xpToEnter, Integer xpToEvolve, List<String> evolvesInto) {}
    public record RosterAnimal(int id, String name, Integer tier, String biome, boolean aiCreature) {}

    public static final Map<Integer, Window> WINDOWS = new HashMap<>();
    public static final List<Prog> PROGRESSION = new ArrayList<>();
    public static final List<RosterAnimal> ROSTER = new ArrayList<>();
    public static final Map<String, RosterAnimal> BY_NAME = new LinkedHashMap<>();
    public static final Map<String, Prog> PROG_OF = new LinkedHashMap<>();
    private static final Map<String, String> ALIAS = Map.of("croc", "crocodile", "stringray", "stingray", "sea-horse", "seahorse", "the kraken", "kraken", "the yeti!", "yeti", "t-rex", "t-rex");

    public static String canon(String n) { String l = n.toLowerCase(); return ALIAS.getOrDefault(l, l); }

    static {
        JsonNode prog = Repo.read("shared/data/progression-2020.json");
        prog.get("tierWindows").fields().forEachRemaining(e -> WINDOWS.put(Integer.parseInt(e.getKey()), new Window(pair(e.getValue().get("prey")), pair(e.getValue().get("predators")))));
        for (JsonNode a : prog.get("animals")) {
            List<String> into = null; if (a.hasNonNull("evolvesInto")) { into = new ArrayList<>(); for (JsonNode x : a.get("evolvesInto")) into.add(x.asText()); }
            PROGRESSION.add(new Prog(a.get("animal").asText(), a.get("tier").asInt(), a.hasNonNull("xpToEnter") ? a.get("xpToEnter").asInt() : null, a.hasNonNull("xpToEvolve") ? a.get("xpToEvolve").asInt() : null, into));
        }
        for (JsonNode a : Repo.read("shared/data/roster-2020.json").get("animals"))
            ROSTER.add(new RosterAnimal(a.get("id").asInt(), a.get("name").asText(), a.hasNonNull("tier") ? a.get("tier").asInt() : null, a.get("biome").asText(), a.path("aiCreature").asBoolean(false)));
        for (RosterAnimal a : ROSTER) if (!a.aiCreature()) BY_NAME.put(canon(a.name()), a);
        for (Prog p : PROGRESSION) PROG_OF.put(canon(p.animal()), p);
    }
    private static int[] pair(JsonNode n) { return n == null || n.isNull() ? null : new int[] { n.get(0).asInt(), n.get(1).asInt() }; }
}
