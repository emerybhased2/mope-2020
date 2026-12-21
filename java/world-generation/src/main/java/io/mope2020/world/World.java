package io.mope2020.world;

import io.mope2020.world.Shapes.*;
import java.util.EnumMap;
import java.util.List;

public record World(WorldConfig config, List<BiomeRect> biomes, List<Rect> beaches, List<River> rivers,
                    List<Circle> lakes, List<Circle> mud, List<Circle> hills, List<Circle> berrySpots,
                    EnumMap<Biome, Rect> spawn) {
    private static boolean inside(Rect r, double x, double y) { return Math.abs(x - r.x()) <= r.w() / 2 && Math.abs(y - r.y()) <= r.h() / 2; }

    /** Which biome a point lies in (first match), or null outside the map. */
    public Biome biomeAt(double x, double y) {
        for (BiomeRect b : biomes) if (inside(new Rect(b.x(), b.y(), b.w(), b.h()), x, y)) return b.biome();
        return null;
    }
    public BiomeRect biome(Biome b) { for (BiomeRect r : biomes) if (r.biome() == b) return r; return null; }
}
