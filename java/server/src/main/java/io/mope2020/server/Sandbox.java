package io.mope2020.server;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.mope2020.food.Ai;
import io.mope2020.food.FoodData;
import io.mope2020.food.Foods;
import io.mope2020.food.Foods.FoodItem;
import io.mope2020.gameplay.GameData;
import io.mope2020.gameplay.GameData.RosterAnimal;
import io.mope2020.gameplay.Rules;
import io.mope2020.world.*;
import java.util.*;
import java.util.function.Supplier;

/**
 * Sandbox command layer (port of server/src/sandbox.ts). It does NOT contain a second game: every command mutates the same Game engine
 * that normal servers run. Inputs are Jackson nodes (validated exactly like the HTTP JSON); results are plain maps.
 */
public final class Sandbox {
    public record AuditEntry(long at, String action, Object args, boolean ok, Object result, String error) {}
    public final List<AuditEntry> audit = new ArrayList<>();
    private final GameServer srv; public final Settings.Store store;

    public Sandbox(GameServer srv, String dataDir) {
        this.srv = srv; this.store = dataDir != null ? new Settings.Store(dataDir) : null;
        if (srv.game.mode != Game.GameMode.SANDBOX) throw new SandboxError(403, "not_a_sandbox_server");
    }
    public Sandbox(GameServer srv) { this(srv, null); }
    private Game game() { return srv.game; }
    private static SandboxError err(int s, String m) { return new SandboxError(s, m); }
    private static Map<String, Object> map(Object... kv) { Map<String, Object> m = new LinkedHashMap<>(); for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]); return m; }
    private static JsonNode get(JsonNode o, String k) { return o == null || o.isNull() ? null : o.get(k); }
    private static boolean has(JsonNode o, String k) { return o != null && o.has(k); }

    /** Run an admin action and record it (last 200 kept). */
    private <T> T run(String action, Object args, Supplier<T> f) {
        long at = System.currentTimeMillis(); try { T r = f.get(); push(new AuditEntry(at, action, args, true, r, null)); return r; } catch (RuntimeException e) { push(new AuditEntry(at, action, args, false, null, e.getMessage())); throw e; }
    }
    private void push(AuditEntry e) { synchronized (audit) { audit.add(e); if (audit.size() > 200) audit.remove(0); } }

    private static double num(JsonNode v, double lo, double hi, String field, Double dflt) {
        if (v == null && dflt != null) return dflt;
        if (v == null || !v.isNumber() || !Double.isFinite(v.asDouble()) || v.asDouble() < lo || v.asDouble() > hi) throw err(400, "bad_value:" + field);
        return v.asDouble();
    }
    private static double num(JsonNode v, double lo, double hi, String field) { return num(v, lo, hi, field, null); }
    private RosterAnimal animal(JsonNode name) {
        RosterAnimal a = name != null && name.isTextual() ? GameData.BY_NAME.get(GameData.canon(name.asText())) : null;
        if (a == null || a.tier() == null || a.aiCreature()) throw err(400, "unknown_animal"); return a;
    }
    private Entity entity(JsonNode id) {
        Entity e = null; if (id != null && !id.isNull()) { double d = id.isNumber() ? id.asDouble() : id.isTextual() ? parse(id.asText()) : Double.NaN; if (d == Math.floor(d)) e = game().players.get((int) d); }
        if (e == null) throw err(404, "unknown_player"); return e;
    }
    private static double parse(String s) { try { return Double.parseDouble(s.trim()); } catch (Exception e) { return Double.NaN; } }
    private Entity entity(long id) { Entity e = game().players.get((int) id); if (e == null) throw err(404, "unknown_player"); return e; }
    /** WorldConfig as the TypeScript API shapes it (lowercase layout). */
    public static Map<String, Object> configMap(WorldConfig c) {
        return map("seed", c.seed(), "width", c.width(), "height", c.height(), "desert", c.desert(), "layout", c.layout().name().toLowerCase(),
            "counts", map("hills", c.counts().hills(), "mud", c.counts().mud(), "lakes", c.counts().lakes(), "arcticLakes", c.counts().arcticLakes(), "berrySpots", c.counts().berrySpots()));
    }
    private static JsonNode n(double v) { return Settings.JSON.getNodeFactory().numberNode(v); }

    public Map<String, Object> status() {
        Game g = game(); List<Object> ps = new ArrayList<>();
        for (Entity p : g.players.values()) ps.add(map("id", p.id, "bot", p.bot != null, "name", p.name, "alive", p.alive, "animal", p.prog.name, "tier", p.prog.tier, "xp", (long) Math.floor(p.prog.xp), "x", Math.round(p.x), "y", Math.round(p.y)));
        return map("mode", g.mode.name().toLowerCase(), "tick", g.tick, "seed", g.world.config().seed(), "world", map("width", g.world.config().width(), "height", g.world.config().height()), "rules", Settings.rules(g.rules),
            "players", ps, "food", g.food.size(), "ai", g.ai.size(), "connections", srv.connectionCount());
    }
    public Object setRules(JsonNode patch) {
        Game.RuleSwitches next = new Game.RuleSwitches(), cur = game().rules; next.paused = cur.paused; next.peaceful = cur.peaceful; next.invulnerable = cur.invulnerable; next.xpMultiplier = cur.xpMultiplier;
        for (Iterator<Map.Entry<String, JsonNode>> it = patch.fields(); it.hasNext(); ) { var e = it.next(); String k = e.getKey(); JsonNode v = e.getValue();
            switch (k) {
                case "paused", "peaceful", "invulnerable" -> { if (!v.isBoolean()) throw err(400, "bad_value:" + k); boolean b = v.asBoolean(); if (k.equals("paused")) next.paused = b; else if (k.equals("peaceful")) next.peaceful = b; else next.invulnerable = b; }
                case "xpMultiplier" -> { if (!v.isNumber() || !Double.isFinite(v.asDouble()) || v.asDouble() < 0 || v.asDouble() > 1000) throw err(400, "bad_value:xpMultiplier"); next.xpMultiplier = v.asDouble(); }
                default -> throw err(400, "unknown_rule:" + k);
            } }
        game().rules = next; return Settings.rules(next);
    }
    public Object resetRules() { game().rules = new Game.RuleSwitches(); return Settings.rules(game().rules); }
    /** New world (optionally new seed), same generation config. Connected clients are disconnected and reconnect into the fresh world. */
    public Map<String, Object> resetWorld(JsonNode seed) {
        if (seed != null && !seed.isNull() && !(seed.isNumber() && seed.asDouble() == Math.floor(seed.asDouble()))) throw err(400, "bad_seed");
        ObjectNode p = Settings.JSON.createObjectNode(); if (seed != null && !seed.isNull()) p.set("seed", seed);
        Map<String, Object> r = generate(p); Map<String, Object> out = new LinkedHashMap<>(); out.put("seed", ((Map<?, ?>) r.get("config")).get("seed")); out.putAll(r); return out;
    }
    /** Rebuild the world from a (partial) generation config; rules, per-animal config and environment settings carry over. */
    public Map<String, Object> generate(JsonNode patch) {
        WorldConfig cur = game().world.config(); long seed = cur.seed(); int w = cur.width(), h = cur.height(); boolean desert = cur.desert(); var c = cur.counts();
        int hills = c.hills(), mud = c.mud(), lakes = c.lakes(), arctic = c.arcticLakes(), berry = c.berrySpots();
        for (Iterator<Map.Entry<String, JsonNode>> it = patch.fields(); it.hasNext(); ) { var e = it.next(); String k = e.getKey(); JsonNode v = e.getValue();
            switch (k) {
                case "seed" -> { if (!isInt(v)) throw err(400, "bad_seed"); seed = v.asLong(); }
                case "width", "height" -> { if (!isInt(v) || v.asDouble() < 3000 || v.asDouble() > 20000) throw err(400, "bad_value:" + k); if (k.equals("width")) w = v.asInt(); else h = v.asInt(); }
                case "desert" -> { if (!v.isBoolean()) throw err(400, "bad_value:desert"); desert = v.asBoolean(); }
                case "counts" -> {
                    if (!v.isObject()) throw err(400, "bad_value:counts");
                    for (Iterator<Map.Entry<String, JsonNode>> ci = v.fields(); ci.hasNext(); ) { var ce = ci.next(); String cn = ce.getKey();
                        if (!List.of("hills", "mud", "lakes", "arcticLakes", "berrySpots").contains(cn)) throw err(400, "unknown_count:" + cn);
                        if (!isInt(ce.getValue()) || ce.getValue().asDouble() < 0 || ce.getValue().asDouble() > 2000) throw err(400, "bad_value:counts." + cn);
                        int x = ce.getValue().asInt(); switch (cn) { case "hills" -> hills = x; case "mud" -> mud = x; case "lakes" -> lakes = x; case "arcticLakes" -> arctic = x; default -> berry = x; } }
                }
                default -> throw err(400, "unknown_setting:" + k);
            } }
        WorldConfig next = new WorldConfig(seed, w, h, desert, cur.layout(), new WorldConfig.Counts(hills, mud, lakes, arctic, berry));
        Game old = game(), g = new Game(next, Game.GameMode.SANDBOX); g.rules = old.rules; g.animalMods = old.animalMods; g.env = old.env; g.gameplay = old.gameplay; g.abilityCfg = old.abilityCfg;
        if (!g.env.biomeFoodMul.isEmpty()) g.rescatterFood();
        srv.replaceGame(g); return map("config", configMap(next));
    }
    private static boolean isInt(JsonNode v) { return v != null && v.isNumber() && v.asDouble() == Math.floor(v.asDouble()); }

    // ---- world administration ----
    public Map<String, Object> worldInfo() {
        Game g = game(); World w = g.world; Map<String, Map<String, Integer>> foodBy = new LinkedHashMap<>(); Map<String, Integer> aiBy = new LinkedHashMap<>();
        for (FoodItem f : g.food.values()) { Biome b = w.biomeAt(f.x(), f.y()); foodBy.computeIfAbsent(b == null ? "none" : b.key, k -> new LinkedHashMap<>()).merge(f.type(), 1, Integer::sum); }
        for (Ai.Creature c : g.ai) aiBy.merge(c.type, 1, Integer::sum);
        List<Object> ft = new ArrayList<>(); for (var f : FoodData.FOOD) if (Foods.spawnable(f.key())) ft.add(map("key", f.key(), "biomes", f.biomes().stream().map(b -> b.key).toList()));
        List<Object> at = new ArrayList<>(); for (var a : FoodData.AI_TYPES) at.add(map("key", a.key(), "biomes", a.biomes().stream().map(b -> b.key).toList()));
        List<Object> biomes = new ArrayList<>(); for (var b : w.biomes()) biomes.add(map("biome", b.biome().key, "x", b.x(), "y", b.y(), "w", b.w(), "h", b.h()));
        return map("config", configMap(w.config()), "forestCorner", WorldGenerator.FOREST_CORNERS[WorldGenerator.forestCornerIndex(w.config().seed())], "biomes", biomes, "counts", map("hills", w.hills().size(), "mud", w.mud().size(), "lakes", w.lakes().size(), "rivers", w.rivers().size(), "beaches", w.beaches().size(), "berrySpots", w.berrySpots().size()),
            "environment", Settings.env(g.env), "food", map("total", g.food.size(), "byBiome", foodBy, "types", ft), "ai", map("total", g.ai.size(), "byType", aiBy, "types", at));
    }
    public Object setEnvironment(JsonNode patch) {
        Game.Environment e = game().env.copy();
        for (Iterator<Map.Entry<String, JsonNode>> it = patch.fields(); it.hasNext(); ) { var x = it.next(); String k = x.getKey(); JsonNode v = x.getValue();
            switch (k) {
                case "foodRespawnSeconds" -> e.foodRespawnSeconds = num(v, 1, 3600, k);
                case "mudSpeed" -> e.mudSpeed = num(v, 0.05, 2, k);
                case "foodEnabled" -> { if (!v.isBoolean()) throw err(400, "bad_value:foodEnabled"); e.foodEnabled = v.asBoolean(); }
                default -> throw err(400, "unknown_setting:" + k);
            } }
        game().env = e; return Settings.env(e);
    }
    public Object resetEnvironment() { game().env = new Game.Environment(); return Settings.env(game().env); }
    private Biome biomeName(JsonNode b) { if (b == null || !b.isTextual() || game().world.biomes().stream().noneMatch(x -> x.biome().key.equals(b.asText()))) throw err(400, "unknown_biome"); return Biome.of(b.asText()); }
    /** Per-biome food density multiplier (0 = no food and no respawn there). Re-scatters ALL food, so manually placed food is lost. */
    public Map<String, Object> setBiomeFood(JsonNode biome, JsonNode multiplier) {
        Biome b = biomeName(biome); double m = num(multiplier, 0, 10, "multiplier"); Game.Environment e = game().env;
        e.biomeFoodMul = new HashMap<>(e.biomeFoodMul); e.biomeFoodMul.put(b.key, m); if (m == 1) e.biomeFoodMul.remove(b.key);
        return map("biome", b.key, "multiplier", m, "food", game().rescatterFood());
    }
    public Map<String, Object> rescatterFood() { return map("food", game().rescatterFood()); }
    /** Place food: `count` items of `type` at (x,y) +- radius, or uniformly over `biome`. */
    public Map<String, Object> spawnFood(JsonNode o) {
        JsonNode t = get(o, "type"); if (t == null || !t.isTextual() || !Foods.spawnable(t.asText())) throw err(400, "unknown_food");
        int n = (int) num(get(o, "count"), 1, 500, "count", 1.0); var cfg = game().world.config(); double W = cfg.width(), H = cfg.height(); List<Integer> ids = new ArrayList<>(); Random r = new Random();
        if (has(o, "biome")) { List<Shapes.BiomeRect> bs = game().world.biomes().stream().filter(x -> x.biome() == biomeName(o.get("biome"))).toList();
            for (int i = 0; i < n; i++) { var b = bs.get(i % bs.size()); ids.add(game().addFood(t.asText(), b.x() - b.w() / 2 + r.nextDouble() * b.w(), b.y() - b.h() / 2 + r.nextDouble() * b.h()).id()); } }
        else { double x = num(get(o, "x"), 0, W, "x"), y = num(get(o, "y"), 0, H, "y"), rad = num(get(o, "radius"), 0, 3000, "radius", n > 1 ? 150.0 : 0.0);
            for (int i = 0; i < n; i++) { double a = r.nextDouble() * Math.PI * 2, d = Math.sqrt(r.nextDouble()) * rad; ids.add(game().addFood(t.asText(), Math.min(W, Math.max(0, x + Math.cos(a) * d)), Math.min(H, Math.max(0, y + Math.sin(a) * d))).id()); } }
        return map("spawned", ids.size(), "ids", ids.subList(0, Math.min(50, ids.size())));
    }
    public Map<String, Object> clearFood(JsonNode o) {
        World w = game().world; String t = has(o, "type") ? get(o, "type").asText() : null; Biome b = has(o, "biome") ? biomeName(get(o, "biome")) : null;
        if (t != null && !Foods.spawnable(t)) throw err(400, "unknown_food");
        return map("removed", game().removeFoodWhere(f -> (t == null || f.type().equals(t)) && (b == null || w.biomeAt(f.x(), f.y()) == b)));
    }
    /** Replace the AI creature population: creatures per biome (0-200 each). */
    public Map<String, Object> setAiPopulation(JsonNode perBiome) {
        if (perBiome == null || !perBiome.isObject()) throw err(400, "bad_value:perBiome");
        Map<String, Integer> out = new LinkedHashMap<>(); out.put("ocean", 0); out.put("arctic", 0); out.put("land", 0); out.put("desert", 0);
        for (Iterator<Map.Entry<String, JsonNode>> it = perBiome.fields(); it.hasNext(); ) { var e = it.next(); if (!out.containsKey(e.getKey())) throw err(400, "unknown_biome"); out.put(e.getKey(), (int) num(e.getValue(), 0, 200, "perBiome." + e.getKey())); }
        game().setAi(out); return map("ai", game().ai.size(), "perBiome", out);
    }

    // ---- animals ----
    private List<String> parents(String name) {
        String c = GameData.canon(name); List<String> out = new ArrayList<>();
        for (var p : GameData.PROG_OF.values()) if (p.evolvesInto() != null && p.evolvesInto().stream().anyMatch(n -> GameData.canon(n).equals(c))) out.add(p.animal()); return out;
    }
    private int enterXp(String name) {
        var p = GameData.PROG_OF.get(GameData.canon(name)); if (p != null && p.xpToEnter() != null) return p.xpToEnter();
        OptionalInt m = parents(name).stream().map(x -> GameData.PROG_OF.get(GameData.canon(x))).filter(x -> x != null && x.xpToEvolve() != null).mapToInt(x -> x.xpToEvolve()).min(); return m.isPresent() ? m.getAsInt() : 0;
    }
    public List<Object> animals() {
        List<RosterAnimal> l = new ArrayList<>(GameData.BY_NAME.values()); l.removeIf(a -> a.tier() == null || a.aiCreature());
        l.sort(Comparator.<RosterAnimal>comparingInt(RosterAnimal::tier).thenComparing(RosterAnimal::name, String.CASE_INSENSITIVE_ORDER.thenComparing(Comparator.naturalOrder())));
        List<Object> out = new ArrayList<>();
        for (RosterAnimal a : l) { var p = GameData.PROG_OF.get(GameData.canon(a.name())); var m = game().animalMods.get(Game.modKey(a.name()));
            out.add(map("name", a.name(), "tier", a.tier(), "biome", a.biome(), "xpToEnter", p != null ? enterXp(a.name()) : null, "xpToEvolve", p == null ? null : p.xpToEvolve(), "evolvesInto", p == null || p.evolvesInto() == null ? List.of() : p.evolvesInto(),
                "clientVisible", Game.clientCompatible(a.name()), "mods", m == null ? null : map("speedMul", m.speedMul, "radiusMul", m.radiusMul))); }
        return out;
    }
    /** Spawn server-controlled animals (bots). `near` = player id to place them around, else x/y, else random on land. */
    public Map<String, Object> spawn(JsonNode o) {
        RosterAnimal a = animal(get(o, "animal")); int count = (int) num(get(o, "count"), 1, 50, "count", 1.0);
        String bs = has(o, "behavior") ? get(o, "behavior").asText() : "wander"; if (!bs.equals("idle") && !bs.equals("wander")) throw err(400, "bad_value:behavior");
        Game.BotBehavior beh = bs.equals("idle") ? Game.BotBehavior.IDLE : Game.BotBehavior.WANDER;
        if (game().players.size() + count > 400) throw err(409, "too_many_entities");
        var cfg = game().world.config(); double W = cfg.width(), H = cfg.height(), cx, cy;
        if (has(o, "near")) { Entity e = entity(get(o, "near")); cx = e.x; cy = e.y; }
        else if (has(o, "x") || has(o, "y")) { cx = num(get(o, "x"), 0, W, "x"); cy = num(get(o, "y"), 0, H, "y"); }
        else { var l = game().world.spawn().get(Biome.LAND); cx = l.x(); cy = l.y(); }
        List<Integer> ids = new ArrayList<>();
        for (int i = 0; i < count; i++) { double ang = (double) i / count * Math.PI * 2, r = count > 1 ? 120 + 40 * Math.floor(i / 8.0) : 0;
            ids.add(game().spawnBot(a.name(), Math.min(W, Math.max(0, cx + Math.cos(ang) * r)), Math.min(H, Math.max(0, cy + Math.sin(ang) * r)), beh).id); }
        return map("spawned", ids);
    }
    public Map<String, Object> despawn(JsonNode o) {
        boolean all = has(o, "all") && get(o, "all").isBoolean() && get(o, "all").asBoolean(); int n = 0;
        for (Entity b : new ArrayList<>(game().players.values())) if (b.bot != null && (all || (has(o, "id") && get(o, "id").isNumber() && b.id == get(o, "id").asInt()))) { game().leave(b.id); n++; }
        if (n == 0 && !all) throw err(404, "unknown_bot"); return map("removed", n);
    }
    /** Make player `id` the chosen animal at the start of its tier (XP set to the threshold for entering it). */
    public Map<String, Object> select(JsonNode id, JsonNode animal) {
        Entity e = entity(id); RosterAnimal a = animal(animal); e.prog = new Rules.Player(a.name(), a.tier(), enterXp(a.name()), null);
        if (e.bot != null) e.name = a.name(); e.invulnUntilTick = game().tick + 50;
        return map("id", e.id, "animal", e.prog.name, "tier", e.prog.tier, "xp", e.prog.xp, "clientVisible", Game.clientCompatible(a.name()));
    }
    /** Evolve one step now (ignores the XP threshold). `animal` must be a legal evolution unless force. */
    public Map<String, Object> evolve(JsonNode id, JsonNode animal, boolean force) {
        Entity e = entity(id); List<RosterAnimal> opts = Rules.choicesFor(e.prog.name);
        if (animal == null || animal.isNull()) { if (opts.isEmpty()) throw err(409, "max_tier"); RosterAnimal pick = opts.stream().filter(x -> Game.clientCompatible(x.name())).findFirst().orElse(opts.get(0)); return select(id, Settings.JSON.getNodeFactory().textNode(pick.name())); }
        RosterAnimal a = animal(animal); if (!force && opts.stream().noneMatch(x -> GameData.canon(x.name()).equals(GameData.canon(a.name())))) throw err(409, "not_an_evolution");
        return select(id, Settings.JSON.getNodeFactory().textNode(a.name()));
    }
    public Map<String, Object> devolve(JsonNode id) { Entity e = entity(id); List<String> from = parents(e.prog.name); if (from.isEmpty()) throw err(409, "min_tier"); return select(id, Settings.JSON.getNodeFactory().textNode(from.get(0))); }
    /** Per-animal customisation read by the engine (speed / body size multipliers). */
    public Map<String, Object> setAnimalConfig(JsonNode animal, JsonNode cfg) {
        RosterAnimal a = animal(animal); var prev = game().animalMods.get(Game.modKey(a.name())); double ps = prev == null ? 1 : prev.speedMul, pr = prev == null ? 1 : prev.radiusMul;
        double sm = num(get(cfg, "speedMul"), 0.1, 10, "speedMul", ps), rm = num(get(cfg, "radiusMul"), 0.25, 8, "radiusMul", pr);
        if (sm == 1 && rm == 1) game().animalMods.remove(Game.modKey(a.name())); else { var m = new Game.AnimalMods(); m.speedMul = sm; m.radiusMul = rm; game().animalMods.put(Game.modKey(a.name()), m); }
        return map("animal", a.name(), "mods", map("speedMul", sm, "radiusMul", rm));
    }
    public Map<String, Object> resetAnimalConfig(JsonNode animal) { if (animal == null || animal.isNull()) game().animalMods.clear(); else game().animalMods.remove(Game.modKey(animal(animal).name())); return map("ok", true); }

    // ---- player administration ----
    public Map<String, Object> playerInfo(JsonNode id) {
        Entity e = entity(id); var p = GameData.PROG_OF.get(GameData.canon(e.prog.name));
        return map("id", e.id, "name", e.name, "bot", e.bot != null, "alive", e.alive, "spectating", e.spectating, "animal", e.prog.name, "tier", e.prog.tier, "xp", (long) Math.floor(e.prog.xp), "xpToEvolve", p == null ? null : p.xpToEvolve(),
            "pendingChoices", e.prog.pendingChoices, "hp", e.hp, "god", e.god, "frozen", e.frozen, "kills", e.kills, "x", Math.round(e.x), "y", Math.round(e.y), "connected", e.bot == null && srv.isConnected(e.id),
            "buff", buffInfo(e), "apex", GameData.canon(e.prog.name).equals("black dragon") ? apexMap(e) : null);
    }
    private static final double XP_CAP = 100_000_000;   // the Black Dragon fire tiers go up to 60M XP
    private static Map<String, Object> apexMap(Entity e) { Map<String, Object> m = new LinkedHashMap<>(); int[] c = Game.apexCounts(e); for (int i = 0; i < c.length; i++) m.put(String.valueOf(Game.APEX_WHEEL[i]), c[i]); return m; }
    // ---- upgrading: milestone buffs, APEX wheel, evolution choices, AI creatures ----
    private Map<String, Object> buffInfo(Entity e) {
        var steps = Rules.ladder(e.prog.name); if (steps.isEmpty()) return null;
        var d = Rules.dragonBuff(e.prog.name, e.prog.xp); var a = Rules.abilityBuff(e.prog.name, e.prog.xp);
        var next = steps.stream().filter(s -> s.xp() > e.prog.xp).findFirst().orElse(null);
        Object cur = d != null ? map("level", d.level(), "stat", d.stat(), "value", d.value(), "label", d.label()) : a != null ? map("active", a.active(), "tier", a.tier(), "label", a.label(), "implemented", a.implemented()) : null;
        return map("kind", steps.get(0).kind(), "current", cur, "next", next == null ? null : map("xp", next.xp(), "label", next.label(), "kind", next.kind()));
    }
    /** Jump to the next milestone of the player's animal (or to step `level`, 0-based). */
    public Map<String, Object> upgrade(JsonNode id, JsonNode o) {
        return run("upgrade", o, () -> {
            Entity e = entity(id); var steps = Rules.ladder(e.prog.name); if (steps.isEmpty()) throw err(409, "no_milestones");
            Rules.LadderStep target = has(o, "level") ? steps.get((int) num(get(o, "level"), 0, steps.size() - 1, "level")) : steps.stream().filter(s -> s.xp() > e.prog.xp).findFirst().orElse(null);
            if (target == null) throw err(409, "max_level");
            e.prog.xp = Math.min(XP_CAP, target.xp()); game().award(e, 0, true);
            var nx = steps.stream().filter(s -> s.xp() > e.prog.xp).findFirst().orElse(null);
            return map("id", e.id, "animal", e.prog.name, "xp", (long) Math.floor(e.prog.xp), "reached", target.label(), "next", nx == null ? null : map("xp", nx.xp(), "label", nx.label(), "kind", nx.kind()), "pendingChoices", e.prog.pendingChoices);
        });
    }
    /** Black Dragon APEX kill wheel: fill (becomes a King Dragon), clear, or counts (13 slots, APEX_WHEEL order). */
    public Map<String, Object> apex(JsonNode id, JsonNode o) {
        return run("apex", o, () -> {
            Entity e = entity(id); if (!GameData.canon(e.prog.name).equals("black dragon")) throw err(409, "not_a_black_dragon");
            String action = has(o, "action") ? get(o, "action").asText() : "";
            switch (action) {
                case "clear" -> e.apex = null;
                case "fill" -> { for (int w : Game.APEX_WHEEL) if (GameData.canon(e.prog.name).equals("black dragon")) game().apexRecord(e, w); }
                case "counts" -> {
                    JsonNode c = get(o, "counts"); if (c == null || !c.isArray() || c.size() != Game.APEX_WHEEL.length) throw err(400, "bad_value:counts");
                    for (JsonNode x : c) if (!x.isInt() || x.asInt() < 0 || x.asInt() > 255) throw err(400, "bad_value:counts");
                    e.apex = new HashMap<>(); boolean all = true; for (int i = 0; i < c.size(); i++) { int v = c.get(i).asInt(); if (v > 0) e.apex.put(Game.APEX_WHEEL[i], v); else all = false; }
                    if (all) { e.apex = null; e.prog.name = GameData.BY_NAME.get(GameData.canon("King Dragon")).name(); }
                }
                default -> throw err(400, "bad_value:action");
            }
            boolean bd = GameData.canon(e.prog.name).equals("black dragon");
            return map("id", e.id, "animal", e.prog.name, "wheel", bd ? Arrays.stream(Game.apexCounts(e)).boxed().toList() : null, "kingDragon", GameData.canon(e.prog.name).equals("king dragon"));
        });
    }
    /** What the in-game upgrade menu offers this player (the pending menu if open, else the legal evolutions). */
    public Map<String, Object> choices(JsonNode id) {
        Entity e = entity(id); List<String> names = e.prog.pendingChoices != null ? e.prog.pendingChoices : Rules.choicesFor(e.prog.name).stream().map(RosterAnimal::name).toList();
        List<Object> opts = new ArrayList<>(); for (int i = 0; i < names.size(); i++) { RosterAnimal a = GameData.BY_NAME.get(GameData.canon(names.get(i))); opts.add(map("index", i, "name", names.get(i), "tier", a == null || a.tier() == null ? 0 : a.tier(), "clientVisible2020", Game.clientCompatible2020(names.get(i)))); }
        return map("id", e.id, "animal", e.prog.name, "open", e.prog.pendingChoices != null, "options", opts);
    }
    /** Pick from the upgrade menu by index or by animal name; without an open menu this is a normal one-step evolution. */
    public Map<String, Object> choose(JsonNode id, JsonNode pick) {
        return run("choose", map("id", id, "pick", pick), () -> {
            Entity e = entity(id);
            if (pick != null && pick.isNumber()) { String name = e.prog.pendingChoices != null ? game().pickUpgrade(e.id, pick.asInt()) : null; if (name == null) throw err(409, "no_such_choice"); return map("id", e.id, "animal", name); }
            if (e.prog.pendingChoices != null) { var c = e.prog.pendingChoices.stream().filter(game().compat).toList(); String want = GameData.canon(pick == null ? "" : pick.asText()); int i = -1;
                for (int k = 0; k < c.size(); k++) if (GameData.canon(c.get(k)).equals(want)) i = k; if (i >= 0 && game().pickUpgrade(e.id, i) != null) return map("id", e.id, "animal", e.prog.name); throw err(409, "no_such_choice"); }
            return evolve(id, pick, false);
        });
    }
    /** AI creature types the world can hold (every one the 2020 client knows). */
    public Map<String, Object> aiTypes() {
        List<Object> out = new ArrayList<>(); for (var t : FoodData.AI_TYPES) out.add(map("key", t.key(), "name", t.name(), "biomes", t.biomes().stream().map(b -> b.key).toList(), "client2020AnimalId", Game.AI_CLIENT_ID_2020.get(t.key())));
        return map("types", out);
    }
    /** Spawn AI creatures of one type next to a player or at x,y (default: the biome's centre). */
    public Map<String, Object> spawnAi(JsonNode o) {
        String type = has(o, "type") ? get(o, "type").asText() : ""; var t = FoodData.AI_TYPES.stream().filter(a -> a.key().equals(type)).findFirst().orElseThrow(() -> err(400, "unknown_ai_type"));
        int count = (int) num(get(o, "count"), 1, 50, "count", 1.0); Game g = game(); var cfg = g.world.config(); double W = cfg.width(), H = cfg.height(), cx, cy;
        if (has(o, "near")) { Entity e = entity(get(o, "near")); cx = e.x; cy = e.y; } else if (has(o, "x") || has(o, "y")) { cx = num(get(o, "x"), 0, W, "x"); cy = num(get(o, "y"), 0, H, "y"); }
        else { var s = g.world.spawn().get(t.biomes().get(0)); if (s == null) s = g.world.spawn().get(Biome.LAND); cx = s.x(); cy = s.y(); }
        if (g.ai.size() + count > 2000) throw err(409, "too_many_entities");
        int next = g.ai.stream().mapToInt(c -> c.id).max().orElse(0) + 1; List<Integer> ids = new ArrayList<>();
        for (int i = 0; i < count; i++) { double ang = (double) i / count * Math.PI * 2, r = count > 1 ? 100 + 30 * Math.floor(i / 8.0) : 0; g.ai.add(new Ai.Creature(next, t.key(), Math.min(W, Math.max(0, cx + Math.cos(ang) * r)), Math.min(H, Math.max(0, cy + Math.sin(ang) * r)), ang)); ids.add(next++); }
        return map("spawned", ids, "type", t.key());
    }
    /** Set (xp) or change (delta) XP of a player/bot. Crossing the evolve threshold opens the normal upgrade menu; lowering XP never devolves. 0..10,000,000. */
    public Map<String, Object> setXp(JsonNode id, JsonNode o) {
        return run("xp", o, () -> {
            Entity e = entity(id); if (has(o, "xp") == has(o, "delta")) throw err(400, "give_xp_or_delta");
            double next = has(o, "xp") ? num(get(o, "xp"), 0, XP_CAP, "xp") : e.prog.xp + num(get(o, "delta"), -XP_CAP, XP_CAP, "delta");
            e.prog.xp = Math.min(XP_CAP, Math.max(0, next)); game().award(e, 0, true); return map("id", e.id, "xp", (long) Math.floor(e.prog.xp), "pendingChoices", e.prog.pendingChoices);
        });
    }
    /** Health is a display percentage in this reconstruction (damage model unrecovered): 0 kills. */
    public Map<String, Object> setHealth(JsonNode id, JsonNode pct) {
        return run("health", map("id", id, "pct", pct), () -> { Entity e = entity(id); double v = num(pct, 0, 100, "health"); e.hp = v; if (v == 0) game().killEntity(e.id, 0); return map("id", e.id, "hp", e.hp, "alive", e.alive); });
    }
    public Map<String, Object> heal(JsonNode id) { return setHealth(id, n(100)); }
    public Map<String, Object> kill(JsonNode id) { return run("kill", map("id", id), () -> { Entity e = entity(id); if (!game().killEntity(e.id, 0)) throw err(409, "not_alive"); return map("id", e.id, "alive", false); }); }
    /** Bring a dead player/bot back with the normal respawn rule (kept XP). */
    public Map<String, Object> revive(JsonNode id) { return run("revive", map("id", id), () -> { Entity e = entity(id); if (e.alive) throw err(409, "already_alive"); game().play(e.id, e.name); e.invulnUntilTick = game().tick + 75; return map("id", e.id, "alive", e.alive, "xp", (long) Math.floor(e.prog.xp), "animal", e.prog.name); }); }
    public Map<String, Object> setGod(JsonNode id, JsonNode on) { return run("god", map("id", id, "on", on), () -> { Entity e = entity(id); if (on == null || !on.isBoolean()) throw err(400, "bad_value:on"); e.god = on.asBoolean(); return map("id", e.id, "god", e.god); }); }
    public Map<String, Object> setFrozen(JsonNode id, JsonNode on) { return run("freeze", map("id", id, "on", on), () -> { Entity e = entity(id); if (on == null || !on.isBoolean()) throw err(400, "bad_value:on"); e.frozen = on.asBoolean(); e.tx = e.x; e.ty = e.y; return map("id", e.id, "frozen", e.frozen); }); }
    /** Teleport to (x,y) or next to another entity (`to`). The movement target is reset so the animal stays there. */
    public Map<String, Object> teleport(JsonNode id, JsonNode o) {
        return run("teleport", o, () -> {
            Entity e = entity(id); var cfg = game().world.config(); double W = cfg.width(), H = cfg.height(), x, y;
            if (has(o, "to")) { Entity t = entity(get(o, "to")); x = t.x + 60; y = t.y; } else { x = num(get(o, "x"), 0, W, "x"); y = num(get(o, "y"), 0, H, "y"); }
            e.x = e.tx = Math.min(W, Math.max(0, x)); e.y = e.ty = Math.min(H, Math.max(0, y)); return map("id", e.id, "x", Math.round(e.x), "y", Math.round(e.y));
        });
    }
    public Map<String, Object> kick(JsonNode id) { return run("kick", map("id", id), () -> { Entity e = entity(id); if (e.bot != null) throw err(409, "is_bot"); if (!srv.kickPlayer(e.id)) throw err(409, "not_connected"); return map("id", e.id, "kicked", true); }); }
    /** Text command front-end: `xp 5 +100`, `xp 5 =2000`, `tp 5 100 200`, `tp 5 @7`, `hp 5 50`, `heal 5`, `kill 5`, `revive 5`, `god 5 on`, `freeze 5 off`, `kick 5`, `evolve 5`, `animal 5 Fox`. */
    public Object command(JsonNode lineNode) {
        if (lineNode == null || !lineNode.isTextual() || lineNode.asText().length() > 200) throw err(400, "bad_command");
        String[] parts = lineNode.asText().trim().split("\\s+"); String cmd = parts[0]; String[] a = Arrays.copyOfRange(parts, 1, parts.length);
        if (cmd.isEmpty()) throw err(400, "bad_command"); if (cmd.equals("players")) return map("players", status().get("players"));
        if (cmd.equals("ai")) { ObjectNode o = Settings.JSON.createObjectNode(); if (a.length > 0) o.put("type", a[0]); if (a.length > 1) o.set("count", n(parse(a[1]))); if (a.length > 2) o.set("near", n(parse(a[2]))); return spawnAi(o); }
        double idd = a.length == 0 ? Double.NaN : parse(a[0]); if (a.length == 0 || idd != Math.floor(idd) || Double.isNaN(idd)) throw err(400, "usage:id_required"); JsonNode id = n(idd);
        java.util.function.Function<String, Boolean> flag = v -> "on".equals(v) ? Boolean.TRUE : "off".equals(v) ? Boolean.FALSE : null;
        var jf = Settings.JSON.getNodeFactory();
        switch (cmd) {
            case "info": return playerInfo(id);
            case "xp": { String v = a.length > 1 ? a[1] : ""; if (!v.matches("^[+=-]?\\d+(\\.\\d+)?$")) throw err(400, "usage:xp <id> <n|+n|-n|=n>");
                ObjectNode o = Settings.JSON.createObjectNode(); if (v.charAt(0) == '+' || v.charAt(0) == '-') o.set("delta", n(Double.parseDouble(v))); else o.set("xp", n(Double.parseDouble(v.replace("=", "")))); return setXp(id, o); }
            case "tp": { ObjectNode o = Settings.JSON.createObjectNode(); if (a.length > 1 && a[1].startsWith("@")) o.set("to", n(parse(a[1].substring(1)))); else { double x = a.length > 1 ? parse(a[1]) : Double.NaN, y = a.length > 2 ? parse(a[2]) : Double.NaN; if (!Double.isNaN(x)) o.set("x", n(x)); if (!Double.isNaN(y)) o.set("y", n(y)); } return teleport(id, o); }
            case "hp": return setHealth(id, a.length > 1 ? n(parse(a[1])) : null);
            case "heal": return heal(id); case "kill": return kill(id); case "revive": return revive(id); case "kick": return kick(id);
            case "god": { Boolean f = flag.apply(a.length > 1 ? a[1] : null); return setGod(id, f == null ? null : jf.booleanNode(f)); }
            case "freeze": { Boolean f = flag.apply(a.length > 1 ? a[1] : null); return setFrozen(id, f == null ? null : jf.booleanNode(f)); }
            case "upgrade": { ObjectNode o = Settings.JSON.createObjectNode(); if (a.length > 1) o.set("level", n(parse(a[1]))); return upgrade(id, o); }
            case "apex": { ObjectNode o = Settings.JSON.createObjectNode(); if (a.length > 1) o.put("action", a[1]); return apex(id, o); }
            case "choices": return choices(id);
            case "choose": { String rest = String.join(" ", Arrays.copyOfRange(a, 1, a.length)); return choose(id, rest.matches("\\d+") ? n(parse(rest)) : jf.textNode(rest)); }
            case "evolve": { String rest = String.join(" ", Arrays.copyOfRange(a, 1, a.length)); return evolve(id, rest.isEmpty() ? null : jf.textNode(rest), false); }
            case "animal": return select(id, jf.textNode(String.join(" ", Arrays.copyOfRange(a, 1, a.length))));
            default: throw err(400, "unknown_command:" + cmd);
        }
    }

    // ---- unified settings ----
    private List<String> biomes() { return game().world.biomes().stream().map(b -> b.biome().key).toList(); }
    public Map<String, Object> getSettings() { return map("settings", Settings.current(game(), srv), "defaults", Settings.defaults(), "abilities", Settings.abilityList(), "enforcedAbilities", false); }
    /** Validate the whole patch first (nothing changes on error), apply, autosave as "current". */
    public ObjectNode applySettings(JsonNode patch) {
        return run("settings", patch, () -> {
            ObjectNode next = Settings.merge(Settings.current(game(), srv), patch, biomes()); boolean biomeChanged = !next.get("environment").get("biomeFoodMul").toString().equals(Settings.env(game().env).get("biomeFoodMul").toString());
            Settings.apply(next, game(), srv); if (biomeChanged) game().rescatterFood(); if (store != null) store.save("current", next); return next;
        });
    }
    public ObjectNode resetSettings() { return run("settings.reset", Map.of(), () -> { ObjectNode d = Settings.defaults(); boolean had = !game().env.biomeFoodMul.isEmpty(); Settings.apply(d, game(), srv); if (had) game().rescatterFood(); if (store != null) store.save("current", d); return d; }); }
    private Settings.Store presets() { if (store == null) throw err(501, "no_data_dir"); return store; }
    public Map<String, Object> listPresets() { return map("presets", presets().list()); }
    public Map<String, Object> savePreset(JsonNode name) { return run("preset.save", map("name", name), () -> { presets().save(text(name), Settings.current(game(), srv)); return map("saved", name); }); }
    /** Presets are applied as a full document: anything not in the preset returns to its default. */
    public ObjectNode loadPreset(JsonNode name) {
        return run("preset.load", map("name", name), () -> { JsonNode doc = presets().load(text(name)); ObjectNode next = Settings.merge(Settings.defaults(), doc, biomes());
            boolean had = !next.get("environment").get("biomeFoodMul").toString().equals(Settings.env(game().env).get("biomeFoodMul").toString()); Settings.apply(next, game(), srv); if (had) game().rescatterFood(); store.save("current", next); return next; });
    }
    public Map<String, Object> deletePreset(JsonNode name) { return run("preset.delete", map("name", name), () -> { presets().delete(text(name)); return map("deleted", name); }); }
    private static String text(JsonNode n) { return n == null || n.isNull() ? "undefined" : n.isTextual() ? n.asText() : n.toString(); }
    /** Called at server start: re-apply the autosaved settings. */
    public boolean restoreSettings() {
        if (store == null || !store.has("current")) return false;
        try { ObjectNode next = Settings.merge(Settings.defaults(), store.load("current"), biomes()); Settings.apply(next, game(), srv); if (!game().env.biomeFoodMul.isEmpty()) game().rescatterFood(); return true; } catch (RuntimeException e) { return false; }
    }
}
