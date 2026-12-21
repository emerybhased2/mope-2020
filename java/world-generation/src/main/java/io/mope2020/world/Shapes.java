package io.mope2020.world;

/** Geometry records, same field meaning as world-generation/src/types.ts (rects are given by their CENTRE). */
public final class Shapes {
    private Shapes() {}
    public record Rect(double x, double y, double w, double h) {}
    public record Circle(double x, double y, double r) {}
    public record BiomeRect(Biome biome, double x, double y, double w, double h) {}
    public record River(double x, double y, double w, double h, int spec) {}
}
