package io.mope2020.account;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** scrypt (RFC 7914) so Java reads/writes the same `scrypt$N$salt$hash` strings as the Node account server. r=8, p=1 (Node defaults). */
public final class Scrypt {
    private Scrypt() {}
    private static final int R = 8, P = 1;
    private static final SecureRandom RNG = new SecureRandom();

    public static byte[] derive(byte[] pw, byte[] salt, int n, int dkLen) {
        try {
            byte[] b = pbkdf2One(pw, salt, P * 128 * R); int[] x = new int[32 * R];
            for (int i = 0; i < P; i++) { ByteBuffer.wrap(b, i * 128 * R, 128 * R).order(ByteOrder.LITTLE_ENDIAN).asIntBuffer().get(x); romix(x, n); ByteBuffer.wrap(b, i * 128 * R, 128 * R).order(ByteOrder.LITTLE_ENDIAN).asIntBuffer().put(x); }
            return pbkdf2One(pw, b, dkLen);
        } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
    private static byte[] pbkdf2One(byte[] pw, byte[] salt, int len) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(pw.length == 0 ? new byte[1] : pw, "HmacSHA256"));
        byte[] out = new byte[len]; int done = 0;
        for (int i = 1; done < len; i++) { mac.update(salt); mac.update(new byte[] { (byte) (i >>> 24), (byte) (i >>> 16), (byte) (i >>> 8), (byte) i }); byte[] t = mac.doFinal(); int c = Math.min(t.length, len - done); System.arraycopy(t, 0, out, done, c); done += c; }
        return out;
    }
    private static void romix(int[] x, int n) {
        int w = 32 * R; int[][] v = new int[n][]; int[] tmp = new int[w];
        for (int i = 0; i < n; i++) { v[i] = x.clone(); blockMix(x, tmp); }
        for (int i = 0; i < n; i++) { int j = x[(2 * R - 1) * 16] & (n - 1); int[] vj = v[j]; for (int k = 0; k < w; k++) x[k] ^= vj[k]; blockMix(x, tmp); }
    }
    private static void blockMix(int[] b, int[] y) {
        int[] xx = new int[16]; System.arraycopy(b, (2 * R - 1) * 16, xx, 0, 16);
        for (int i = 0; i < 2 * R; i++) { for (int k = 0; k < 16; k++) xx[k] ^= b[i * 16 + k]; salsa8(xx); System.arraycopy(xx, 0, y, ((i & 1) == 0 ? i / 2 : R + i / 2) * 16, 16); }
        System.arraycopy(y, 0, b, 0, 32 * R);
    }
    private static int rotl(int a, int b) { return (a << b) | (a >>> (32 - b)); }
    private static void salsa8(int[] b) {
        int[] x = b.clone();
        for (int i = 0; i < 8; i += 2) {
            x[4] ^= rotl(x[0] + x[12], 7); x[8] ^= rotl(x[4] + x[0], 9); x[12] ^= rotl(x[8] + x[4], 13); x[0] ^= rotl(x[12] + x[8], 18);
            x[9] ^= rotl(x[5] + x[1], 7); x[13] ^= rotl(x[9] + x[5], 9); x[1] ^= rotl(x[13] + x[9], 13); x[5] ^= rotl(x[1] + x[13], 18);
            x[14] ^= rotl(x[10] + x[6], 7); x[2] ^= rotl(x[14] + x[10], 9); x[6] ^= rotl(x[2] + x[14], 13); x[10] ^= rotl(x[6] + x[2], 18);
            x[3] ^= rotl(x[15] + x[11], 7); x[7] ^= rotl(x[3] + x[15], 9); x[11] ^= rotl(x[7] + x[3], 13); x[15] ^= rotl(x[11] + x[7], 18);
            x[1] ^= rotl(x[0] + x[3], 7); x[2] ^= rotl(x[1] + x[0], 9); x[3] ^= rotl(x[2] + x[1], 13); x[0] ^= rotl(x[3] + x[2], 18);
            x[6] ^= rotl(x[5] + x[4], 7); x[7] ^= rotl(x[6] + x[5], 9); x[4] ^= rotl(x[7] + x[6], 13); x[5] ^= rotl(x[4] + x[7], 18);
            x[11] ^= rotl(x[10] + x[9], 7); x[8] ^= rotl(x[11] + x[10], 9); x[9] ^= rotl(x[8] + x[11], 13); x[10] ^= rotl(x[9] + x[8], 18);
            x[12] ^= rotl(x[15] + x[14], 7); x[13] ^= rotl(x[12] + x[15], 9); x[14] ^= rotl(x[13] + x[12], 13); x[15] ^= rotl(x[14] + x[13], 18);
        }
        for (int i = 0; i < 16; i++) b[i] += x[i];
    }

    public static final int N = 16384;
    public static String hash(String pw) {
        byte[] salt = new byte[16]; RNG.nextBytes(salt); byte[] h = derive(pw.getBytes(java.nio.charset.StandardCharsets.UTF_8), salt, N, 32);
        return "scrypt$" + N + "$" + Base64.getEncoder().encodeToString(salt) + "$" + Base64.getEncoder().encodeToString(h);
    }
    public static boolean verify(String pw, String stored) {
        String[] p = stored.split("\\$"); if (p.length < 4 || !p[0].equals("scrypt")) return false;
        try { byte[] want = Base64.getDecoder().decode(p[3]); byte[] got = derive(pw.getBytes(java.nio.charset.StandardCharsets.UTF_8), Base64.getDecoder().decode(p[2]), Integer.parseInt(p[1]), want.length); return MessageDigest.isEqual(got, want); }
        catch (RuntimeException e) { return false; }
    }
}
