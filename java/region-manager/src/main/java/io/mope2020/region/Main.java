package io.mope2020.region;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.*;

/** Region manager entry. Args/env: regions config path (arg or REGIONS_CONFIG), ADMIN_SECRET, MASTER_SECRET, SANDBOX_SECRET, PORT (7530), BIND (127.0.0.1). serverEntry is the game-server jar. */
public final class Main {
    private static String env(String k, String d) { String v = System.getenv(k); return v == null || v.isEmpty() ? d : v; }
    public static void main(String[] a) throws Exception {
        String file = a.length > 0 ? a[0] : env("REGIONS_CONFIG", "regions.json");
        Config.Manager cfg = Config.parse(new ObjectMapper().readTree(Files.readAllBytes(Path.of(file))));
        String admin = env("ADMIN_SECRET", ""), master = env("MASTER_SECRET", ""); if (admin.isEmpty()) System.out.println("ADMIN_SECRET unset: the admin API rejects everything");
        Manager m = new Manager(cfg, Deps.real(cfg, admin), master, env("SANDBOX_SECRET", "")); m.startAll();
        int port = Integer.parseInt(env("PORT", "7530")); new AdminHttp(m, admin).listen(port, env("BIND", "127.0.0.1")); System.out.println("region manager: " + m.instances.size() + " instances, admin API :" + port);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> { try { m.stopAll(); } catch (Exception e) { } }));
        Thread.currentThread().join();
    }
}
