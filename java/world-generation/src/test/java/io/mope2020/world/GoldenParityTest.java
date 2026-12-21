package io.mope2020.world;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.world.Shapes.*;
import java.io.InputStream;
import java.util.HexFormat;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The Java generator must reproduce the TypeScript generator exactly (golden-world.json is written by the TS build). */
class GoldenParityTest {
    static final double EPS = 1e-6;
    static JsonNode golden;
    static { try (InputStream in = GoldenParityTest.class.getResourceAsStream("/golden-world.json")) { golden = new ObjectMapper().readTree(in); } catch (Exception e) { throw new RuntimeException(e); } }

    @Test void rngMatchesTypeScript() {
        Rng r = new Rng(123);
        for (JsonNode v : golden.get("rng")) assertEquals(v.asDouble(), r.next(), 0.0);
        for (JsonNode v : golden.get("rngInt")) assertEquals(v.asInt(), r.integer(3, 9));
    }

    @Test void worldsMatchTypeScript() {
        for (JsonNode g : golden.get("worlds")) {
            WorldConfig cfg = g.get("layout").asText().equals("original") ? WorldConfig.original(g.get("seed").asLong()) : WorldConfig.reconstructed(g.get("seed").asLong());
            World w = WorldGenerator.generate(cfg); String tag = g.get("layout").asText() + "/" + g.get("seed").asText();
            JsonNode t = g.get("world");
            assertEquals(t.get("config").get("width").asInt(), w.config().width(), tag);
            circles(t.get("lakes"), w.lakes(), tag + " lakes"); circles(t.get("mud"), w.mud(), tag + " mud");
            circles(t.get("hills"), w.hills(), tag + " hills"); circles(t.get("berrySpots"), w.berrySpots(), tag + " berrySpots");
            assertEquals(t.get("biomes").size(), w.biomes().size(), tag);
            for (int i = 0; i < w.biomes().size(); i++) { JsonNode b = t.get("biomes").get(i); BiomeRect j = w.biomes().get(i);
                assertEquals(b.get("biome").asText(), j.biome().key, tag); assertEquals(b.get("x").asDouble(), j.x(), EPS, tag); assertEquals(b.get("y").asDouble(), j.y(), EPS, tag); assertEquals(b.get("w").asDouble(), j.w(), EPS, tag); assertEquals(b.get("h").asDouble(), j.h(), EPS, tag); }
            assertEquals(t.get("rivers").size(), w.rivers().size(), tag);
            for (int i = 0; i < w.rivers().size(); i++) { JsonNode r = t.get("rivers").get(i); River j = w.rivers().get(i);
                assertEquals(r.get("y").asDouble(), j.y(), EPS, tag); assertEquals(r.get("w").asDouble(), j.w(), EPS, tag); assertEquals(r.get("spec").asInt(), j.spec(), tag); }
            assertEquals(g.get("mapinfo").asText(), HexFormat.of().formatHex(MapInfo.encode(w)), tag + " mapinfo");
            for (JsonNode p : g.get("probes")) { Biome b = w.biomeAt(p.get(0).asDouble(), p.get(1).asDouble()); assertEquals(p.get(2).isNull() ? null : p.get(2).asText(), b == null ? null : b.key, tag + " biomeAt"); }
        }
    }

    @Test void originalLayoutHasDunesOasesAndNoDesertHills() {
        World w = WorldGenerator.generate(WorldConfig.original(9)); BiomeRect d = w.biome(Biome.DESERT);
        assertTrue(w.hills().stream().allMatch(h -> h.y() < d.y() - d.h() / 2 && w.biomeAt(h.x(), h.y()) != Biome.OCEAN));
        assertTrue(w.lakes().stream().anyMatch(l -> l.y() > d.y() - d.h() / 2) && w.mud().stream().anyMatch(m -> m.y() > d.y() - d.h() / 2));
    }

    static void circles(JsonNode exp, List<Circle> got, String tag) {
        assertEquals(exp.size(), got.size(), tag);
        for (int i = 0; i < got.size(); i++) { assertEquals(exp.get(i).get("x").asDouble(), got.get(i).x(), EPS, tag + "#" + i); assertEquals(exp.get(i).get("y").asDouble(), got.get(i).y(), EPS, tag + "#" + i); assertEquals(exp.get(i).get("r").asDouble(), got.get(i).r(), EPS, tag + "#" + i); }
    }
}
