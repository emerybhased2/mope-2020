package io.mope2020.dashboard;

import io.mope2020.common.Repo;
import java.nio.file.Path;

/** Admin dashboard entry. Env: DASHBOARD_PASSWORD (min 12), DASHBOARD_USER, MASTER_URL/MASTER_ADMIN_SECRET, REGION_URL/REGION_ADMIN_SECRET, ACCOUNT_URL/ACCOUNT_ADMIN_SECRET, SANDBOX_HOST, SANDBOX_SECRET, COOKIE_SECURE, PORT(7700), BIND(127.0.0.1). */
public final class Main {
    private static String env(String k) { return System.getenv(k); }
    private static String env(String k, String d) { String v = System.getenv(k); return v == null ? d : v; }
    private static Dashboard.Backend be(String u, String s) { return u == null || u.isEmpty() ? null : new Dashboard.Backend(u, s == null ? "" : s); }
    public static void main(String[] a) throws Exception {
        String pw = env("DASHBOARD_PASSWORD"); if (pw == null || pw.length() < 12) { System.err.println("DASHBOARD_PASSWORD (min 12 chars) is required"); System.exit(1); }
        var o = new Dashboard.Opts(); o.user = env("DASHBOARD_USER", "admin"); o.password = pw; o.master = be(env("MASTER_URL"), env("MASTER_ADMIN_SECRET")); o.region = be(env("REGION_URL"), env("REGION_ADMIN_SECRET")); o.accounts = be(env("ACCOUNT_URL"), env("ACCOUNT_ADMIN_SECRET"));
        o.sandboxHost = env("SANDBOX_HOST", "127.0.0.1"); o.sandboxSecret = env("SANDBOX_SECRET", ""); o.secureCookie = "1".equals(env("COOKIE_SECURE")); o.publicDir = Path.of(env("DASHBOARD_PUBLIC", Repo.ROOT.resolve("admin-dashboard/public").toString()));
        int port = Integer.parseInt(env("PORT", "7700")); new Dashboard(o).listen(port, env("BIND", "127.0.0.1")); System.out.println("admin dashboard on :" + port); Thread.currentThread().join();
    }
}
