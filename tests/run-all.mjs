// Single entry point for every test. usage: node tests/run-all.mjs [unit|integration|all]   (build first: npm run build)
import { spawnSync } from "node:child_process"; import path from "node:path"; import fs from "node:fs";
const repo = path.resolve(new URL("..", import.meta.url).pathname), which = process.argv[2] ?? "all";
const unit = ["server", "master-server", "region-manager", "account-server", "admin-dashboard"].map(d => ({ name: `unit:${d}`, cmd: "npm", args: ["test", "--silent"], cwd: path.join(repo, d) }));
const integ = ["client-boot", "client-2020-firstlight", "client-2020-live", "client-2020-evolve", "client-upgrade-mobile", "client-2020-upgrade-menu", "client-2020-chat", "client-2020-desert", "client-2020-1v1", "client-2020-dragon", "client-2020-ai", "client-vs-server", "client-account", "client-desert-chat", "client-store", "master-integration", "region-integration", "sandbox-integration", "account-link-integration", "dashboard-integration", "deploy-smoke", "deploy-all", "load-test", "load-test-2020"]
  .filter(n => fs.existsSync(path.join(repo, "tests", n + ".mjs"))).map(n => ({ name: `integration:${n}`, cmd: "node", args: [path.join(repo, "tests", n + ".mjs"), ...(n === "load-test" ? ["60", "10"] : [])], cwd: repo }));
const py = [{ name: "unit:python-tools", cmd: "python3", args: ["-m", "pytest", "-q", "tests"], cwd: repo }];
const plan = [...(which !== "integration" ? py : []), ...(which !== "integration" ? unit : []), ...(which !== "unit" ? integ : [])], results = [];
for (const t of plan) {
  spawnSync("pkill", ["-f", "dist/.*main.js"]); const t0 = Date.now(), r = spawnSync(t.cmd, t.args, { cwd: t.cwd, encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26 });
  const ok = r.status === 0; results.push({ name: t.name, ok, s: ((Date.now() - t0) / 1000).toFixed(1) }); console.log(`${ok ? "PASS" : "FAIL"}  ${t.name}  (${results.at(-1).s}s)`);
  if (!ok) console.log((r.stdout + r.stderr).split("\n").slice(-25).join("\n"));
}
spawnSync("pkill", ["-f", "dist/.*main.js"]);
const failed = results.filter(r => !r.ok); console.log(`\n${results.length - failed.length}/${results.length} suites passed`); process.exit(failed.length ? 1 : 0);
