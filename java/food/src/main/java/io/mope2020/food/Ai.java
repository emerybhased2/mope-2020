package io.mope2020.food;

import io.mope2020.food.FoodData.AiType;
import io.mope2020.world.*;
import io.mope2020.world.Shapes.BiomeRect;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Port of food/src/ai.ts (reconstructed AI constants, NOT sourced). */
public final class Ai {
    private Ai() {}
    public static final double WANDER_SPEED = 1.2, FLEE_SPEED = 3.2, FLEE_RADIUS = 350, TURN_RATE = 0.15;
    public static final int RESPAWN_SECONDS = 20;
    public record Threat(double x, double y, int tier) {}
    public static final class Creature {
        public final int id; public final String type; public double x, y, angle; public boolean fleeing;
        public Creature(int id, String type, double x, double y, double angle) { this.id = id; this.type = type; this.x = x; this.y = y; this.angle = angle; }
    }
    public static final Map<String, Integer> DEFAULT_PER_BIOME = Map.of("ocean", 30, "arctic", 40, "land", 25, "desert", 0);

    public static List<Creature> spawn(World world, Map<String, Integer> perBiome, long seed) {
        Rng rng = new Rng(seed ^ 0x51ed270b); List<Creature> out = new ArrayList<>(); int id = 1;
        for (AiType t : FoodData.AI_TYPES) for (Biome biome : t.biomes()) {
            BiomeRect r = world.biomes().stream().filter(b -> b.biome() == biome).findFirst().orElse(null);
            long same = FoodData.AI_TYPES.stream().filter(a -> a.biomes().contains(biome)).count();
            long share = Math.round((double) perBiome.getOrDefault(biome.key, 0) / same);
            for (long i = 0; i < share; i++) {
                double x = rng.range(r.x() - r.w() / 2, r.x() + r.w() / 2), y = rng.range(r.y() - r.h() / 2, r.y() + r.h() / 2), a = rng.range(0, Math.PI * 2);
                out.add(new Creature(id++, t.key(), x, y, a));
            }
        }
        return out;
    }
    public static List<Creature> spawn(World world) { return spawn(world, DEFAULT_PER_BIOME, world.config().seed()); }

    /** One tick (dt in ticks of 1/25 s). Stays inside its biome; flees from threats that can eat it. */
    public static void step(Creature c, World world, List<Threat> threats, Rng rng, double dt) {
        AiType t = FoodData.ai(c.type); Threat nearest = null; double best = FLEE_RADIUS * FLEE_RADIUS;
        if (t.flees()) for (Threat th : threats) {
            if (!Foods.canEat(t.eaterTiers(), th.tier())) continue;
            double d = Math.pow(th.x() - c.x, 2) + Math.pow(th.y() - c.y, 2);
            if (d < best) { best = d; nearest = th; }
        }
        c.fleeing = nearest != null;
        if (nearest != null) c.angle = Math.atan2(c.y - nearest.y(), c.x - nearest.x()); else c.angle += rng.range(-TURN_RATE, TURN_RATE);
        double sp = (c.fleeing ? FLEE_SPEED : WANDER_SPEED) * dt, nx = c.x + Math.cos(c.angle) * sp, ny = c.y + Math.sin(c.angle) * sp;
        Biome home = world.biomeAt(c.x, c.y);
        if (world.biomeAt(nx, ny) == home) { c.x = nx; c.y = ny; } else c.angle += Math.PI;
    }
}
