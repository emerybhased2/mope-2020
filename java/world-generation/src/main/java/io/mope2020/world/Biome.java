package io.mope2020.world;

public enum Biome {
    LAND("land"), OCEAN("ocean"), ARCTIC("arctic"), DESERT("desert");
    public final String key;
    Biome(String key) { this.key = key; }
    public static Biome of(String key) { for (Biome b : values()) if (b.key.equals(key)) return b; throw new IllegalArgumentException(key); }
}
