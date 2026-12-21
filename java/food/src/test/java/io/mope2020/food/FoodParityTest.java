package io.mope2020.food;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.food.Foods.FoodItem;
import io.mope2020.world.*;
import java.io.InputStream;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Java food/AI behaviour must reproduce the TypeScript implementation (golden-food.json written by the TS build). */
class FoodParityTest {
    static final JsonNode golden;
    static { try (InputStream in = FoodParityTest.class.getResourceAsStream("/golden-food.json")) { golden = new ObjectMapper().readTree(in); } catch (Exception e) { throw new RuntimeException(e); } }
    static World world(JsonNode g) { return WorldGenerator.generate(g.get("layout").asText().equals("original") ? WorldConfig.original(g.get("seed").asLong()) : WorldConfig.reconstructed(g.get("seed").asLong())); }

    @Test void foodSpawnMatches() {
        for (JsonNode g : golden.get("worlds")) {
            World w = world(g); List<FoodItem> got = Foods.spawn(w); JsonNode exp = g.get("food");
            assertEquals(exp.size(), got.size());
            for (int i = 0; i < got.size(); i++) { JsonNode e = exp.get(i); FoodItem f = got.get(i);
                assertEquals(e.get("id").asInt(), f.id()); assertEquals(e.get("type").asText(), f.type());
                assertEquals(e.get("x").asDouble(), f.x(), 1e-6); assertEquals(e.get("y").asDouble(), f.y(), 1e-6); }
            List<FoodItem> m = Foods.spawn(w, w.config().seed() + 9, (b, t) -> b.equals("arctic") ? 0 : t.equals("berry") ? 2 : 1);
            assertEquals(g.get("foodMul").get("n").asInt(), m.size());
            assertEquals(g.get("foodMul").get("sum").asDouble(), m.stream().mapToDouble(i -> i.x() + i.y()).sum(), 1e-3);
        }
    }
    @Test void everyFoodExistsInEveryBiome() {
        World w = WorldGenerator.generate(WorldConfig.original(9)); List<FoodItem> items = Foods.spawn(w);
        for (FoodData.FoodType f : FoodData.FOOD) { if (!Foods.spawnable(f.key())) continue;
            for (Biome b : f.biomes()) if (w.biome(b) != null) assertTrue(items.stream().filter(i -> i.type().equals(f.key()) && w.biomeAt(i.x(), i.y()) == b).count() >= Foods.MIN_PER_BIOME, f.key() + " in " + b); }
    }
    @Test void xpMatches() {
        for (JsonNode r : golden.get("xp")) assertEquals(r.get(2).asLong(), Foods.xpFor(FoodData.food(r.get(0).asText()), r.get(1).asInt()), r.toString());
    }
    @Test void aiSpawnAndStepMatch() {
        for (JsonNode g : golden.get("worlds")) {
            World w = world(g); List<Ai.Creature> ai = Ai.spawn(w); Rng rng = new Rng(77);
            Shapes.BiomeRect land = w.biomes().get(3); List<Ai.Threat> thr = List.of(new Ai.Threat(land.x(), land.y(), 12));
            JsonNode exp = g.get("ai"); assertTrue(ai.size() >= exp.size());
            for (int k = 0; k < exp.size(); k++) { Ai.Creature c = ai.get(k); for (int i = 0; i < 30; i++) Ai.step(c, w, thr, rng, 1);
                assertEquals(exp.get(k).get("type").asText(), c.type); assertEquals(exp.get(k).get("x").asDouble(), c.x, 1e-6); assertEquals(exp.get(k).get("y").asDouble(), c.y, 1e-6); assertEquals(exp.get(k).get("angle").asDouble(), c.angle, 1e-6); }
        }
    }
}
