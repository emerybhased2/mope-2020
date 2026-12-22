package io.mope2020.server;

import io.mope2020.food.Ai;
import io.mope2020.food.FoodData;
import io.mope2020.food.FoodData.AiType;
import io.mope2020.food.FoodData.FoodType;
import io.mope2020.food.Foods;
import io.mope2020.food.Foods.FoodItem;
import io.mope2020.gameplay.GameData;
import io.mope2020.gameplay.GameData.RosterAnimal;
import io.mope2020.gameplay.Rules;
import io.mope2020.world.*;
import io.mope2020.world.Shapes.*;
import java.util.*;
import java.util.function.Predicate;

/** The authoritative game engine (port of server/src/game.ts). Physics constants are reconstructed, NOT sourced. */
public final class Game {
    public static final int TICK_HZ = 25;
    public static final double BASE_SPEED = 6.5, SPEED_PER_TIER = 0.12, MIN_SPEED = 3, RADIUS_BASE = 18, RADIUS_PER_TIER = 2.6, FOOD_RADIUS = 12, AI_RADIUS = 18, MUD_SPEED = 0.6, BODY_OVERLAP = 0.7;
    public static final int FOOD_RESPAWN_TICKS = TICK_HZ * 30;
    public static double speedOf(int tier) { return Math.max(MIN_SPEED, BASE_SPEED - SPEED_PER_TIER * tier); }
    public static double radiusOf(int tier) { return RADIUS_BASE + RADIUS_PER_TIER * tier; }
    public static String modKey(String name) { return GameData.canon(name); }

    public enum GameMode { NORMAL, SANDBOX }
    public enum BotBehavior { IDLE, WANDER }
    public static final class Environment {
        public double foodRespawnSeconds = FOOD_RESPAWN_TICKS / (double) TICK_HZ, mudSpeed = MUD_SPEED; public boolean foodEnabled = true; public Map<String, Double> biomeFoodMul = new HashMap<>();
        public Environment copy() { Environment e = new Environment(); e.foodRespawnSeconds = foodRespawnSeconds; e.mudSpeed = mudSpeed; e.foodEnabled = foodEnabled; e.biomeFoodMul = new HashMap<>(biomeFoodMul); return e; }
    }
    public static final class RuleSwitches { public boolean paused, peaceful, invulnerable; public double xpMultiplier = 1; }
    public static final class AnimalMods { public double speedMul = 1, radiusMul = 1; }
    public static final class Gameplay {
        public double spawnInvulnSeconds = 3, predationRange = 1, bodyOverlap = BODY_OVERLAP, viewRadius = 1800, foodXpMultiplier = 1; public Map<String, Double> foodXp = new HashMap<>();
    }
    public static final class AbilityCfg { public boolean enabled = true; public double cooldownMul = 1, durationMul = 1; }

    public sealed interface GameEvent permits Ate, Killed, LevelUp {}
    public record Ate(int id, String food, double xp) implements GameEvent {}
    public record Killed(int killer, int victim) implements GameEvent {}
    public record LevelUp(int id, List<String> choices) implements GameEvent {}
    public record AbilityEvent(int id, int slot, double ms) {}
    public static final class StaticObj { public final int id, otype; public final double x, y, rad; public final Wire.Rect rect; public final int riverSpec;
        StaticObj(int id, int otype, double x, double y, double rad, Wire.Rect rect, int riverSpec) { this.id = id; this.otype = otype; this.x = x; this.y = y; this.rad = rad; this.rect = rect; this.riverSpec = riverSpec; } }

