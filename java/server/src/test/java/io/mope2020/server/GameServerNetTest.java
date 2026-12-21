package io.mope2020.server;

import static org.junit.jupiter.api.Assertions.*;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.util.List;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;

/** End-to-end over a real WebSocket: handshake, ping, spectate, play, move, garbage input, capacity limit, chat. */
class GameServerNetTest {
    static final class Client implements WebSocket.Listener {
        final CopyOnWriteArrayList<byte[]> msgs = new CopyOnWriteArrayList<>(); WebSocket ws; private final java.io.ByteArrayOutputStream part = new java.io.ByteArrayOutputStream();
        @Override public CompletionStage<?> onBinary(WebSocket w, ByteBuffer d, boolean last) { byte[] b = new byte[d.remaining()]; d.get(b); part.write(b, 0, b.length); if (last) { msgs.add(part.toByteArray()); part.reset(); } w.request(1); return null; }
        @Override public void onOpen(WebSocket w) { w.request(1); }
        void send(int... b) { byte[] a = new byte[b.length]; for (int i = 0; i < b.length; i++) a[i] = (byte) b[i]; ws.sendBinary(ByteBuffer.wrap(a), true); }
        void sendBytes(byte[] a) { ws.sendBinary(ByteBuffer.wrap(a), true); }
        int find(int op, int from) { for (int i = from; i < msgs.size(); i++) if ((msgs.get(i)[0] & 255) == op) return i; return -1; }
    }
    static Client connect(int port) throws Exception { Client c = new Client(); c.ws = HttpClient.newHttpClient().newWebSocketBuilder().buildAsync(URI.create("ws://127.0.0.1:" + port + "/"), c).get(5, TimeUnit.SECONDS); return c; }
    static void until(BooleanSupplier p) throws Exception { long end = System.currentTimeMillis() + 5000; while (!p.getAsBoolean()) { if (System.currentTimeMillis() > end) fail("timeout"); Thread.sleep(10); } }
    static byte[] spawn(String name, int flag) { byte[] n = name.getBytes(); byte[] b = new byte[1 + 2 + n.length + 4 + 1]; b[0] = 2; b[1] = (byte) (n.length >> 8); b[2] = (byte) n.length; System.arraycopy(n, 0, b, 3, n.length); int o = 3 + n.length; b[o] = 5; b[o + 1] = 0; b[o + 2] = 2; b[o + 3] = (byte) 208; b[o + 4] = (byte) flag; return b; }

    @Test void greetingPingSpectatePlayMoveGarbage() throws Exception {
        GameServer.Options o = new GameServer.Options(); o.port = 0; o.host = "127.0.0.1"; o.seed = 3; GameServer s = new GameServer(o); s.start();
        try {
            Client c = connect(s.port()); until(() -> c.find(1, 0) >= 0);
            byte[] info = c.msgs.get(c.find(1, 0)); assertEquals(1, ((info[1] & 255) << 8) | (info[2] & 255)); assertEquals(209, ((info[3] & 255) << 8) | (info[4] & 255));
            c.send(255); until(() -> c.find(255, 0) >= 0);
            c.sendBytes(spawn("", 1)); until(() -> c.find(2, 0) >= 0); byte[] spec = c.msgs.get(c.find(2, 0)); assertArrayEquals(new byte[] { 2, 1, 2 }, java.util.Arrays.copyOf(spec, 3));
            int specIdx = c.find(2, 0);
            c.sendBytes(spawn("Mope", 0)); until(() -> c.find(2, specIdx + 1) >= 0); byte[] r = c.msgs.get(c.find(2, specIdx + 1)); assertArrayEquals(new byte[] { 2, 1, 1 }, java.util.Arrays.copyOf(r, 3));
            assertEquals(14000, ((r[3] & 255) << 8) | (r[4] & 255)); assertEquals(12000, ((r[5] & 255) << 8) | (r[6] & 255)); assertTrue(r.length > 50, "map block appended");
            Entity me = s.game.players.values().iterator().next(); double x0 = me.x;
            c.send(5, 0x23, 0x28, 0x0f, 0xa0, 0, 0); until(() -> me.x != x0);
            until(() -> c.find(4, 0) >= 0);                                            // world updates flow
            c.send(99, 1, 2, 3); c.send(2, 0xff); c.send(5); until(() -> s.stats.badPackets >= 2);
            c.send(19, 0, 5, 'h', 'e', 'l', 'l', 'o'); until(() -> c.find(19, 0) >= 0);   // chat echoed to the sender (within view of itself)
            c.ws.sendClose(1000, "bye").get(); until(() -> s.game.players.isEmpty());
        } finally { s.stop(); }
    }
    @Test void capacityLimitRejects() throws Exception {
        GameServer.Options o = new GameServer.Options(); o.port = 0; o.host = "127.0.0.1"; o.maxPlayers = 1; GameServer s = new GameServer(o); s.start();
        try {
            Client a = connect(s.port()); until(() -> a.find(1, 0) >= 0);
            Client b = connect(s.port()); until(() -> b.find(2, 0) >= 0); assertArrayEquals(new byte[] { 2, 0 }, java.util.Arrays.copyOf(b.msgs.get(b.find(2, 0)), 2));
        } finally { s.stop(); }
    }
    @Test void rateLimitClosesFloodingClient() throws Exception {
        GameServer.Options o = new GameServer.Options(); o.port = 0; o.host = "127.0.0.1"; o.maxPacketsPerSecond = 20; GameServer s = new GameServer(o); s.start();
        try { Client a = connect(s.port()); until(() -> a.find(1, 0) >= 0); for (int i = 0; i < 100; i++) a.send(255); until(() -> s.stats.rateLimited >= 1); }
        finally { s.stop(); }
    }
}
