package io.mope2020.server;

import java.util.Map;
import java.util.concurrent.*;

/** Game server entry point (port of server/src/main.ts); configured through the same environment variables. */
public final class Main {
    private Main() {}
    private static String env(Map<String, String> e, String k, String d) { String v = e.get(k); return v == null || v.isEmpty() ? d : v; }
    public static void main(String[] args) throws Exception {
        Map<String, String> env = System.getenv();
        int port = Integer.parseInt(env(env, "PORT", "7020")); long seed = Long.parseLong(env(env, "SEED", "1"));
        Game.GameMode mode = "sandbox".equals(env.get("MODE")) ? Game.GameMode.SANDBOX : Game.GameMode.NORMAL;
        GameServer.Options o = new GameServer.Options(); o.port = port; o.seed = seed; o.mode = mode; o.log = System.out::println;
        if (env.get("ACCOUNT_URL") != null && !env.get("ACCOUNT_URL").isEmpty()) o.accounts = new AccountLink(env.get("ACCOUNT_URL"), env(env, "INTERNAL_SECRET", ""));
        if (env.get("MAX_PLAYERS") != null) o.maxPlayers = Integer.parseInt(env.get("MAX_PLAYERS"));
        if (env.get("NET_EVERY") != null) o.netEvery = Integer.parseInt(env.get("NET_EVERY"));
        GameServer s = new GameServer(o); s.start();
        if (mode == Game.GameMode.SANDBOX) {
            int cp = Integer.parseInt(env(env, "CONTROL_PORT", String.valueOf(port + 100))); String secret = env(env, "SANDBOX_SECRET", "");
            Control c = new Control(s, secret, env(env, "SANDBOX_DATA", "./sandbox-data")); c.listen(cp, env(env, "CONTROL_BIND", "127.0.0.1")); System.out.println("sandbox control API on :" + cp);
            if (secret.isEmpty()) System.out.println("SANDBOX_SECRET unset: control API rejects everything");
        }
        long metrics = Long.parseLong(env(env, "METRICS_INTERVAL", "0"));
        if (metrics > 0) {
            ScheduledExecutorService ses = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r); t.setDaemon(true); return t; });
            ses.scheduleAtFixedRate(() -> { synchronized (s.perf) { var f = s.perf; System.out.println("{\"metrics\":{\"players\":" + s.connectionCount() + ",\"ticks\":" + f.ticks + ",\"avgMs\":" + String.format("%.3f", f.totalMs / Math.max(1, f.ticks)) + ",\"maxMs\":" + String.format("%.2f", f.maxMs) + ",\"overruns\":" + f.overruns + "}}"); f.ticks = 0; f.totalMs = f.maxMs = f.stepMs = 0; f.overruns = 0; } }, metrics, metrics, TimeUnit.SECONDS);
        }
        System.out.println("mopeio-2020 game server on :" + s.port() + " (seed " + seed + ", " + (mode == Game.GameMode.SANDBOX ? "sandbox" : "normal") + ", 25 Hz) [Java]");
        Registration[] reg = new Registration[1];
        if (env.get("MASTER_URL") != null && !env.get("MASTER_URL").isEmpty())
            reg[0] = new Registration(new Registration.Opts(env.get("MASTER_URL"), env(env, "MASTER_SECRET", ""), env(env, "SERVER_ID", "local-1"), env(env, "SERVER_NAME", env(env, "SERVER_ID", "Local 1")), env(env, "SERVER_REGION", "USA-East"),
                env(env, "PUBLIC_HOST", "localhost"), s.port(), Integer.parseInt(env(env, "WSS_PORT", "7021")), Integer.parseInt(env(env, "MAX_PLAYERS", "100")), mode == Game.GameMode.SANDBOX ? "sandbox" : "normal", 5000), s::connectionCount, System.out::println);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> { try { if (reg[0] != null) reg[0].stop(); s.stop(); } catch (Exception ignored) {} }));
        Thread.currentThread().join();
    }
}
