package io.mope2020.world;

import io.mope2020.world.Shapes.*;
import java.io.ByteArrayOutputStream;
import java.util.List;

/** Port of world-generation/src/mapinfo.ts: the map block appended to the spawn result (2018 client layout). */
public final class MapInfo {
    private MapInfo() {}
    public static byte[] encode(World w) {
        final int W = w.config().width(), H = w.config().height();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        BiomeRect arctic = w.biome(Biome.ARCTIC), ocean = w.biome(Biome.OCEAN);
        u16(out, ocean.w()); u16(out, arctic.w()); u16(out, arctic.h());
        u16(out, w.rivers().size());
        for (River r : w.rivers()) { u16(out, r.w()); u16(out, r.h()); u16(out, r.x()); u16(out, r.y()); }
        u16(out, 0);                                       // lava: none in the 2020 roster scope
        circles(out, w.lakes(), W, H); circles(out, w.mud(), W, H);
        circles(out, List.of(), W, H); circles(out, List.of(), W, H); circles(out, List.of(), W, H);
        u16(out, 0); u16(out, 0);
        return out.toByteArray();
    }
    /** JS Math.round (half up) clamped like the TypeScript helpers. */
    private static long clamp(double v, long hi) { return Math.max(0, Math.min(hi, (long) Math.floor(v + 0.5))); }
    private static void u8(ByteArrayOutputStream o, double v) { o.write((int) clamp(v, 255)); }
    private static void u16(ByteArrayOutputStream o, double v) { long x = clamp(v, 65535); o.write((int) (x >> 8)); o.write((int) (x & 255)); }
    private static void circles(ByteArrayOutputStream o, List<Circle> cs, int W, int H) {
        u16(o, cs.size());
        for (Circle c : cs) { u8(o, c.x() * 200 / W); u8(o, c.y() * 200 / H); u8(o, c.r() / 5); }
    }
}
