package io.mope2020.modern;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Schema-driven encoder/decoder for the modern client's bit-packed structs (port of modern-protocol/src/codec.ts).
 * Values: uint -> Long, bool -> Boolean, string -> String, f32 -> Double, list -> List, struct -> Map; an absent optional is null/missing.
 */
public final class Codec {
    private Codec() {}

    public static byte[] encode(Schema s, Map<String, Object> obj) { BitWriter w = new BitWriter(); writeBody(w, s, obj); return w.bytes(); }
    public static Map<String, Object> decode(Schema s, byte[] b) { return readBody(new BitReader(b), s); }
    public static void writeBody(BitWriter w, Schema s, Map<String, Object> obj) { for (Field f : s.fields()) write(w, f, obj.get(f.name()), obj); }
    public static Map<String, Object> readBody(BitReader r, Schema s) {
        Map<String, Object> o = new LinkedHashMap<>();
        for (Field f : s.fields()) { Object v = read(r, f, o); if (v != null) o.put(f.name(), v); }
        return o;
    }

    private static boolean truthy(Object v) { return v != null && !Boolean.FALSE.equals(v) && !(v instanceof Number n && n.doubleValue() == 0) && !"".equals(v); }
    private static double num(Object v) { return v == null ? 0 : ((Number) v).doubleValue(); }

    @SuppressWarnings("unchecked")
    private static void write(BitWriter w, Field f, Object v, Map<String, Object> ctx) {
        switch (f.kind()) {
            case UINT -> {
                double n = num(v);
                if (!(n >= 0 && n < Math.pow(2, f.bits())) || n != Math.floor(n)) throw new IllegalArgumentException(f.name() + ": " + v + " does not fit u" + f.bits());
                long mask = f.bits() >= 63 ? -1L : (1L << f.bits()) - 1;
                w.bits((((long) n) ^ f.xor()) & mask, f.bits());
            }
            case BOOL -> w.bits(truthy(v) ? 1 : 0, 1);
            case STRING -> w.str(v == null ? "" : String.valueOf(v));
            case F32 -> w.f32((float) num(v));
            case LIST -> { List<Object> a = v == null ? List.of() : (List<Object>) v; w.u16(a.size()); for (Object x : a) write(w, f.of(), x, ctx); }
            case OPT -> { w.bits(v == null ? 0 : 1, 1); if (v != null) write(w, f.of(), v, ctx); }
            case WHEN -> { if (truthy(ctx.get(f.flag()))) write(w, f.of(), v, ctx); }
            case STRUCT -> { Map<String, Object> o = v == null ? Map.of() : (Map<String, Object>) v; for (Field g : f.fields()) write(w, g, o.get(g.name()), o); }
        }
    }
    private static Object read(BitReader r, Field f, Map<String, Object> ctx) {
        switch (f.kind()) {
            case UINT: return (r.bits(f.bits()) ^ f.xor()) & 0xffffffffL;
            case BOOL: return r.bits(1) == 1;
            case STRING: return r.str();
            case F32: return (double) r.f32();
            case LIST: { int n = r.u16(); List<Object> a = new ArrayList<>(); for (int k = 0; k < n; k++) a.add(read(r, f.of(), ctx)); return a; }
            case OPT: return r.bits(1) == 1 ? read(r, f.of(), ctx) : null;
            case WHEN: return truthy(ctx.get(f.flag())) ? read(r, f.of(), ctx) : null;
            default: { Map<String, Object> o = new LinkedHashMap<>(); for (Field g : f.fields()) { Object x = read(r, g, o); if (x != null) o.put(g.name(), x); } return o; }
        }
    }
}
