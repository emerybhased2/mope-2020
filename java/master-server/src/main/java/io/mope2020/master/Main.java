package io.mope2020.master;

import java.nio.ByteBuffer;
import java.util.*;
import java.util.concurrent.*;
import org.eclipse.jetty.server.*;
import org.eclipse.jetty.websocket.api.Callback;
import org.eclipse.jetty.websocket.api.Session.Listener;
import org.eclipse.jetty.websocket.server.WebSocketUpgradeHandler;

/** Master server entry: 2018 binary protocol over WebSocket + HTTP API. Env: MASTER_SECRET ADMIN_SECRET ALLOWED_ORIGINS PUBLIC_MASTER_HOST PORT_WS PORT_WSS PORT_HTTP. */
public final class Main {
    /** Starts the client-facing WebSocket on `port` (0 = ephemeral); returns the server. */
    public static Server startWs(Registry reg, int port, String host) throws Exception {
        Server server = new Server(); ServerConnector c = new ServerConnector(server); c.setPort(port); c.setHost(host); server.addConnector(c);
        server.setHandler(WebSocketUpgradeHandler.from(server, container -> { container.setMaxBinaryMessageSize(64); container.addMapping("/*", (req, resp, cb) -> new Conn(reg)); }));
        server.start(); return server;
    }
    public static final class Conn implements Listener.AutoDemanding {
        private final Registry reg; private org.eclipse.jetty.websocket.api.Session ws;
        Conn(Registry reg) { this.reg = reg; }
        @Override public void onWebSocketOpen(org.eclipse.jetty.websocket.api.Session s) { ws = s; s.setMaxBinaryMessageSize(64); }
        @Override public void onWebSocketBinary(ByteBuffer p, Callback cb) {
            if (p.remaining() == 1 && (p.get() & 255) == 200) { reg.sweep(); for (byte[] m : MasterReply.encode(reg)) ws.sendBinary(ByteBuffer.wrap(m), Callback.NOOP); }
        }
        @Override public void onWebSocketError(Throwable t) { if (ws != null) ws.disconnect(); }
    }
    private static String env(String k, String d) { String v = System.getenv(k); return v == null || v.isEmpty() ? d : v; }
    public static void main(String[] a) throws Exception {
        Registry reg = new Registry(); String secret = env("MASTER_SECRET", ""), admin = env("ADMIN_SECRET", "");
        if (secret.isEmpty()) System.out.println("MASTER_SECRET unset: game servers cannot register");
        int ws = Integer.parseInt(env("PORT_WS", "7500")), http = Integer.parseInt(env("PORT_HTTP", "7510"));
        Map<String, Object> cfg = new LinkedHashMap<>(); cfg.put("gamePort", 7020); cfg.put("gameWssPort", 7021); cfg.put("masterHost", env("PUBLIC_MASTER_HOST", "localhost")); cfg.put("masterPort", ws); cfg.put("masterWssPort", Integer.parseInt(env("PORT_WSS", "7501")));
        startWs(reg, ws, "0.0.0.0"); new MasterHttp(reg, new MasterHttp.Opts(secret, admin, List.of(env("ALLOWED_ORIGINS", "*").split(",")), cfg)).listen(http, "0.0.0.0");
        System.out.println("master: client ws :" + ws + ", http api :" + http);
        Executors.newSingleThreadScheduledExecutor().scheduleWithFixedDelay(reg::sweep, 5, 5, TimeUnit.SECONDS);
    }
}