    /** 2018 client roster ids. Desert animals have provisional ids >= 1000 and cannot be shown by the 2018 client. */
    public static Integer clientAnimalId(String name) { RosterAnimal a = GameData.BY_NAME.get(GameData.canon(name)); return a != null && (a.id() < 100 || GameData.canon(name).equals("king dragon")) ? a.id() : null; }
    public static final int KING_DRAGON_ID = 100;
    /** Animals the 2018 client can show (its roster ends at id 61); the 2020 client also knows 68-100. King Dragon is earned, never offered. */
    public static boolean clientCompatible(String name) { Integer id = clientAnimalId(name); return id != null && id <= 61 && !GameData.canon(name).equals("king dragon"); }
    public static boolean clientCompatible2020(String name) { return clientAnimalId(name) != null && !GameData.canon(name).equals("king dragon"); }
    /** which animals this front end can show (the 2020 server sets clientCompatible2020) */
    public java.util.function.Predicate<String> compat = Game::clientCompatible;
    /** Two Black Dragons are the same tier but the APEX wheel needs a Black Dragon kill: more XP (ties: lower id) eats the other. Invented rule. */
    static boolean dragonDuel(Entity a, Entity b) { return GameData.canon(a.prog.name).equals("black dragon") && GameData.canon(b.prog.name).equals("black dragon") && (a.prog.xp > b.prog.xp || (a.prog.xp == b.prog.xp && a.id < b.id)); }
    /** The APEX KILLS wheel's 13 slots in the order the client reads them (s2c 59 type 1). */
    public static final int[] APEX_WHEEL = {46, 71, 73, 70, 72, 95, 68, 14, 53, 24, 61, 32, 96};
    public static int[] apexCounts(Entity e) { int[] r = new int[APEX_WHEEL.length]; for (int i = 0; i < r.length; i++) r[i] = e.apex == null ? 0 : Math.min(255, e.apex.getOrDefault(APEX_WHEEL[i], 0)); return r; }
    private void apexKill(Entity hunter, Entity victim) { Integer id = clientAnimalId(victim.prog.name); if (id != null) apexRecord(hunter, id); }
    /** Count one kill of wheel animal id for a Black Dragon; a full wheel turns it into a King Dragon. */
    public void apexRecord(Entity hunter, int id) {
        if (!GameData.canon(hunter.prog.name).equals("black dragon") || java.util.Arrays.stream(APEX_WHEEL).noneMatch(x -> x == id)) return;
        if (hunter.apex == null) hunter.apex = new java.util.HashMap<>(); hunter.apex.merge(id, 1, Integer::sum);
        if (java.util.Arrays.stream(apexCounts(hunter)).allMatch(n -> n > 0)) { hunter.prog.name = GameData.BY_NAME.get("king dragon").name(); hunter.apex = null; hunter.invulnUntilTick = tick + TICK_HZ * 2; }
    }
    public static final Map<String, Integer> AI_CLIENT_ID = Map.of("snail", 45, "lemming", 60, "chipmunk_ai", 33, "duck", 58, "duckling", 59);
    /** the 2020 client's own animal id for every AI creature (food/ai-creatures-2020.json, written by tools/add_ai_animals.rb) */
    public static final Map<String, Integer> AI_CLIENT_ID_2020 = io.mope2020.food.FoodData.AI_TYPES.stream().collect(java.util.stream.Collectors.toUnmodifiableMap(t -> t.key(), t -> t.client2020AnimalId() != null ? t.client2020AnimalId() : AI_CLIENT_ID.getOrDefault(t.key(), 45)));

    public final World world; public final GameMode mode;
    public RuleSwitches rules = new RuleSwitches(); public Environment env = new Environment(); public Gameplay gameplay = new Gameplay();
    public Map<Integer, AbilityCfg> abilityCfg = new HashMap<>(); public final Abilities abilities = new Abilities(); public final List<AbilityEvent> abilityEvents = new ArrayList<>();
    public long tick = 0; public List<GameEvent> events = new ArrayList<>();
    public final Map<Integer, Entity> players = new LinkedHashMap<>(); public final Map<Integer, FoodItem> food = new LinkedHashMap<>(); public List<Ai.Creature> ai;
    public final List<StaticObj> statics = new ArrayList<>();
    public Map<String, AnimalMods> animalMods = new HashMap<>();
    private int nextId = 1; private final Rng rng; private final Rng formRng = new Rng(0x2020d3c);
    private record Respawn(long atTick, String type, String biome) {}
    private List<Respawn> foodRespawn = new ArrayList<>(); private final Map<Integer, List<Integer>> grid = new HashMap<>();
    private List<GameEvent> pendingEvents = new ArrayList<>();
    public final DragonFire fire = new DragonFire(this);
    void pushEvent(GameEvent ev) { pendingEvents.add(ev); }
    void apexKillPublic(Entity hunter, Entity victim) { apexKill(hunter, victim); }

