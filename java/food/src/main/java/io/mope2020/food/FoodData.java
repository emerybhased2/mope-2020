package io.mope2020.food;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.world.Biome;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** Loads food/food-2020.json and food/ai-creatures-2020.json (the same data files the TypeScript build reads). */
public final class FoodData {
    private FoodData() {}
    public record Range(int min, int max) {}
    public record FoodType(String key, String name, Range xp, Range eaterTiers, List<Biome> biomes) {}
    public record AiType(String key, String name, List<Biome> biomes, Range xp, Range eaterTiers, boolean flees) {}

    public static final Path REPO_ROOT = findRoot();
    public static final List<FoodType> FOOD;
    public static final List<AiType> AI_TYPES;
    static {
        try {
            ObjectMapper om = new ObjectMapper();
            FOOD = new ArrayList<>();
            for (JsonNode n : om.readTree(Files.readString(REPO_ROOT.resolve("food/food-2020.json"))).get("food"))
                FOOD.add(new FoodType(n.get("key").asText(), n.get("name").asText(), range(n.get("xp")), range(n.get("eaterTiers")), biomes(n.get("biomes"))));
            AI_TYPES = new ArrayList<>();
            for (JsonNode n : om.readTree(Files.readString(REPO_ROOT.resolve("food/ai-creatures-2020.json"))).get("creatures"))
                AI_TYPES.add(new AiType(n.get("key").asText(), n.get("name").asText(), biomes(n.get("biomes")), range(n.get("xp")), range(n.get("eaterTiers")), n.get("flees").asBoolean()));
        } catch (IOException e) { throw new ExceptionInInitializerError(e); }
    }
    private static Range range(JsonNode n) { return new Range(n.get("min").asInt(), n.get("max").asInt()); }
    private static List<Biome> biomes(JsonNode n) { List<Biome> l = new ArrayList<>(); for (JsonNode b : n) l.add(Biome.of(b.asText())); return l; }
    private static Path findRoot() {
        String prop = System.getProperty("repo.root");
        Path d = prop != null ? Path.of(prop).toAbsolutePath().normalize() : Path.of("").toAbsolutePath();
        for (Path p = d; p != null; p = p.getParent()) if (Files.exists(p.resolve("PROGRESS.md"))) return p;
        throw new IllegalStateException("repo root (PROGRESS.md) not found from " + d);
    }
    public static FoodType food(String key) { return FOOD.stream().filter(f -> f.key().equals(key)).findFirst().orElse(null); }
    public static AiType ai(String key) { return AI_TYPES.stream().filter(a -> a.key().equals(key)).findFirst().orElseThrow(); }
}
