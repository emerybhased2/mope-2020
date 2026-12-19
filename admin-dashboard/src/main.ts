import path from "node:path"; import { createDashboard, type Backend } from "./server.js";
const e = process.env, be = (u?: string, s?: string): Backend | undefined => (u ? { url: u, secret: s ?? "" } : undefined);
if (!e.DASHBOARD_PASSWORD || e.DASHBOARD_PASSWORD.length < 12) { console.error("DASHBOARD_PASSWORD (min 12 chars) is required"); process.exit(1); }
const srv = createDashboard({
  user: e.DASHBOARD_USER ?? "admin", password: e.DASHBOARD_PASSWORD, master: be(e.MASTER_URL, e.MASTER_ADMIN_SECRET), region: be(e.REGION_URL, e.REGION_ADMIN_SECRET), accounts: be(e.ACCOUNT_URL, e.ACCOUNT_ADMIN_SECRET),
  sandboxHost: e.SANDBOX_HOST ?? "127.0.0.1", sandboxSecret: e.SANDBOX_SECRET ?? "", secureCookie: e.COOKIE_SECURE === "1", publicDir: path.resolve(new URL("../../public", import.meta.url).pathname),
});
const port = Number(e.PORT ?? 7700); srv.listen(port, e.BIND ?? "127.0.0.1", () => console.log(`admin dashboard on :${port}`));