    public Game(WorldConfig cfg) { this(cfg, GameMode.NORMAL); }
    public Game(WorldConfig cfg, GameMode mode) {
        this.mode = mode; this.world = WorldGenerator.generate(cfg); this.rng = new Rng(cfg.seed() ^ 0xabcdef);
        for (FoodItem f : Foods.spawn(world)) food.put(f.id(), f);
        nextId = food.size() + 1; ai = Ai.spawn(world); rebuildGrid(); buildStatics();
    }
    private static int gridKey(int i, int j) { return (i + 1024) * 4096 + (j + 1024); }
    private static int cell(double v) { return (int) (v / 200); }   // JS `x / 200 | 0` truncates toward zero

    public double speedFor(Entity e) { AnimalMods m = animalMods.get(modKey(e.prog.name)); return speedOf(e.prog.tier) * (m == null ? 1 : m.speedMul); }
    public double radiusFor(Entity e) { AnimalMods m = animalMods.get(modKey(e.prog.name)); return radiusOf(e.prog.tier) * (m == null ? 1 : m.radiusMul); }

    /** A server-controlled animal (sandbox): same Entity as a player, no connection. Auto-evolves, is removed when killed. */
    public Entity spawnBot(String animal, double x, double y, BotBehavior behavior) {
        Entity e = join(animal, false); RosterAnimal a = GameData.BY_NAME.get(GameData.canon(animal)); var p = GameData.PROG_OF.get(GameData.canon(animal));
        e.prog = new Rules.Player(a.name(), a.tier(), p != null && p.xpToEnter() != null ? p.xpToEnter() : 0, null);
        e.x = e.tx = x; e.y = e.ty = y; e.bot = behavior; e.name = a.name(); return e;
    }
    /** Kill an entity out of band (admin); the death packet goes out with the next tick. */
    public boolean killEntity(int id, int killer) {
        Entity e = players.get(id); if (e == null || !e.alive) return false;
        e.alive = false; e.deathReason = 1; e.keptXp = Rules.respawn(e.prog).xp; pendingEvents.add(new Killed(killer, id)); return true;
    }
    // ---- world administration primitives (used by the sandbox, harmless otherwise) ----
    public FoodItem addFood(String type, double x, double y) {
        if (!Foods.spawnable(type)) throw new IllegalArgumentException("unknown_food");
        FoodItem f = new FoodItem(nextId++, type, x, y); food.put(f.id(), f); rebuildGrid(); return f;
    }
    public int removeFoodWhere(Predicate<FoodItem> pred) { int n = 0; for (FoodItem f : new ArrayList<>(food.values())) if (pred.test(f)) { food.remove(f.id()); n++; } if (n > 0) rebuildGrid(); return n; }
    /** Throw away all food and scatter a fresh set using the biome multipliers; all food gets new ids. */
    public int rescatterFood() {
        food.clear(); foodRespawn = new ArrayList<>();
        for (FoodItem f : Foods.spawn(world, world.config().seed() ^ tick, (b, t) -> env.biomeFoodMul.getOrDefault(b, 1.0))) { FoodItem g = new FoodItem(nextId++, f.type(), f.x(), f.y()); food.put(g.id(), g); }
        rebuildGrid(); return food.size();
    }
    public void setAi(Map<String, Integer> perBiome) { ai = Ai.spawn(world, perBiome, world.config().seed() ^ tick); }
    public int playerCount() { int n = 0; for (Entity p : players.values()) if (p.alive) n++; return n; }

