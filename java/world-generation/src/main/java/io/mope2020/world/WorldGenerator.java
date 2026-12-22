package io.mope2020.world;

import io.mope2020.world.Shapes.*;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;

/** Port of world-generation/src/generate.ts. Same seed -> same world as the TypeScript generator (checked by the golden test). */
public final class WorldGenerator {
    /** Which land corner holds the minimap forest block, picked per region from the seed (seed 1 = bottom-right, like the live map). */
    public static final String[] FOREST_CORNERS = { "top-left", "top-right", "bottom-left", "bottom-right" };
    public static int forestCornerIndex(long seed) { return (int) Math.floorMod(seed + 2, 4L); }

    private WorldGenerator() {}

    public static World generate(WorldConfig config) {
        final int W = config.width(), H = config.height();
        final Rng rng = new Rng(config.seed());
        final boolean orig = config.layout() == WorldConfig.Layout.ORIGINAL;
        final long oceanW = orig ? Math.round(W * 0.19) : Math.round((double) W / ((double) W / 1000)) * 2;
        final double arcticH = orig ? Math.round(H * 0.18) : H / 4.0;
        final double desertH = config.desert() ? (orig ? Math.round(H * 0.18) : H / 4.0) : 0;
        final double landTop = arcticH, landBottom = H - desertH;
        final double landX0 = oceanW, landX1 = W - oceanW;

        List<BiomeRect> biomes = new ArrayList<>(List.of(
            new BiomeRect(Biome.ARCTIC, W / 2.0, arcticH / 2, W, arcticH),
            new BiomeRect(Biome.OCEAN, oceanW / 2.0, (landTop + landBottom) / 2, oceanW, landBottom - landTop),
            new BiomeRect(Biome.OCEAN, W - oceanW / 2.0, (landTop + landBottom) / 2, oceanW, landBottom - landTop),
            new BiomeRect(Biome.LAND, W / 2.0, (landTop + landBottom) / 2, landX1 - landX0, landBottom - landTop)));
        if (config.desert()) biomes.add(new BiomeRect(Biome.DESERT, W / 2.0, H - desertH / 2, W, desertH));
        final BiomeRect land = biomes.stream().filter(b -> b.biome() == Biome.LAND).findFirst().orElseThrow();

        final double bw = orig ? 220 : 300;
        List<Rect> beaches = new ArrayList<>();
        for (int i = 0; i < 2; i++) beaches.add(new Rect(i == 1 ? oceanW + bw / 2 : W - oceanW - bw / 2, (landTop + landBottom) / 2, bw, landBottom - landTop));

        final double span = landBottom - landTop;
        final double[] riverY = orig
            ? new double[] { landTop + span * 0.31, landTop + span * 0.69 }
            : new double[] { landTop + span * 0.25, landTop + span * 0.75 };
        List<River> rivers = new ArrayList<>();
        for (int i = 0; i < riverY.length; i++)
            rivers.add(new River(W / 2.0, riverY[i], orig ? Math.round((landX1 - landX0) * 0.96) : W / 2.0 + 600, orig ? 260 : 300, i % 2));

        final WorldConfig.Counts n = config.counts();
        List<Circle> mud = new ArrayList<>(), lakes = new ArrayList<>(), hills = new ArrayList<>(), berrySpots = new ArrayList<>();
        // NOTE: the argument evaluation order below mirrors the object-literal property order of the TypeScript source
        // ({ ...inLand(500), y: nearRiver(), r: ... }): inLand draws x then y, nearRiver draws again, then r.
        for (int i = 0; i < n.mud(); i++) { double[] p = inLand(rng, land, 500); double y = nearRiver(rng, orig, riverY, land); mud.add(new Circle(p[0], y, rng.range(60, 140))); }
        for (int i = 0; i < n.lakes(); i++) { double[] p = inLand(rng, land, 500); double y = nearRiver(rng, orig, riverY, land); lakes.add(new Circle(p[0], y, rng.range(150, 300))); }
        if (orig) for (int i = 0; i < 3; i++) lakes.add(new Circle(land.x() + (i - 1) * 520, land.y() + (i == 1 ? -260 : 200), rng.range(380, 520)));
        for (int i = 0; i < n.arcticLakes(); i++) lakes.add(new Circle(((i + 1) * 2000.0) % W, rng.range(0, arcticH - 300), rng.range(150, 300)));
        final double hillMaxY = orig && config.desert() ? H - desertH : H;
        for (int i = 0; i < n.hills(); i++) {
            double x = orig ? rng.range(landX0 + 200, landX1 - 200) : rng.range(0, W);
            double y = rng.range(0, hillMaxY);
            hills.add(new Circle(x, y, orig ? rng.range(50, 140) : rng.range(40, 120)));
        }
        if (orig && config.desert()) {
            double dz = H - desertH / 2;
            long dunes = Math.round(n.mud() * 0.8);
            for (long i = 0; i < dunes; i++) { double x = rng.range(300, W - 300); double y = rng.range(H - desertH + 250, H - 250); mud.add(new Circle(x, y, rng.range(120, 260))); }
            for (int i = 0; i < 4; i++) { double x = rng.range(W * 0.15, W * 0.85); double y = rng.range(dz - desertH * 0.3, dz + desertH * 0.3); lakes.add(new Circle(x, y, rng.range(160, 260))); }
        }
        for (int i = 0; i < n.berrySpots(); i++) { double[] p = inLand(rng, land, 300); berrySpots.add(new Circle(p[0], p[1], 60)); }

        EnumMap<Biome, Rect> spawn = new EnumMap<>(Biome.class);
        for (BiomeRect b : biomes) spawn.putIfAbsent(b.biome(), new Rect(b.x(), b.y(), Math.max(0, b.w() - 600), Math.max(0, b.h() - 600)));
        return new World(config, biomes, beaches, rivers, lakes, mud, hills, berrySpots, spawn);
    }

    private static double[] inLand(Rng rng, BiomeRect land, double m) {
        double x = rng.range(land.x() - land.w() / 2 + m, land.x() + land.w() / 2 - m);
        double y = rng.range(land.y() - land.h() / 2 + m, land.y() + land.h() / 2 - m);
        return new double[] { x, y };
    }
    private static double clampY(BiomeRect land, double y) { return Math.min(land.y() + land.h() / 2 - 300, Math.max(land.y() - land.h() / 2 + 300, y)); }
    private static double nearRiver(Rng rng, boolean orig, double[] riverY, BiomeRect land) {
        if (orig) return clampY(land, riverY[rng.integer(0, riverY.length - 1)] + rng.range(-700, 700));
        int k = rng.integer(0, 4);
        return clampY(land, k == 1 ? rng.range(riverY[0] - 1250, riverY[0] - 500)
                          : k == 2 ? rng.range(riverY[1] + 500, riverY[1] + 1250)
                          : rng.range(land.y() - 1000, land.y() + 1000));
    }
}
