package io.mope2020.server;

import java.util.*;

/**
 * World-sync encoders for the 2018 baseline client (port of server/src/wire.ts). Layouts were read from the client's world update,
 * object readers and the opcode 8/10/14/18/24 handlers; BitGroup = bit 0 of each byte "more bytes follow", bits 1..7 flags.
 */
public final class Wire {
    private Wire() {}
    public static final int OT_LAND = 1, OT_ANIMAL = 2, OT_HILL = 3, OT_WATER_SPOT = 4, OT_MUD = 7, OT_LAKE = 10, OT_OCEAN = 12, OT_DESERT = 70, OT_ARCTIC = 16, OT_BEACH = 33, OT_RIVER = 40, OT_BERRY = 20, OT_MUSHROOM = 22, OT_RED_MUSHROOM = 24;
    /** food key -> client object type (2018 sprite-confirmed ids; 71-80 are project-defined and drawn by MopeFoods in the client patch). */
    public static final Map<String, Integer> FOOD_OTYPE = foodOtype();
    private static Map<String, Integer> foodOtype() {
        Map<String, Integer> m = new LinkedHashMap<>();
        String[] k = { "berry", "arctic_berry", "brown_mushroom", "red_mushroom", "lilypad", "banana", "coconut", "raspberry", "pear", "seaweed", "starfish", "kelp", "clam", "conch", "arctic_nut", "carrot", "cloudberry",
            "date", "orange", "cactus_pear", "melon", "melon_slice", "aloevera", "aloevera_leaf", "cactus", "plankton", "mushroom_bush" };
        int[] v = { 20, 21, 22, 24, 23, 29, 30, 31, 32, 35, 36, 37, 38, 39, 48, 49, 60, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80 };
        for (int i = 0; i < k.length; i++) m.put(k[i], v[i]);
        return Collections.unmodifiableMap(m);
    }

    public static final class BitGroup {
        private final List<Boolean> bits = new ArrayList<>();
        public BitGroup bool(boolean v) { bits.add(v); return this; }
        public BitGroup integer(int v, int n) { for (int i = 0; i < n; i++) bits.add(((v >> i) & 1) == 1); return this; }
        public int[] bytes() {
            int n = Math.max(1, (int) Math.ceil(bits.size() / 7.0)); int[] out = new int[n];
            for (int b = 0; b < n; b++) { int v = b < n - 1 ? 1 : 0; for (int i = 0; i < 7; i++) { int ix = b * 7 + i; if (ix < bits.size() && bits.get(ix)) v |= 1 << (i + 1); } out[b] = v; }
            return out;
        }
        public void write(Writer w) { w.bytes(bytes()); }
    }
    public record BitGroupRead(List<Boolean> bits, int next) {}
    public static BitGroupRead readBitGroup(byte[] buf, int at) {
        List<Boolean> bits = new ArrayList<>(); int i = at; boolean more = true;
        while (more) { int v = buf[i++] & 255; for (int k = 1; k < 8; k++) bits.add(((v >> k) & 1) == 1); more = (v & 1) == 1; }
        return new BitGroupRead(bits, i);
    }

    public record Rect(double w, double h) {}
    public record AnimalNew(int type, String name) {}
    public record NewObj(long id, int otype, double x, double y, double rad, int biome, Rect rect, AnimalNew animal, int riverSpec) {
        public NewObj(long id, int otype, double x, double y, double rad) { this(id, otype, x, y, rad, 0, null, null, 0); }
    }
    public static final List<String> ANIMAL_FLAGS = List.of("lowWat", "underWater", "invincible", "usingAbility", "tailBitten", "stunned", "iceSliding", "frozen", "onFire", "healing", "poison", "constricted", "webStuck", "stealth", "bleeding", "flying", "isGrabbed", "inClaws", "stunk", "cold", "inWater", "inLava", "canClimbHill", "isDevMode");
    public record AnimalUpd(String name, double angleDeg, int biome, Set<String> flags, int type) {}
    /** hpPct < 0 means "not sent". */
    public record UpdObj(long id, double x, double y, double rad, int hpPct, boolean hurt, AnimalUpd animal) {}
    private static final Set<Integer> DUCK_TYPES = Set.of(58, 59);