    private static String cleanName(String name) { String s = name.replaceAll("[<>]", ""); return s.length() > 20 ? s.substring(0, 20) : s; }
    public Entity join(String name, boolean spectating) {
        Rect sp = world.spawn().get(Biome.LAND); int id = nextId++;
        Entity e = new Entity(); e.id = id; String n = cleanName(name); e.name = n.isEmpty() ? "Mope" : n; e.prog = Rules.spawnAnimal("Mouse");
        e.x = rng.range(sp.x() - sp.w() / 2, sp.x() + sp.w() / 2); e.y = rng.range(sp.y() - sp.h() / 2, sp.y() + sp.h() / 2);
        e.alive = !spectating; e.spectating = spectating; e.invulnUntilTick = tick + Math.round(gameplay.spawnInvulnSeconds * TICK_HZ);
        e.tx = e.x; e.ty = e.y; players.put(id, e); return e;
    }
    /** (Re)roll the rare form whenever the animal changes. Own rng stream so worlds stay seed-deterministic. */
    private void syncForm(Entity p) { if (!p.prog.name.equals(p.formAnimal)) { p.formAnimal = p.prog.name; p.form = Seasonal.rollForm(p.prog.name, formRng::next); } }
    /** A spectator who presses Play becomes a live Mouse. */
    public void play(int id, String name) {
        Entity e = players.get(id); if (e == null) return;
        if (e.spectating || !e.alive) {
            e.spectating = false; e.alive = true; e.apex = null; e.hp = 100; e.kills = 0; e.bonusCoins = 0; String n = cleanName(name); if (!n.isEmpty()) e.name = n;
            e.prog = e.keptXp > 0 ? Rules.respawnWithXp(e.keptXp, "Mouse", compat) : Rules.spawnAnimal("Mouse"); e.keptXp = 0;
            Rect sp = world.spawn().get(Biome.LAND); e.x = e.tx = rng.range(sp.x() - sp.w() / 2, sp.x() + sp.w() / 2); e.y = e.ty = rng.range(sp.y() - sp.h() / 2, sp.y() + sp.h() / 2);
            e.invulnUntilTick = tick + TICK_HZ * 3;
        }
    }
    public void leave(int id) { players.remove(id); }
    public void setTarget(int id, double x, double y) { Entity e = players.get(id); if (e != null && e.alive) { e.tx = x; e.ty = y; } }
    public byte[] mapBlock() { return MapInfo.encode(world); }
    public void reindex() { rebuildGrid(); }

