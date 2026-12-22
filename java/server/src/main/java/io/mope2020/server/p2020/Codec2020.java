package io.mope2020.server.p2020;

import io.mope2020.server.Reader;
import io.mope2020.server.Wire.BitGroup;
import io.mope2020.server.Writer;
import java.util.*;

/** 2020 client wire format (client version 250); port of server/src/p2020/codec.ts. Layouts: docs/PROTOCOL-2020.md. */
public final class Codec2020 {
    private Codec2020() {}
    public static final int CLIENT_VERSION = 250;
    public static final int HELLO = 1, SPAWN = 2, MAP = 3, WORLD = 4, STEER = 5, ALIVE = 6, LEADERBOARD = 8, PLAYERS = 10, DEATH = 14, RESIZE = 17, ANIMAL = 18, CHAT = 19, UPGRADE_MENU = 24, PING = 255;
    public static final Set<Integer> SECONDARY_TYPE_OTYPES = Set.of(2, 14, 117, 128);
    public static final List<String> ANIMAL_FLAGS = List.of("lowWat", "inHomeBiome", "underWater", "invincible", "usingAbility", "tailBitten", "stunned", "iceSliding", "frozen", "onFire",
        "healing", "poison", "constricted", "webStuck", "stealth", "bleeding", "flying", "isGrabbed", "aniInClaws", "stunk", "cold", "inWater", "inLava", "canClimbHill",
        "isDevMode", "slimed", "wobbling", "hot", "sweatPoisoned", "shivering", "inHidingHole", "grabbedByFlytrap", "aloeveraHealing", "tossedInAir", "isOnSpiderWeb",
        "fliesLikeDragon", "isInMud", "statue", "isOnTree", "isUnderTree", "speared", "dirty", "virusInfection", "wearingMask", "sanitized", "viewing1v1Invite", "ytmode",
        "zombieInfection", "isZombie", "can1v1", "isInArena");
    public static final Map<Integer, int[]> ANIMAL_EXTRA_NEW = Map.of(69, new int[] { 4 }, 58, new int[] { 1 }, 77, new int[] { 1 }, 89, new int[] { 1 }, 32, new int[] { 1 }, 46, new int[] { 1 }, 72, new int[] { 1 }, 95, new int[] { 1 }, 96, new int[] { 1 }, 100, new int[] { 1, 1, 2 });
    /** Update-time extras per secondary type (see writeAnimalExtraUpd in the TS codec): 29 and 76 only exist while usingAbility (76 also not flying); 72 is `u8 n` + n records. */
    private static final Map<Integer, int[]> EXTRA_UPD_FIXED = Map.of(58, new int[] { 1 }, 77, new int[] { 1 }, 89, new int[] { 1 }, 32, new int[] { 1 }, 46, new int[] { 1 }, 95, new int[] { 1 }, 96, new int[] { 1 }, 100, new int[] { 1, 1, 2 }, 106, new int[] { 1, 1, 1 });
    private static void extraUpd(Writer w, int sec, Set<String> f) {
        if (sec == 29) { if (f.contains("usingAbility")) zeros(w, new int[] { 1, 2 }); }
        else if (sec == 72) w.u8(0);
        else if (sec == 76) { if (f.contains("usingAbility") && !f.contains("flying")) zeros(w, new int[] { 2, 1 }); }
        else extra(w, EXTRA_UPD_FIXED.get(sec), sec);
    }
    /** Dragons are sent full: 46 Black Dragon `u8 lava`=100; 100 King Dragon `u8 lava`=100, `u8 canUseTailslap`=1, `u16 tailState*100`=0. */
    private static void extra(Writer w, int[] widths, int sec) { if (sec == 46) w.u8(100); else if (sec == 100) w.u8(100).u8(1).u16(0); else zeros(w, widths); }
    private static void zeros(Writer w, int[] widths) { if (widths != null) for (int n : widths) for (int i = 0; i < n; i++) w.u8(0); }

    /** oType a food gets on the 2020 wire (see DESERT_FOOD_OTYPE_2020 in the TS codec). */
    public static final Map<String, Integer> DESERT_FOOD_OTYPE = Map.of("date", 90, "orange", 95, "cactus_pear", 93, "melon", 91, "melon_slice", 92, "aloevera", 96, "aloevera_leaf", 97, "cactus", 82);
    public static Integer foodOType(String type, Map<String, Integer> base) { Integer d = DESERT_FOOD_OTYPE.get(type); if (d != null) return d; Integer b = base.get(type); return b != null && b <= 70 ? b : null; }

