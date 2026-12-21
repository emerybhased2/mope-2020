package io.mope2020.server.p2020;

/** Entry point of the 2020-protocol game server (PORT default 8020, SEED, MAX_PLAYERS). */
public final class Main2020 {
    private Main2020() {}
    public static void main(String[] args) throws Exception {
        var env = System.getenv(); var o = new GameServer2020.Options();
        o.port = Integer.parseInt(env.getOrDefault("PORT", "8020")); o.seed = Long.parseLong(env.getOrDefault("SEED", "1")); o.log = System.out::println;
        if (env.get("NET_EVERY") != null) o.netEvery = Integer.parseInt(env.get("NET_EVERY"));
        if (env.get("MAX_PLAYERS") != null) o.maxPlayers = Integer.parseInt(env.get("MAX_PLAYERS"));
        var s = new GameServer2020(o); s.start(); System.out.println("2020-protocol game server on :" + s.port() + " [Java]");
        Thread.currentThread().join();
    }
}
