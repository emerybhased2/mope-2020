package io.mope2020.server;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Big-endian reader for client->server packets; throws on truncated input (port of protocol.ts Reader). */
public final class Reader {
    private final byte[] buf; private int i = 0;
    public Reader(byte[] buf) { this.buf = buf; }
    public int left() { return buf.length - i; }
    private void need(int n) { if (left() < n) throw new IllegalArgumentException("truncated packet"); }
    public int u8() { need(1); return buf[i++] & 255; }
    public int u16() { need(2); int v = ((buf[i] & 255) << 8) | (buf[i + 1] & 255); i += 2; return v; }
    public int i16() { int v = u16(); return v > 32767 ? v - 65536 : v; }
    /** client->server strings: u16 length N then N bytes (no terminator). */
    public String string(int max) { int n = u16(); if (n > max) throw new IllegalArgumentException("string too long"); need(n); String s = new String(Arrays.copyOfRange(buf, i, i + n), StandardCharsets.UTF_8); i += n; return s; }
    public String string() { return string(64); }
}
