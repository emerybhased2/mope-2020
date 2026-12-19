import { Store } from "./store.js";
import { Accounts } from "./accounts.js";
import { Shop, loadCatalog } from "./shop.js";
import { createHttpServer } from "./http.js";

const port = Number(process.env.PORT ?? 7600);
const file = process.env.ACCOUNT_DB ?? "./data/accounts.json";
const secret = process.env.INTERNAL_SECRET ?? "";
if (!secret) console.warn("INTERNAL_SECRET unset: /internal/* endpoints (game-server verify/record) are disabled");
const store = new Store(file);
await store.load();
setInterval(() => store.purgeExpired(Date.now()).catch(console.error), 3600_000).unref();
const origins = (process.env.ALLOWED_ORIGINS ?? "http://localhost:8080,http://127.0.0.1:8080").split(",");
createHttpServer(new Accounts(store, Date.now, new Shop(loadCatalog(), Date.now, process.env.INFINITE_CURRENCY !== "0")), { internalSecret: secret, adminSecret: process.env.ADMIN_SECRET ?? "", allowedOrigins: origins })
  .listen(port, () => console.log(`account server on :${port}, ${store.count()} accounts, db=${file}`));
