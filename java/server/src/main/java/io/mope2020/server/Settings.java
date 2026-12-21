package io.mope2020.server;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.mope2020.common.Repo;
import io.mope2020.food.FoodData;
import io.mope2020.food.Foods;
import io.mope2020.gameplay.GameData;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;

/**
 * One validated settings document for a sandbox server: rules, environment, gameplay, per-animal, per-ability and server behaviour
 * (port of server/src/settings.ts). `merge()` is pure and strict (unknown keys / bad values throw, nothing is applied); `apply()` writes into the engine.
 * The document is a Jackson tree so unknown/typed input is validated exactly like the JSON the API receives.
 */
public final class Settings {
    private Settings() {}
    public static final ObjectMapper JSON = new ObjectMapper();
    private static final JsonNodeFactory F = JsonNodeFactory.instance;
    private static final List<JsonNode> ABILITIES = new ArrayList<>();
    static { for (JsonNode a : Repo.read("abilities/abilities-2018.json")) ABILITIES.add(a); }

    private static SandboxError bad(String m) { return new SandboxError(400, m); }
    private static ObjectNode obj(JsonNode v, String where) { if (v == null || !v.isObject()) throw bad("bad_value:" + where); return (ObjectNode) v; }
    private static double num(JsonNode v, double lo, double hi, String where) { if (v == null || !v.isNumber() || !Double.isFinite(v.asDouble()) || v.asDouble() < lo || v.asDouble() > hi) throw bad("bad_value:" + where); return v.asDouble(); }
    private static int integer(JsonNode v, int lo, int hi, String where) { double d = num(v, lo, hi, where); if (d != Math.floor(d)) throw bad("bad_value:" + where); return (int) d; }
    private static boolean bool(JsonNode v, String where) { if (v == null || !v.isBoolean()) throw bad("bad_value:" + where); return v.asBoolean(); }
    private static void only(ObjectNode o, List<String> keys, String where) { for (Iterator<String> it = o.fieldNames(); it.hasNext(); ) { String k = it.next(); if (!keys.contains(k)) throw bad("unknown_setting:" + where + "." + k); } }

    public static ObjectNode current(Game g, GameServer srv) {
        ObjectNode d = F.objectNode(); d.put("version", 1);
        d.set("rules", rules(g.rules)); d.set("environment", env(g.env)); d.set("gameplay", gameplay(g.gameplay));
        ObjectNode animals = d.putObject("animals"); for (var e : g.animalMods.entrySet()) { var a = GameData.BY_NAME.get(e.getKey()); animals.set(a != null ? a.name() : e.getKey(), mods(e.getValue())); }
        ObjectNode abilities = d.putObject("abilities"); for (var e : g.abilityCfg.entrySet()) abilities.set(String.valueOf(e.getKey()), abil(e.getValue()));
        ObjectNode s = d.putObject("server"); s.put("netEvery", srv.netEvery()); s.put("maxPlayers", srv.maxPlayers());
        return d;
    }
    public static ObjectNode defaults() {
        Game.RuleSwitches r = new Game.RuleSwitches(); ObjectNode d = F.objectNode(); d.put("version", 1);
        d.set("rules", rules(r)); d.set("environment", env(new Game.Environment())); d.set("gameplay", gameplay(new Game.Gameplay())); d.putObject("animals"); d.putObject("abilities");
        ObjectNode s = d.putObject("server"); s.put("netEvery", 4); s.put("maxPlayers", 50); return d;
    }
    public static ObjectNode rules(Game.RuleSwitches r) { ObjectNode n = F.objectNode(); n.put("paused", r.paused); n.put("peaceful", r.peaceful); n.put("xpMultiplier", r.xpMultiplier); n.put("invulnerable", r.invulnerable); return n; }
    public static ObjectNode env(Game.Environment e) {
        ObjectNode n = F.objectNode(); n.put("foodRespawnSeconds", e.foodRespawnSeconds); n.put("mudSpeed", e.mudSpeed); n.put("foodEnabled", e.foodEnabled);
        ObjectNode m = n.putObject("biomeFoodMul"); for (var x : new TreeMap<>(e.biomeFoodMul).entrySet()) m.put(x.getKey(), x.getValue()); return n;
    }
    public static ObjectNode gameplay(Game.Gameplay g) {
        ObjectNode n = F.objectNode(); n.put("spawnInvulnSeconds", g.spawnInvulnSeconds); n.put("predationRange", g.predationRange); n.put("bodyOverlap", g.bodyOverlap); n.put("viewRadius", g.viewRadius); n.put("foodXpMultiplier", g.foodXpMultiplier);
        ObjectNode m = n.putObject("foodXp"); for (var x : new TreeMap<>(g.foodXp).entrySet()) m.put(x.getKey(), x.getValue()); return n;
    }
    private static ObjectNode mods(Game.AnimalMods m) { ObjectNode n = F.objectNode(); n.put("speedMul", m.speedMul); n.put("radiusMul", m.radiusMul); return n; }
    private static ObjectNode abil(Game.AbilityCfg a) { ObjectNode n = F.objectNode(); n.put("enabled", a.enabled); n.put("cooldownMul", a.cooldownMul); n.put("durationMul", a.durationMul); return n; }