    private void rebuildGrid() { grid.clear(); for (FoodItem f : food.values()) grid.computeIfAbsent(gridKey(cell(f.x()), cell(f.y())), k -> new ArrayList<>()).add(f.id()); }
    public List<FoodItem> foodNear(double x, double y, double r) { return nearbyFood(x, y, r); }
    private List<FoodItem> nearbyFood(double x, double y, double r) {
        List<FoodItem> out = new ArrayList<>(); int cx = cell(x), cy = cell(y), n = (int) Math.ceil(r / 200);
        for (int i = cx - n; i <= cx + n; i++) for (int j = cy - n; j <= cy + n; j++) { List<Integer> ids = grid.get(gridKey(i, j)); if (ids == null) continue;
            for (int id : ids) { FoodItem f = food.get(id); if (f != null && Math.pow(f.x() - x, 2) + Math.pow(f.y() - y, 2) <= r * r) out.add(f); } }
        return out;
    }
    public boolean inWater(double x, double y) {
        for (River r : world.rivers()) if (Math.abs(x - r.x()) <= r.w() / 2 && Math.abs(y - r.y()) <= r.h() / 2) return true;
        for (Circle l : world.lakes()) if (Math.pow(l.x() - x, 2) + Math.pow(l.y() - y, 2) <= l.r() * l.r()) return true;
        return false;
    }
    private double nowMs() { return tick * 1000.0 / TICK_HZ; }
    /** ability timing for living animals; (re)initialised when the animal changes */
    private void stepAbilities(List<Entity> live) {
        double now = nowMs();
        for (Entity p : live) {
            syncForm(p); if (!p.prog.name.equals(p.abAnimal)) { p.abAnimal = p.prog.name; p.ab = abilities.fresh(); }
            Abilities.Def[] defs = abilities.defs(p.prog.name);
            for (int i = 0; i < 2; i++) { Abilities.Def d = defs[i]; if (d == null) continue; Double ms = abilities.tick(d, p.ab[i], now); if (ms != null) abilityEvents.add(new AbilityEvent(p.id, i, ms)); }
        }
    }
    /** c2s 21 (slot 0) / 20 (slot 1) */
    public void abilityInput(int id, int slot, boolean pressed) {
        Entity e = players.get(id); if (e == null || !e.alive || rules.paused) return;
        if (!e.prog.name.equals(e.abAnimal)) { e.abAnimal = e.prog.name; e.ab = abilities.fresh(); }
        fire.input(e, slot, pressed); Abilities.Def d = abilities.defs(e.prog.name)[slot]; if (d == null) return;
        Double ms = abilities.input(d, e.ab[slot], pressed, nowMs()); if (ms != null) abilityEvents.add(new AbilityEvent(id, slot, ms));
    }
    /** HUD view for the owner: `possible` per slot + usable/recharging/active */
    public List<Wire.AbilityHud> abilityHud(Entity e) {
        Abilities.Def[] defs = abilities.defs(e.prog.name); double now = nowMs(); Abilities.State[] st = e.prog.name.equals(e.abAnimal) ? e.ab : abilities.fresh();
        List<Wire.AbilityHud> out = new ArrayList<>();
        for (int i = 0; i < defs.length; i++) out.add(defs[i] == null ? new Wire.AbilityHud(false, false, false, false) : new Wire.AbilityHud(true, abilities.ready(st[i], now), !st[i].active && now < st[i].cdEnd, st[i].active));
        return out;
    }

