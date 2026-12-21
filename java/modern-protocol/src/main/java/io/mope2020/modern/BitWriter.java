package io.mope2020.modern;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Port of BitWriter: LSB-first bit fields interleaved with byte-aligned little-endian scalars. */
public final class BitWriter {
    private byte[] buf = new byte[256];
    private int r = 0, i = 0, a = 0;
    private void ensure(int n) { if (r + n > buf.length) buf = Arrays.copyOf(buf, Math.max(buf.length * 2, r + n)); }
    public void bits(long v, int w) {
        for (int n = 0; n < w; ) {
            if (a == 0) { ensure(1); i = r++; buf[i] = 0; }
            int o = Math.min(w - n, 8 - a);
            buf[i] |= (byte) (((v >>> n) & ((1 << o) - 1)) << a);
            n += o; a = (a + o) & 7;
        }
    }
    public void u8(int v) { ensure(1); buf[r++] = (byte) v; }
    public void u16(int v) { ensure(2); buf[r++] = (byte) v; buf[r++] = (byte) (v >> 8); }
    public void u32(long v) { ensure(4); for (int k = 0; k < 4; k++) buf[r++] = (byte) (v >>> (8 * k)); }
    public void f32(float v) { u32(Integer.toUnsignedLong(Float.floatToRawIntBits(v))); }
    public void str(String s) { byte[] b = s.getBytes(StandardCharsets.UTF_8); if (b.length > 65535) throw new IllegalArgumentException("string too long"); u16(b.length); ensure(b.length); System.arraycopy(b, 0, buf, r, b.length); r += b.length; }
    public byte[] bytes() { return Arrays.copyOf(buf, r); }
}