    /** Deep-merge `patch` over `cur`. Map-like sections (animals, abilities, biomeFoodMul, foodXp): a null value removes the entry. */
    public static ObjectNode merge(ObjectNode cur, JsonNode patchIn, List<String> biomes) {
        ObjectNode patch = obj(patchIn, "settings"); only(patch, List.of("version", "rules", "environment", "gameplay", "animals", "abilities", "server"), "settings");
        if (patch.has("version") && !(patch.get("version").isNumber() && patch.get("version").asInt() == 1)) throw bad("bad_value:version");
        ObjectNode d = cur.deepCopy();
        if (patch.has("rules")) { ObjectNode r = obj(patch.get("rules"), "rules"); only(r, List.of("paused", "peaceful", "xpMultiplier", "invulnerable"), "rules");
            ObjectNode dr = (ObjectNode) d.get("rules");
            for (Iterator<Map.Entry<String, JsonNode>> it = r.fields(); it.hasNext(); ) { var e = it.next(); if (e.getKey().equals("xpMultiplier")) dr.put("xpMultiplier", num(e.getValue(), 0, 1000, "rules.xpMultiplier")); else dr.put(e.getKey(), bool(e.getValue(), "rules." + e.getKey())); } }
        if (patch.has("environment")) { ObjectNode e = obj(patch.get("environment"), "environment"); only(e, List.of("foodRespawnSeconds", "mudSpeed", "foodEnabled", "biomeFoodMul"), "environment"); ObjectNode de = (ObjectNode) d.get("environment");
            if (e.has("foodRespawnSeconds")) de.put("foodRespawnSeconds", num(e.get("foodRespawnSeconds"), 1, 3600, "environment.foodRespawnSeconds"));
            if (e.has("mudSpeed")) de.put("mudSpeed", num(e.get("mudSpeed"), 0.05, 2, "environment.mudSpeed"));
            if (e.has("foodEnabled")) de.put("foodEnabled", bool(e.get("foodEnabled"), "environment.foodEnabled"));
            if (e.has("biomeFoodMul")) { ObjectNode m = (ObjectNode) de.get("biomeFoodMul");
                for (Iterator<Map.Entry<String, JsonNode>> it = obj(e.get("biomeFoodMul"), "environment.biomeFoodMul").fields(); it.hasNext(); ) { var x = it.next();
                    if (!biomes.contains(x.getKey())) throw bad("unknown_biome:" + x.getKey());
                    if (x.getValue().isNull() || (x.getValue().isNumber() && x.getValue().asDouble() == 1)) m.remove(x.getKey()); else m.put(x.getKey(), num(x.getValue(), 0, 10, "environment.biomeFoodMul." + x.getKey())); } } }
        if (patch.has("gameplay")) { ObjectNode g = obj(patch.get("gameplay"), "gameplay"); only(g, List.of("spawnInvulnSeconds", "predationRange", "bodyOverlap", "viewRadius", "foodXpMultiplier", "foodXp"), "gameplay"); ObjectNode dg = (ObjectNode) d.get("gameplay");
            if (g.has("spawnInvulnSeconds")) dg.put("spawnInvulnSeconds", num(g.get("spawnInvulnSeconds"), 0, 60, "gameplay.spawnInvulnSeconds"));
            if (g.has("predationRange")) dg.put("predationRange", num(g.get("predationRange"), 0.1, 3, "gameplay.predationRange"));
            if (g.has("bodyOverlap")) dg.put("bodyOverlap", num(g.get("bodyOverlap"), 0, 1.5, "gameplay.bodyOverlap"));
            if (g.has("viewRadius")) dg.put("viewRadius", num(g.get("viewRadius"), 600, 4000, "gameplay.viewRadius"));
            if (g.has("foodXpMultiplier")) dg.put("foodXpMultiplier", num(g.get("foodXpMultiplier"), 0, 100, "gameplay.foodXpMultiplier"));
            if (g.has("foodXp")) { ObjectNode m = (ObjectNode) dg.get("foodXp");
                for (Iterator<Map.Entry<String, JsonNode>> it = obj(g.get("foodXp"), "gameplay.foodXp").fields(); it.hasNext(); ) { var x = it.next();
                    if (!Foods.spawnable(x.getKey()) && FoodData.food(x.getKey()) == null) throw bad("unknown_food:" + x.getKey());
                    if (x.getValue().isNull() || (x.getValue().isNumber() && x.getValue().asDouble() == 1)) m.remove(x.getKey()); else m.put(x.getKey(), num(x.getValue(), 0, 100, "gameplay.foodXp." + x.getKey())); } } }
        if (patch.has("animals")) for (Iterator<Map.Entry<String, JsonNode>> it = obj(patch.get("animals"), "animals").fields(); it.hasNext(); ) { var x = it.next(); String n = x.getKey();
            var a = GameData.BY_NAME.get(GameData.canon(n)); if (a == null || a.tier() == null || a.aiCreature()) throw bad("unknown_animal:" + n);
            ObjectNode da = (ObjectNode) d.get("animals"); if (x.getValue().isNull()) { da.remove(a.name()); continue; }
            ObjectNode m = obj(x.getValue(), "animals." + n); only(m, List.of("speedMul", "radiusMul"), "animals." + n);
            JsonNode prev = da.has(a.name()) ? da.get(a.name()) : null; double ps = prev == null ? 1 : prev.get("speedMul").asDouble(), pr = prev == null ? 1 : prev.get("radiusMul").asDouble();
            double sm = m.has("speedMul") ? num(m.get("speedMul"), 0.1, 10, "animals." + n + ".speedMul") : ps, rm = m.has("radiusMul") ? num(m.get("radiusMul"), 0.25, 8, "animals." + n + ".radiusMul") : pr;
            if (sm == 1 && rm == 1) da.remove(a.name()); else { ObjectNode o = F.objectNode(); o.put("speedMul", sm); o.put("radiusMul", rm); da.set(a.name(), o); } }
        if (patch.has("abilities")) for (Iterator<Map.Entry<String, JsonNode>> it = obj(patch.get("abilities"), "abilities").fields(); it.hasNext(); ) { var x = it.next(); String k = x.getKey();
            if (ABILITIES.stream().noneMatch(a -> String.valueOf(a.get("id").asInt()).equals(k))) throw bad("unknown_ability:" + k);
            ObjectNode da = (ObjectNode) d.get("abilities"); if (x.getValue().isNull()) { da.remove(k); continue; }
            ObjectNode m = obj(x.getValue(), "abilities." + k); only(m, List.of("enabled", "cooldownMul", "durationMul"), "abilities." + k);
            JsonNode prev = da.has(k) ? da.get(k) : null;
            boolean en = m.has("enabled") ? bool(m.get("enabled"), "abilities." + k + ".enabled") : prev == null || prev.get("enabled").asBoolean();
            double cm = m.has("cooldownMul") ? num(m.get("cooldownMul"), 0, 100, "abilities." + k + ".cooldownMul") : prev == null ? 1 : prev.get("cooldownMul").asDouble();
            double dm = m.has("durationMul") ? num(m.get("durationMul"), 0, 100, "abilities." + k + ".durationMul") : prev == null ? 1 : prev.get("durationMul").asDouble();
            if (en && cm == 1 && dm == 1) da.remove(k); else { ObjectNode o = F.objectNode(); o.put("enabled", en); o.put("cooldownMul", cm); o.put("durationMul", dm); da.set(k, o); } }
        if (patch.has("server")) { ObjectNode s = obj(patch.get("server"), "server"); only(s, List.of("netEvery", "maxPlayers"), "server"); ObjectNode ds = (ObjectNode) d.get("server");
            if (s.has("netEvery")) ds.put("netEvery", integer(s.get("netEvery"), 1, 25, "server.netEvery")); if (s.has("maxPlayers")) ds.put("maxPlayers", integer(s.get("maxPlayers"), 1, 1000, "server.maxPlayers")); }
        return d;
    }
    public static void apply(ObjectNode d, Game g, GameServer srv) {
        ObjectNode r = (ObjectNode) d.get("rules"); Game.RuleSwitches rs = new Game.RuleSwitches(); rs.paused = r.get("paused").asBoolean(); rs.peaceful = r.get("peaceful").asBoolean(); rs.xpMultiplier = r.get("xpMultiplier").asDouble(); rs.invulnerable = r.get("invulnerable").asBoolean(); g.rules = rs;
        ObjectNode e = (ObjectNode) d.get("environment"); Game.Environment env = new Game.Environment(); env.foodRespawnSeconds = e.get("foodRespawnSeconds").asDouble(); env.mudSpeed = e.get("mudSpeed").asDouble(); env.foodEnabled = e.get("foodEnabled").asBoolean();
        e.get("biomeFoodMul").fields().forEachRemaining(x -> env.biomeFoodMul.put(x.getKey(), x.getValue().asDouble())); g.env = env;
        ObjectNode gp = (ObjectNode) d.get("gameplay"); Game.Gameplay gg = new Game.Gameplay(); gg.spawnInvulnSeconds = gp.get("spawnInvulnSeconds").asDouble(); gg.predationRange = gp.get("predationRange").asDouble(); gg.bodyOverlap = gp.get("bodyOverlap").asDouble();
        gg.viewRadius = gp.get("viewRadius").asDouble(); gg.foodXpMultiplier = gp.get("foodXpMultiplier").asDouble(); gp.get("foodXp").fields().forEachRemaining(x -> gg.foodXp.put(x.getKey(), x.getValue().asDouble())); g.gameplay = gg;
        Map<String, Game.AnimalMods> am = new HashMap<>(); d.get("animals").fields().forEachRemaining(x -> { Game.AnimalMods m = new Game.AnimalMods(); m.speedMul = x.getValue().get("speedMul").asDouble(); m.radiusMul = x.getValue().get("radiusMul").asDouble(); am.put(Game.modKey(x.getKey()), m); }); g.animalMods = am;
        Map<Integer, Game.AbilityCfg> ac = new HashMap<>(); d.get("abilities").fields().forEachRemaining(x -> { Game.AbilityCfg c = new Game.AbilityCfg(); c.enabled = x.getValue().get("enabled").asBoolean(); c.cooldownMul = x.getValue().get("cooldownMul").asDouble(); c.durationMul = x.getValue().get("durationMul").asDouble(); ac.put(Integer.parseInt(x.getKey()), c); }); g.abilityCfg = ac;
        ObjectNode s = (ObjectNode) d.get("server"); srv.setNetSettings(s.get("netEvery").asInt(), s.get("maxPlayers").asInt());
    }
    public static ArrayNode abilityList() { ArrayNode a = F.arrayNode(); for (JsonNode x : ABILITIES) { ObjectNode o = a.addObject(); o.put("id", x.get("id").asInt()); o.put("name", x.get("name").asText()); } return a; }

