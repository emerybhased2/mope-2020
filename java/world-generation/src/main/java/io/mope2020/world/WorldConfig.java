package io.mope2020.world;

public record WorldConfig(long seed, int width, int height, boolean desert, Layout layout, Counts counts) {
    public enum Layout { ORIGINAL, RECONSTRUCTED }
    public record Counts(int hills, int mud, int lakes, int arcticLakes, int berrySpots) {}

    public static final WorldConfig DEFAULT = new WorldConfig(1, 14000, 12000, true, Layout.ORIGINAL, new Counts(700, 36, 12, 6, 700));
    public static final WorldConfig RECONSTRUCTED = new WorldConfig(1, 9000, 8000, true, Layout.RECONSTRUCTED, new Counts(300, 15, 5, 3, 300));

    public static WorldConfig original(long seed) { return DEFAULT.withSeed(seed); }
    public static WorldConfig reconstructed(long seed) { return RECONSTRUCTED.withSeed(seed); }
    public WorldConfig withSeed(long s) { return new WorldConfig(s, width, height, desert, layout, counts); }
    public WorldConfig withDesert(boolean d) { return new WorldConfig(seed, width, height, d, layout, counts); }
    public WorldConfig withSize(int w, int h) { return new WorldConfig(seed, w, h, desert, layout, counts); }
    public WorldConfig withCounts(Counts c) { return new WorldConfig(seed, width, height, desert, layout, c); }
}
