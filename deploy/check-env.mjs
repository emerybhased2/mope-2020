// Fails fast on unsafe production configuration. usage: node deploy/check-env.mjs <service>
const svc = process.argv[2], e = process.env, need = {
  master: ["MASTER_SECRET", "ADMIN_SECRET"], account: ["INTERNAL_SECRET", "ADMIN_SECRET", "ALLOWED_ORIGINS"], regions: ["MASTER_SECRET", "ADMIN_SECRET", "SANDBOX_SECRET"],
  dashboard: ["DASHBOARD_PASSWORD"], all: ["MASTER_SECRET", "ADMIN_SECRET", "INTERNAL_SECRET", "SANDBOX_SECRET", "ALLOWED_ORIGINS"], game: [], game2020: [], web: [] }[svc];
if (!need) { console.error(`unknown service '${svc}' (all|web|master|account|regions|dashboard|game|game2020)`); process.exit(2); }
const bad = [], weak = v => !v || v.length < 16 || /^(changeme|secret|password|admin)/i.test(v);
for (const k of need) { const v = e[k] ?? ""; if (k === "ALLOWED_ORIGINS") { if (!v || v === "*") bad.push(`${k} must list explicit origins`); } else if (weak(v)) bad.push(`${k} missing or weak (need >=16 chars, not a default)`); }
if (svc === "dashboard" && e.COOKIE_SECURE !== "1" && e.ALLOW_INSECURE_COOKIE !== "1") bad.push("COOKIE_SECURE=1 required behind TLS (set ALLOW_INSECURE_COOKIE=1 only for local testing)");
if (bad.length && e.SKIP_ENV_CHECK !== "1") { console.error("refusing to start:\n - " + bad.join("\n - ")); process.exit(1); }
