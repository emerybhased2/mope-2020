package io.mope2020.food;

import io.mope2020.food.FoodData.*;
import io.mope2020.world.*;
import io.mope2020.world.Shapes.BiomeRect;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Port of food/src/food.ts. */
public final class Foods {
    private Foods() {}
    public record FoodItem(int id, String type, double x, double y) {}
    /** floor for each food type per biome rect so rare foods are never rounded away */
    public static final int MIN_PER_BIOME = 8;
    /** Reconstructed per-biome density (items per 1M world-unit^2). NOT sourced. */
    public static final Map<String, Double> DENSITY = density();
    private static Map<String, Double> density() {
        Map<String, Double> m = new LinkedHashMap<>();
        m.put("berry", 90.0);
        m.put("arctic_berry", 60.0);
        m.put("plankton", 120.0);
        m.put("date", 25.0);
        m.put("raspberry", 8.0);
        m.put("seaweed", 25.0);
        m.put("starfish", 6.0);
        m.put("carrot", 4.0);
        m.put("brown_mushroom", 5.0);
        m.put("red_mushroom", 2.0);
        m.put("pear", 6.0);
        m.put("cloudberry", 6.0);
        m.put("kelp", 8.0);
        m.put("clam", 4.0);
        m.put("conch", 2.0);
        m.put("lilypad", 4.0);
        m.put("coconut", 6.0 / 8.0);
        m.put("banana", 4.0 / 8.0);
        m.put("arctic_nut", 5.0);
        m.put("orange", 5.0);
        m.put("cactus_pear", 10.0);
        m.put("melon", 3.0);
        m.put("melon_slice", 2.0);
        m.put("aloevera_leaf", 5.0);
        m.put("aloevera", 1.0);
        m.put("cactus", 1.0);
        m.put("mushroom_bush", 1.0);
        m.put("red_mushroom_", 0.0);
        return Map.copyOf(m);
    }
    @FunctionalInterface public interface Multiplier { double of(String biome, String type); }

    public static boolean canEat(Range eaterTiers, int tier) { return tier >= eaterTiers.min() && tier <= eaterTiers.max(); }
    /** XP for a tier-t eater: linear between the wiki's min (lowest eater tier) and max (highest). */
    public static long xpFor(FoodType f, int tier) {
        if (!canEat(f.eaterTiers(), tier)) return 0;
        int span = f.eaterTiers().max() - f.eaterTiers().min();
        double v = f.xp().min() + (span == 0 ? 0 : ((double) (tier - f.eaterTiers().min()) / span) * (f.xp().max() - f.xp().min()));
        return (long) Math.floor(v + 0.5);
    }
    public static boolean spawnable(String key) { return DENSITY.containsKey(key); }

    public static List<FoodItem> spawn(World world) { return spawn(world, world.config().seed(), (b, t) -> 1); }
    public static List<FoodItem> spawn(World world, long seed, Multiplier mul) {
        Rng rng = new Rng(seed ^ 0x9e3779b9);
        List<FoodItem> items = new ArrayList<>(); int id = 1;
        for (BiomeRect b : world.biomes()) for (FoodType f : FoodData.FOOD) {
            if (!spawnable(f.key()) || !f.biomes().contains(b.biome())) continue;
            double m = mul.of(b.biome().key, f.key());
            long n = m <= 0 ? 0 : Math.max(MIN_PER_BIOME, Math.round((DENSITY.get(f.key()) * m * b.w() * b.h()) / 1e6));
            for (long i = 0; i < n; i++) items.add(new FoodItem(id++, f.key(), rng.range(b.x() - b.w() / 2, b.x() + b.w() / 2), rng.range(b.y() - b.h() / 2, b.y() + b.h() / 2)));
        }
        return items;
    }
}