    public void step() {
        tick++; events = pendingEvents; pendingEvents = new ArrayList<>(); if (rules.paused) return;
        final double W = world.config().width(), H = world.config().height();
        List<Entity> live = new ArrayList<>(); for (Entity p : players.values()) if (p.alive) live.add(p);
        for (Entity p : live) if (p.bot == BotBehavior.WANDER && (tick + p.id) % 75 == 0) {
            double a = rng.range(0, Math.PI * 2), d = rng.range(200, 900);
            p.tx = Math.min(W, Math.max(0, p.x + Math.cos(a) * d)); p.ty = Math.min(H, Math.max(0, p.y + Math.sin(a) * d));
        }
        for (Entity p : live) if (!p.frozen) {                // movement toward the mouse target, clamped to the map
            boolean inMud = false; for (Circle m : world.mud()) if (Math.pow(m.x() - p.x, 2) + Math.pow(m.y() - p.y, 2) <= m.r() * m.r()) { inMud = true; break; }
            String terr = inMud ? "mud" : inWater(p.x, p.y) ? "water" : "land"; Double cm = abilities.terrainMul(p.prog.name, terr);
            double dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), s = Math.min(d, speedFor(p) * (cm != null ? cm : (inMud ? env.mudSpeed : 1)));
            if (d > 1) { p.angle = Math.atan2(dy, dx) * 180 / Math.PI; p.x = Math.min(W, Math.max(0, p.x + (dx / d) * s)); p.y = Math.min(H, Math.max(0, p.y + (dy / d) * s)); }
        }
        stepAbilities(live); fire.step(live); collide(live, W, H);
        for (Entity p : live) {                                // eat food
            double R = radiusFor(p) + FOOD_RADIUS;
            for (FoodItem f : nearbyFood(p.x, p.y, R)) {
                FoodType t = FoodData.food(f.type()); if (!Foods.canEat(t.eaterTiers(), p.prog.tier)) continue;
                double xp = Foods.xpFor(t, p.prog.tier) * gameplay.foodXpMultiplier * gameplay.foodXp.getOrDefault(f.type(), 1.0);
                eatFood(f); award(p, xp, false); events.add(new Ate(p.id, f.type(), xp));
            }
        }
        List<Ai.Threat> threats = new ArrayList<>(); for (Entity p : live) threats.add(new Ai.Threat(p.x, p.y, p.prog.tier));
        for (Ai.Creature c : ai) {                             // AI creatures wander/flee, can be eaten
            Ai.step(c, world, threats, rng, 1);
            AiType t = FoodData.ai(c.type);
            for (Entity p : live) if (Foods.canEat(t.eaterTiers(), p.prog.tier) && Math.pow(p.x - c.x, 2) + Math.pow(p.y - c.y, 2) <= Math.pow(radiusFor(p) + AI_RADIUS, 2)) {
                double xpv = Foods.xpFor(new FoodType(t.key(), t.name(), t.xp(), t.eaterTiers(), t.biomes()), p.prog.tier);
                award(p, xpv, false); events.add(new Ate(p.id, c.type, xpv));
                BiomeRect sp = null; for (BiomeRect b : world.biomes()) if (b.biome() == t.biomes().get(0)) { sp = b; break; }
                c.x = rng.range(sp.x() - sp.w() / 2, sp.x() + sp.w() / 2); c.y = rng.range(sp.y() - sp.h() / 2, sp.y() + sp.h() / 2); break;
            }
        }
        for (Entity a : live) for (Entity b : live) {          // predator eats prey on contact
            if (rules.peaceful || a == b || !a.alive || !b.alive || rules.invulnerable || b.god || b.invulnUntilTick > tick || a.invulnUntilTick > tick) continue;
            if ((Rules.relation(a.prog.tier, b.prog.tier) == Rules.Relation.PREY || dragonDuel(a, b)) && Math.hypot(a.x - b.x, a.y - b.y) < (radiusFor(a) * 0.8 + radiusFor(b) * 0.2) * gameplay.predationRange) {
                award(a, Rules.killReward(b.prog), false); a.kills++; apexKill(a, b); a.bonusCoins += Seasonal.formCoins(b.form);
                b.alive = false; b.deathReason = 1; b.keptXp = Rules.respawn(b.prog).xp; events.add(new Killed(a.id, b.id));
            }
        }
        for (Entity p : new ArrayList<>(players.values())) if (p.bot != null && !p.alive) players.remove(p.id);   // dead bots vanish
        List<Respawn> keep = new ArrayList<>();
        for (Respawn r : foodRespawn) { if (r.atTick() > tick) keep.add(r); else spawnOne(r.type(), r.biome()); }
        foodRespawn = keep;
    }
    /** Server-authoritative collisions; clients only ever see the resulting positions. */
    private void collide(List<Entity> live, double W, double H) {
        for (Entity p : live) for (Circle h : world.hills()) {   // hills: push out to the rim
            double dx = p.x - h.x(), dy = p.y - h.y(), d = Math.hypot(dx, dy), min = h.r() + radiusFor(p) * 0.5;
            if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
            if (d < min) { p.x = h.x() + (dx / d) * min; p.y = h.y() + (dy / d) * min; }
        }
        for (int i = 0; i < live.size(); i++) for (int j = i + 1; j < live.size(); j++) {
            Entity a = live.get(i), b = live.get(j); if (Rules.relation(a.prog.tier, b.prog.tier) != Rules.Relation.NEUTRAL) continue;
            double dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d < 1e-6) { dx = 1; dy = 0; d = 1e-6; }
            double min = (radiusFor(a) + radiusFor(b)) * gameplay.bodyOverlap;
            if (d < min) { double k = (min - d) / 2 / d; a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k; }
        }
        for (Entity p : live) { p.x = Math.min(W, Math.max(0, p.x)); p.y = Math.min(H, Math.max(0, p.y)); }
    }
    private void buildStatics() {
        for (BiomeRect b : world.biomes()) { int k = switch (b.biome()) { case LAND -> Wire.OT_LAND; case OCEAN -> Wire.OT_OCEAN; case ARCTIC -> Wire.OT_ARCTIC; case DESERT -> Wire.OT_DESERT; };
            statics.add(new StaticObj(nextId++, k, b.x(), b.y(), 1, new Wire.Rect(b.w(), b.h()), 0)); }
        for (Rect b : world.beaches()) statics.add(new StaticObj(nextId++, Wire.OT_BEACH, b.x(), b.y(), 1, new Wire.Rect(b.w(), b.h()), 0));
        for (River r : world.rivers()) statics.add(new StaticObj(nextId++, Wire.OT_RIVER, r.x(), r.y(), 1, new Wire.Rect(r.w(), r.h()), r.spec()));
        for (Circle c : world.hills()) statics.add(new StaticObj(nextId++, Wire.OT_HILL, c.x(), c.y(), c.r(), null, 0));
        for (Circle c : world.mud()) statics.add(new StaticObj(nextId++, Wire.OT_MUD, c.x(), c.y(), c.r(), null, 0));
        for (Circle c : world.lakes()) statics.add(new StaticObj(nextId++, Wire.OT_LAKE, c.x(), c.y(), c.r(), null, 0));
    }
    /** Pick upgrade choice `index` from the pending menu (client c2s 24). Returns the new animal name or null. */
    public String pickUpgrade(int id, int index) {
        Entity e = players.get(id); if (e == null || !e.alive || e.prog.pendingChoices == null) return null;
        List<String> c = e.prog.pendingChoices.stream().filter(compat).toList(); if (index < 0 || index >= c.size()) return null;
        Rules.chooseUpgrade(e.prog, c.get(index)); e.invulnUntilTick = tick + TICK_HZ * 2; return e.prog.name;
    }
    public Rules.Player respawnPreview(int id) { Entity e = players.get(id); return e == null ? null : Rules.respawn(e.prog); }

    public void award(Entity p, double xp, boolean raw) {
        if (!raw) xp *= rules.xpMultiplier; List<String> before = p.prog.pendingChoices; Rules.gainXp(p.prog, xp);
        if (p.bot != null && p.prog.pendingChoices != null) {
            String c = p.prog.pendingChoices.stream().filter(compat).findFirst().orElse(p.prog.pendingChoices.get(0));
            Rules.chooseUpgrade(p.prog, c); p.name = p.prog.name; return;
        }
        if (before == null && p.prog.pendingChoices != null) events.add(new LevelUp(p.id, p.prog.pendingChoices));
    }
    private void eatFood(FoodItem f) {
        food.remove(f.id()); Biome b = world.biomeAt(f.x(), f.y()); String biome = b == null ? "land" : b.key;
        if (env.foodEnabled && env.biomeFoodMul.getOrDefault(biome, 1.0) > 0) foodRespawn.add(new Respawn(tick + Math.round(env.foodRespawnSeconds * TICK_HZ), f.type(), biome));
        List<Integer> l = grid.get(gridKey(cell(f.x()), cell(f.y()))); if (l != null) l.removeIf(i -> i == f.id());
    }
    private void spawnOne(String type, String biome) {
        BiomeRect b = null; for (BiomeRect x : world.biomes()) if (x.biome().key.equals(biome)) { b = x; break; } if (b == null) return;
        double x = rng.range(b.x() - b.w() / 2, b.x() + b.w() / 2), y = rng.range(b.y() - b.h() / 2, b.y() + b.h() / 2);
        FoodItem f = new FoodItem(nextId++, type, x, y); food.put(f.id(), f); grid.computeIfAbsent(gridKey(cell(f.x()), cell(f.y())), k -> new ArrayList<>()).add(f.id());
    }
}