    // ---- client -> server ----
    public record Spawn(boolean spectate, String name, int screenW, int screenH, int flag) {}
    public static Spawn decodeSpawn(byte[] m) { Reader r = new Reader(m); r.u8(); boolean sp = r.u8() == 1; String n = r.string(200); int w = r.u16(), h = r.u16(); return new Spawn(sp, n, w, h, r.left() > 0 ? r.u8() : 0); }
    public record Steer(int x, int y) {}
    public static Steer decodeSteer(byte[] m) { Reader r = new Reader(m); r.u8(); return new Steer(r.i16(), r.i16()); }

    /** c2s 19: u8 op, str text (u16 n + n bytes, no NUL). */
    public static String decodeChat(byte[] m) { Reader r = new Reader(m); r.u8(); return r.string(400); }
    /** Chat text policy shared with the 2018 server and the TS 2020 server. */
    public static String sanitizeChat(String t) { String s = t.replaceAll("[\\u0000-\\u001f\\u007f<>]", "").strip(); return s.length() > 80 ? s.substring(0, 80) : s; }
    /** s2c 19: u8 op, u32 objectId, str text. */
    public static byte[] encodeChat(long id, String text) { return new Writer().u8(19).u32(id).string(text).done(); }

    // ---- server -> client ----
    public static byte[] encodeHello(String sessionId, int gameMode, int state, int players, int seasonId) { return new Writer().u8(HELLO).string(sessionId).u8(gameMode).u8(state).u16(players).u16(CLIENT_VERSION).u8(seasonId).done(); }
    public static byte[] encodeSpawnResult(boolean ok, String msg) { return new Writer().u8(SPAWN).u8(ok ? 1 : 0).string(msg).u8(0).done(); }
    public record MapInfo(int width, int height, int[] ocean, int[] snow, int[] desert, int[] land, List<io.mope2020.world.Shapes.River> rivers, List<io.mope2020.world.Shapes.Circle> lakes, List<io.mope2020.world.Shapes.Circle> mud, List<io.mope2020.world.Shapes.Circle> iceLakes, List<io.mope2020.world.Shapes.Circle> oases, List<io.mope2020.world.Shapes.Circle> hills, List<io.mope2020.world.Shapes.Circle> berries, List<int[]> forests, List<io.mope2020.world.Shapes.Circle> sand) {
        public MapInfo(int width, int height, int[] ocean, int[] snow, int[] desert, int[] land) { this(width, height, ocean, snow, desert, land, List.of(), List.of(), List.of(), List.of(), List.of()); }
        public MapInfo(int width, int height, int[] ocean, int[] snow, int[] desert, int[] land, List<io.mope2020.world.Shapes.River> rivers, List<io.mope2020.world.Shapes.Circle> lakes, List<io.mope2020.world.Shapes.Circle> mud, List<io.mope2020.world.Shapes.Circle> iceLakes, List<io.mope2020.world.Shapes.Circle> oases) { this(width, height, ocean, snow, desert, land, rivers, lakes, mud, iceLakes, oases, List.of(), List.of(), List.of(), List.of()); }
    }
    private static void circles(Writer w, MapInfo m, List<io.mope2020.world.Shapes.Circle> cs) { w.u16(cs.size()); for (var c : cs) w.u8(cell(c.x(), m.width)).u8(cell(c.y(), m.height)).u8(rad(c.r())); }
    private static int cell(double v, double size) { return (int) Math.max(0, Math.min(255, Math.round(v / size * 200))); }
    private static int rad(double r) { return (int) Math.max(0, Math.min(255, Math.round(r / 5))); }
    public static byte[] encodeMap(boolean spectating, MapInfo m, int gameMode, double camX, double camY, double zoom) {
        Writer w = new Writer().u8(MAP).u8(spectating ? 1 : 0).u16(m.width).u16(m.height).u8(gameMode).u16(camX * 4).u16(camY * 4).u16(zoom * 1000);
        w.u16(m.ocean[0]).u16(m.ocean[1]).u16(m.snow[0]).u16(m.snow[1]).u16(m.desert[0]).u16(m.desert[1]).u16(m.land[0]).u16(m.land[1]);
        w.u16(m.rivers.size()); for (var r : m.rivers) w.u16(r.w()).u16(r.h()).u16(r.x()).u16(r.y());
        w.u16(0);
        circles(w, m, m.lakes); circles(w, m, m.mud); circles(w, m, m.iceLakes);
        circles(w, m, m.hills);
        circles(w, m, m.sand);
        w.u16(m.berries.size()); for (var b : m.berries) w.u8(cell(b.x(), m.width)).u8(cell(b.y(), m.height));
        w.u16(0); w.u16(0);
        circles(w, m, m.oases);
        w.u16(m.forests.size()); for (int[] f : m.forests) w.u16(f[2]).u16(f[3]).u16(f[0]).u16(f[1]);
        return w.done();
    }
    public static byte[] encodeAlive() { return new byte[] { ALIVE }; }
    public static byte[] encodeAnimal(int animalType, int species, int kind, long myId, long score) {
        Writer w = new Writer().u8(ANIMAL).u8(animalType).u8(species).u8(kind).u32(myId).u32(score); for (int i = 0; i < 4; i++) w.u8(0); return w.done();
    }
    public record AnimalNew(String nick, int species, int subSpecies, int premiumSkin, int skinTheme) {}
    /** rect/riverSpec/angle: null/-1 when absent. */
    public record NewObj(long id, int otype, int secondary, double x, double y, double rad, int biome, int species, double angle, int seasonId, Double rectW, Double rectH, int riverSpec, AnimalNew animal) {
        public static NewObj of(long id, int otype, double x, double y, double rad) { return new NewObj(id, otype, 0, x, y, rad, 0, 0, Double.NaN, 1, null, null, 0, null); }
    }
    public static void writeNewObj(Writer w, NewObj o, int gameMode) {
        w.u8(o.otype); if (SECONDARY_TYPE_OTYPES.contains(o.otype)) w.u8(o.secondary);
        w.u32(o.id).u32(o.rad * 4).u16(o.x * 4).u16(o.y * 4).u8(o.biome).u8(o.species);
        boolean hasAngle = !Double.isNaN(o.angle), rect = o.rectW != null; new BitGroup().bool(false).bool(rect).bool(hasAngle).write(w);
        if (rect) w.u16(o.rectW).u16(o.rectH);
        if (hasAngle) w.u8(Math.floor(o.angle / 2 + 0.5)); w.u8(o.seasonId);
        if (o.otype == 10) w.u8(0);
        else if (o.otype == 40) w.u8(o.riverSpec).u16(rect ? o.rectH : 0);
        else if (o.otype == 70 || o.otype == 18) w.u8(o.species);
        if (o.otype == 2) { AnimalNew a = o.animal; w.string(a.nick).u8(a.species).u8(a.subSpecies).u8(a.premiumSkin).u8(a.skinTheme); if (gameMode == 3) w.u8(0); extra(w, ANIMAL_EXTRA_NEW.get(o.secondary), o.secondary); }
    }
    public record AnimalUpd(double angle, int biome, Set<String> flags, int wins) { public AnimalUpd(double angle, int biome, Set<String> flags) { this(angle, biome, flags, 0); } }
    /** hp < 0: not sent; angle NaN: not sent. */
    public record UpdObj(long id, int otype, int secondary, double x, double y, double rad, int hp, boolean hurt, double angle, AnimalUpd animal) {}
    public static void writeUpdObj(Writer w, UpdObj o) {
        w.u32(o.id).u16(o.x * 4).u16(o.y * 4).u32(o.rad * 10).u8(0);
        if (o.otype != 2 && o.otype != 14) w.u8(0).u8(0);   // specType2 + flying on every non-animal update
        new BitGroup().bool(o.hp >= 0).bool(o.hurt).write(w); if (o.hp >= 0) w.u8(o.hp);
        if (!Double.isNaN(o.angle)) w.u8(Math.floor(o.angle / 2 + 0.5));
        if (o.otype == 2) {
            AnimalUpd a = o.animal; BitGroup g = new BitGroup().integer(a.biome, 3); for (String k : ANIMAL_FLAGS) g.bool(a.flags.contains(k));
            double deg = (((a.angle + 90) % 360) + 360) % 360;
            w.u8(0).u8(0).u8(Math.floor(deg / 2 + 0.5)).u32(0); g.write(w);
            if (a.flags.contains("isDevMode")) w.u8(0);
            w.u8(a.wins).u8(0);
            if (a.flags.contains("statue")) w.u8(0); if (a.flags.contains("constricted")) w.u8(0); if (a.flags.contains("webStuck")) w.u8(0); if (a.flags.contains("dirty")) w.u8(0); if (a.flags.contains("virusInfection")) w.u8(0);
            w.u32(0).u16(0); if (a.flags.contains("zombieInfection")) w.u8(0);
            extraUpd(w, o.secondary, a.flags);
        }
    }
    public record Ability(boolean possible, boolean usable, boolean recharging, boolean active, int type) {}
    public record Header(double camX, double camY, double zoom, long xp, int water, long timer, String status, Ability a1, Ability dive) {}
    public record Removed(long id, long killer) {}
    public record Invite1v1(int id, String from, int aniType, int wins, int rank, int kills, double seconds) {}
    public static byte[] encodeWorld(Header h, List<NewObj> news, List<UpdObj> upds, List<Removed> removed, int gameMode) { return encodeWorld(h, news, upds, removed, gameMode, false, List.of()); }
    public static byte[] encodeWorld(Header h, List<NewObj> news, List<UpdObj> upds, List<Removed> removed, int gameMode, boolean can1v1, List<Invite1v1> invites) {
        Writer w = new Writer().u8(WORLD).u16(h.camX * 4).u16(h.camY * 4).u16(h.zoom * 1000);
        new BitGroup().bool(false).bool(false).write(w); w.u8(0);
        int fl = 0; if (h.a1 != null && h.a1.possible) fl |= 2 | (h.a1.usable ? 16 : 0) | (h.a1.recharging ? 32 : 0) | (h.a1.active ? 64 : 0); if (h.dive != null && h.dive.possible) fl |= 4; w.u8(fl);
        if (h.a1 != null && h.a1.possible) w.u8(h.a1.type);
        if (h.dive != null && h.dive.possible) w.u8((h.dive.usable ? 1 : 0) | (h.dive.recharging ? 2 : 0) | (h.dive.active ? 4 : 0));
        new BitGroup().bool(false).bool(false).bool(can1v1).bool(false).bool(false).bool(false).bool(false).write(w);
        w.u8(0).u8(invites.size()); for (Invite1v1 i : invites) w.u8(i.id).string(i.from).u8(i.aniType).u8(i.wins).u8(i.rank).u8(i.kills).u16(Math.round(i.seconds * 100));
        w.u8(h.water).u8(0).u32(h.xp).u8(0).u8(0).u32(h.timer).string(h.status);
        w.u16(news.size()); for (NewObj n : news) writeNewObj(w, n, gameMode);
        w.u16(upds.size()); for (UpdObj u : upds) writeUpdObj(w, u);
        w.u16(removed.size()); for (Removed r : removed) { w.u32(r.id); if (r.killer > 0) w.u8(1).u32(r.killer); else w.u8(0); }
        return w.done();
    }
    public record Row(int rank, String name, long score) {}
    public static byte[] encodeLeaderboard(int myRank, List<Row> rows) { Writer w = new Writer().u8(LEADERBOARD).u16(myRank).u8(rows.size()); for (Row r : rows) w.u16(r.rank).string(r.name).u32(r.score); return w.done(); }
    public static byte[] encodePlayers(int n) { return new Writer().u8(PLAYERS).u16(n).done(); }
    public static byte[] encodeDeath(int cause, long score, String killer) { return new Writer().u8(DEATH).u8(cause).u32(score).string(killer).done(); }
    public record Choice(int animal, int biome) {}
    public static byte[] encodeUpgradeMenu(int type, int seasonId, int seconds, List<Choice> choices) {
        Writer w = new Writer().u8(UPGRADE_MENU).u8(type); if (type > 1) return w.done();
        w.u8(seasonId).u8(seconds).u8(choices.size()); for (Choice c : choices) w.u8(c.animal).u8(c.biome).u8(0).u8(0).u8(0).u8(0); return w.done();
    }
    // ---- 1v1 / banner / interface (see docs/PROTOCOL-2020.md) ----
    public record Reply1v1(String action, int reqId) {}
    public static Reply1v1 decode1v1Reply(byte[] m) { int a = m.length > 1 ? m[1] : 0; return new Reply1v1(a == 1 ? "accept" : a == 2 ? "ignore" : "reject", m.length > 2 ? m[2] & 255 : 0); }
    public static byte[] encodeSpectateMode(boolean on) { return new byte[] { 56, (byte) (on ? 1 : 0) }; }
    public static byte[] encodeBanner(int size, String text) { return new Writer().u8(58).u8(size).string(text).done(); }
    public static byte[] encodePlayerInterfaceClose(int type) { return new byte[]{59, (byte) type}; }
    public static byte[] encodePlayerInterface(int type, int seconds, int[] values) { Writer w = new Writer().u8(59).u8(type).u8(seconds); for (int v : values) w.u8(v); return w.done(); }
}