    public static void writeNewObj(Writer w, NewObj o) {
        w.u8(o.otype()).u32(o.id()).u16(o.rad() * 4).u16(o.x() * 4).u16(o.y() * 4);
        new BitGroup().bool(false).bool(o.rect() != null).integer(o.biome(), 2).write(w);
        if (o.otype() == OT_ANIMAL) w.u8(o.animal().type()).string(o.animal().name());
        if (o.rect() != null) w.u16(o.rect().w()).u16(o.rect().h());
        if (o.otype() == OT_RIVER) w.u8(o.riverSpec());
        if (o.otype() == 56 || o.otype() == 57) w.u8(0);
        w.u8(0);
        if (o.otype() == 64 || o.otype() == 21) w.u8(0).u8(0);
    }
    public static void writeUpdObj(Writer w, UpdObj o) {
        w.u16(o.x() * 4).u16(o.y() * 4).u16(o.rad() * 10);
        new BitGroup().bool(o.hpPct() >= 0).bool(o.hurt()).write(w); if (o.hpPct() >= 0) w.u8(o.hpPct());
        if (o.animal() != null) {
            AnimalUpd a = o.animal(); BitGroup g = new BitGroup().integer(a.biome(), 3);
            for (String f : ANIMAL_FLAGS) g.bool(a.flags().contains(f));
            if (DUCK_TYPES.contains(a.type())) g.bool(false);
            double ang = ((((a.angleDeg() + 90) % 360) + 360) % 360) / 2;
            w.string(a.name()).u8(0).u8(Math.floor(ang + 0.5)); g.write(w);
        }
    }
    public record AbilityHud(boolean possible, boolean usable, boolean recharging, boolean active) {}
    public record Hud(int waterPct, double xp, int xpPct, List<AbilityHud> abilities) {}
    public record Removed(long id, long killerId) {}
    public record WorldUpdate(double camX, double camY, double zoom, Hud hud, List<NewObj> added, List<UpdObj> updated, List<Removed> removed) {}

    public static byte[] encodeWorldUpdate(WorldUpdate u) {
        Writer w = new Writer().u8(4).u16(u.camX() * 4).u16(u.camY() * 4).u16(u.zoom() * 1000);
        AbilityHud a1 = null, a2 = null; if (u.hud() != null && u.hud().abilities() != null) { var ab = u.hud().abilities(); if (ab.size() > 0) a1 = ab.get(0); if (ab.size() > 1) a2 = ab.get(1); }
        int hb = u.hud() == null ? 1 : ((a1 != null && a1.possible() ? 2 | (a1.usable() ? 16 : 0) | (a1.recharging() ? 32 : 0) | (a1.active() ? 64 : 0) : 0) | (a2 != null && a2.possible() ? 4 : 0));
        w.u8(hb);
        if (u.hud() != null) {
            if (a1 != null && a1.possible()) w.u8(0);
            if (a2 != null && a2.possible()) w.u8((a2.usable() ? 1 : 0) | (a2.recharging() ? 2 : 0) | (a2.active() ? 4 : 0));
            w.u8(u.hud().waterPct()).u32(u.hud().xp()).u8(u.hud().xpPct());
        }
        w.u16(u.added().size()); for (NewObj o : u.added()) writeNewObj(w, o);
        w.u16(u.updated().size()); for (UpdObj o : u.updated()) { w.u32(o.id()); writeUpdObj(w, o); }
        w.u16(u.removed().size()); for (Removed r : u.removed()) { w.u32(r.id()); if (r.killerId() != 0) w.u8(1).u32(r.killerId()); else w.u8(0); }
        return w.done();
    }
    public static byte[] encodeAnimalChanged(int type, boolean downgraded, long ownId, long nextXp, List<Integer> predators, List<Integer> prey, List<Integer> tailBitable, List<Integer> edibleObjects) {
        Writer w = new Writer().u8(18).u8(type).u8(downgraded ? 1 : 0).u32(ownId).u32(nextXp);
        for (List<Integer> l : List.of(predators, prey, tailBitable, edibleObjects)) { w.u8(l.size()); for (int t : l) w.u8(t); }
        return w.done();
    }
    public static byte[] encodeDeath(int reason, long keptXp) { return new Writer().u8(14).u8(reason).u32(keptXp).done(); }
    public static byte[] encodePlayerCount(int n) { return new Writer().u8(10).u16(n).done(); }
    public record Row(int rank, String name, long score) {}
    public static byte[] encodeLeaderboard(int ownRank, List<Row> rows) {
        Writer w = new Writer().u8(8).u16(ownRank).u8(rows.size()); for (Row r : rows) w.u16(r.rank()).string(r.name()).u32(r.score()); return w.done();
    }
    public record Choice(int animal, int variant) {}
    public static byte[] encodeUpgradeMenu(int mode, int timeoutSec, List<Choice> choices) {
        Writer w = new Writer().u8(24).u8(mode); if (mode == 5) return w.done();
        w.u8(timeoutSec).u8(choices.size()); for (Choice c : choices) w.u8(c.animal()).u8(c.variant()); return w.done();
    }
    public static byte[] encodeSkin(long id, String item) { return new Writer().u8(26).u32(id).string(item).done(); }
    public static byte[] encodeRecharge(int slot, double ms) { return new Writer().u8(25).u8(slot != 0 ? 1 : 0).u8(Math.min(255, Math.floor(ms / 100 + 0.5))).done(); }
    public static byte[] encodeChat(long id, String text) { return new Writer().u8(19).u32(id).string(text).done(); }
}