    /** Named presets + the "current" autosave, as JSON files in a directory (env SANDBOX_DATA). */
    public static final class Store {
        private static final Pattern NAME = Pattern.compile("^[\\w-]{1,40}$"); private final Path dir;
        public Store(String dir) { this.dir = Path.of(dir); try { Files.createDirectories(this.dir); } catch (IOException e) { throw new IllegalStateException(e); } }
        private Path file(String name) { if (!NAME.matcher(name).matches()) throw bad("bad_preset_name"); return dir.resolve(name.equals("current") ? "current.json" : "preset-" + name + ".json"); }
        public void save(String name, JsonNode d) { Path f = file(name), tmp = Path.of(f + ".tmp"); try { Files.writeString(tmp, JSON.writerWithDefaultPrettyPrinter().writeValueAsString(d)); Files.move(tmp, f, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE); } catch (IOException e) { throw new IllegalStateException(e); } }
        public JsonNode load(String name) { Path f = file(name); if (!Files.exists(f)) throw new SandboxError(404, "unknown_preset"); try { return JSON.readTree(Files.readString(f)); } catch (IOException e) { throw new IllegalStateException(e); } }
        public boolean has(String name) { return Files.exists(file(name)); }
        public void delete(String name) { if (name.equals("current")) throw bad("bad_preset_name"); Path f = file(name); if (!Files.exists(f)) throw new SandboxError(404, "unknown_preset"); try { Files.delete(f); } catch (IOException e) { throw new IllegalStateException(e); } }
        public List<String> list() { try (var s = Files.list(dir)) { return s.map(p -> p.getFileName().toString()).filter(f -> f.matches("^preset-[\\w-]+\\.json$")).map(f -> f.substring(7, f.length() - 5)).sorted().toList(); } catch (IOException e) { return List.of(); } }
    }
}
