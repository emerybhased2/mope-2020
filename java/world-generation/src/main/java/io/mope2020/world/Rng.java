package io.mope2020.world;

/** Deterministic mulberry32 PRNG; bit-identical to world-generation/src/rng.ts for the same seed. */
public final class Rng {
    private int s;
    public Rng(long seed) { this.s = (int) seed; }
    public double next() {
        s += 0x6d2b79f5;
        int t = s;
        t = (t ^ (t >>> 15)) * (t | 1);
        t ^= t + (t ^ (t >>> 7)) * (t | 61);
        return Integer.toUnsignedLong(t ^ (t >>> 14)) / 4294967296.0;
    }
    public double range(double min, double max) { return next() * (max - min) + min; }
    public int integer(int min, int max) { return (int) Math.floor(range(min, max + 1)); }
}
