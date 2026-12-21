package io.mope2020.server;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/** Big-endian packet writer for the 2018 baseline client (port of server/src/protocol.ts Writer). */
public final class Writer {
    private final ByteArrayOutputStream b = new ByteArrayOutputStream();
    public Writer u8(long v) { b.write((int) (v & 255)); return this; }
    /** JS `v & 255` on a double truncates toward zero. */
    public Writer u8(double v) { b.write((int) (((long) v) & 255)); return this; }
    /** JS Math.round then clamp to 0..65535 (same as the TypeScript helper). */
    public Writer u16(double v) { long x = Math.max(0, Math.min(65535, (long) Math.floor(v + 0.5))); b.write((int) (x >> 8)); b.write((int) (x & 255)); return this; }
    public Writer u32(double v) { double f = Math.floor(v / 65536); u16(f); return u16(v % 65536); }
    public Writer bytes(byte[] a) { b.write(a, 0, a.length); return this; }
    public Writer bytes(int[] a) { for (int x : a) b.write(x & 255); return this; }
    /** u16 length + UTF-8 bytes + 0 terminator (the 2018 reader drops the last byte of the counted length). */
    public Writer string(String s) { byte[] u = s.getBytes(StandardCharsets.UTF_8); u16(u.length + 1); bytes(u); return u8(0); }
    public byte[] done() { return b.toByteArray(); }
}
