package io.mope2020.modern;

import java.nio.charset.StandardCharsets;

public final class BitReader {
    private final byte[] buf; private int r, i = 0, a = 0;
    public BitReader(byte[] buf, int start) { this.buf = buf; this.r = start; }
    public BitReader(byte[] buf) { this(buf, 0); }
    public long bits(int w) {
        long v = 0;
        for (int n = 0; n < w; ) {
            if (a == 0) i = r++;
            int o = Math.min(w - n, 8 - a);
            if (i >= buf.length) throw new IndexOutOfBoundsException("read out of bounds");
            v |= (long) (((buf[i] & 0xff) >> a) & ((1 << o) - 1)) << n;
            n += o; a = (a + o) & 7;
        }
        return v;
    }
    public int u16() { if (r + 2 > buf.length) throw new IndexOutOfBoundsException("read out of bounds"); int v = (buf[r] & 0xff) | ((buf[r + 1] & 0xff) << 8); r += 2; return v; }
    public float f32() { if (r + 4 > buf.length) throw new IndexOutOfBoundsException("read out of bounds"); int v = 0; for (int k = 0; k < 4; k++) v |= (buf[r + k] & 0xff) << (8 * k); r += 4; return Float.intBitsToFloat(v); }
    public String str() { int n = u16(); if (r + n > buf.length) throw new IndexOutOfBoundsException("read out of bounds"); String s = new String(buf, r, n, StandardCharsets.UTF_8); r += n; return s; }
}
