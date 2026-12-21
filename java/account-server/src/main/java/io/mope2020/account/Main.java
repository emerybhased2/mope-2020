package io.mope2020.account;

import java.util.*;
import java.util.concurrent.*;

/** Account server entry. Env: PORT(7600) ACCOUNT_DB(./data/accounts.json) INTERNAL_SECRET ADMIN_SECRET ALLOWED_ORIGINS INFINITE_CURRENCY(0 disables). */
public final class Main {
    private static String env(String k, String d) { String v = System.getenv(k); return v == null ? d : v; }
    public static void main(String[] a) throws Exception {
        int port = Integer.parseInt(env("PORT", "7600")); String file = env("ACCOUNT_DB", "./data/accounts.json"), secret = env("INTERNAL_SECRET", "");
        if (secret.isEmpty()) System.out.println("INTERNAL_SECRET unset: /internal/* endpoints (game-server verify/record) are disabled");
        Store store = new Store(file); store.load(); var ses = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r); t.setDaemon(true); return t; }); ses.scheduleWithFixedDelay(() -> store.purgeExpired(System.currentTimeMillis()), 1, 1, TimeUnit.HOURS);
        List<String> origins = List.of(env("ALLOWED_ORIGINS", "http://localhost:8080,http://127.0.0.1:8080").split(","));
        Accounts acc = new Accounts(store, System::currentTimeMillis, new Shop(Shop.loadCatalog(), System::currentTimeMillis, !env("INFINITE_CURRENCY", "1").equals("0")));
        new Http(acc, new Http.Opts(secret, env("ADMIN_SECRET", ""), origins)).listen(port, "0.0.0.0"); System.out.println("account server on :" + port + ", " + store.count() + " accounts, db=" + file);
        Thread.currentThread().join();
    }
}
