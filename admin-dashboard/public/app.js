// Admin dashboard UI. All text from the backends (player names, account names...) is inserted with textContent, never innerHTML.
"use strict";
const $app = document.getElementById("app");
let csrf = "", tab = "overview", sbId = null, timer = null, backends = {}, dirty = 0;
// the 5 s auto-refresh must not wipe half-filled forms: any edit pauses it for 60 s (explicit actions re-render immediately)
for (const ev of ["input", "change"]) document.addEventListener(ev, () => { dirty = Date.now(); });
const h = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v); } for (const c of kids.flat()) e.append(c instanceof Node ? c : document.createTextNode(String(c ?? ""))); return e; };
const toast = (msg, bad) => { document.getElementById("toast")?.remove(); const t = h("div", { id: "toast", class: bad ? "bad" : "ok" }, msg); document.body.append(t); setTimeout(() => t.remove(), 4000); };
async function api(method, path, body) {
  const r = await fetch("/api" + path, { method, credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf-token": csrf }, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (r.status === 401 && path !== "/login") { showLogin(); throw new Error("unauthenticated"); } return { ok: r.ok, status: r.status, json: j };
}
async function act(method, path, body, okMsg) { const r = await api(method, path, body); if (r.ok) toast(okMsg || "done"); else toast(`${r.json.error || r.status}${r.json.message ? ": " + r.json.message : ""}`, true); render(); return r; }
const tbl = (head, rows) => h("table", {}, h("thead", {}, h("tr", {}, head.map(x => h("th", {}, x)))), h("tbody", {}, rows.map(r => h("tr", {}, r.map(c => h("td", c && c.act ? { class: "act" } : {}, c && c.act ? c.act : c))))));
const btn = (label, fn, cls) => h("button", { class: cls || "", onclick: fn }, label);
const num = (id, v, w) => h("input", { id, type: "number", value: v, style: `width:${w || 90}px` });
const val = id => document.getElementById(id).value;

function showLogin() {
  clearInterval(timer); $app.replaceChildren(h("form", { class: "login", onsubmit: async ev => { ev.preventDefault(); const r = await api("POST", "/login", { user: val("u"), password: val("p") }); if (r.ok) { csrf = r.json.csrf; start(); } else toast(r.json.error === "rate_limited" ? "Too many attempts, wait a minute" : "Invalid credentials", true); } },
    h("h1", {}, "mopeio-2020 admin"), h("input", { id: "u", placeholder: "user", autocomplete: "username" }), h("input", { id: "p", type: "password", placeholder: "password", autocomplete: "current-password" }), h("button", {}, "Log in")));
}
async function start() { const s = await api("GET", "/session").catch(() => null); if (!s || !s.ok) return showLogin(); csrf = s.json.csrf; backends = s.json.backends; render(); clearInterval(timer); timer = setInterval(() => { if (!document.hidden && Date.now() - dirty > 60000 && !document.querySelector("input:focus,textarea:focus,select:focus")) render(true); }, 5000); }

const TABS = ["overview", "servers", "instances", "sandbox", "accounts", "audit"];
async function render(auto) {
  if (!auto) dirty = 0;
  const head = h("header", {}, h("h1", {}, "mopeio-2020 admin"), TABS.map(t => h("button", { class: t === tab ? "on" : "", onclick: () => { tab = t; render(); } }, t)), h("span", { class: "sp" }), btn("log out", async () => { await api("POST", "/logout", {}); showLogin(); }));
  const main = h("main", {}); $app.replaceChildren(head, main);
  try { await ({ overview, servers, instances, sandbox, accounts, audit }[tab])(main); } catch (e) { if (e.message !== "unauthenticated") main.append(h("div", { class: "card bad" }, "UI error: " + e.message)); }
}
const status = ok => h("span", { class: ok ? "ok" : "bad" }, ok ? "● ok" : "● down");

async function overview(m) {
  const o = (await api("GET", "/overview")).json;
  const cards = [["Master", o.master.ok ? `${o.master.data.filter(s => s.status === "online").length}/${o.master.data.length} servers online` : o.master.error, o.master.ok],
    ["Instances", o.instances.ok ? `${o.instances.data.filter(i => i.state === "running").length}/${o.instances.data.length} running` : o.instances.error, o.instances.ok],
    ["Accounts", o.accounts.ok ? `${o.accounts.data.accounts} (${o.accounts.data.banned} banned, ${o.accounts.data.activeLastDay} active 24h)` : o.accounts.error, o.accounts.ok]];
  m.append(h("div", { class: "cols" }, cards.map(([t, v, ok]) => h("div", { class: "card" }, h("h2", {}, t), status(ok), " ", v))));
  if (o.master.ok) m.append(h("div", { class: "card" }, h("h2", {}, "Players"), `${o.master.data.reduce((a, s) => a + s.players, 0)} connected across ${o.master.data.length} servers`));
  m.append(h("div", { class: "card" }, h("h2", {}, "Sandboxes"), o.sandboxes.length ? tbl(["id", "state", "tick", "seed", "players", "food", "ai", "rules"], o.sandboxes.map(s => [s.id, s.ok ? "ok" : s.error, s.status?.tick ?? "", s.status?.seed ?? "", s.status?.players ?? "", s.status?.food ?? "", s.status?.ai ?? "", s.status ? Object.entries(s.status.rules).filter(([, v]) => v && v !== 1).map(([k, v]) => k + (v === true ? "" : "=" + v)).join(" ") : ""])) : h("span", { class: "mut" }, "no running sandbox instance")));
}
async function servers(m) {
  const r = (await api("GET", "/overview")).json; if (!r.master.ok) return m.append(h("div", { class: "card bad" }, "master: " + r.master.error));
  m.append(h("div", { class: "card" }, h("h2", {}, "Game servers (master registry)"), tbl(["id", "name", "region", "mode", "host:port", "players", "status", ""], r.master.data.map(s => [s.id, s.name, s.region, s.mode, `${s.host}:${s.port}`, `${s.players}/${s.capacity}`, h("span", { class: s.status === "online" ? "ok" : "warn" }, s.status), { act: [s.status === "draining" ? btn("undrain", () => act("POST", "/master/drain", { id: s.id, on: false }, "undrained")) : btn("drain", () => act("POST", "/master/drain", { id: s.id, on: true }, "draining"))] }]))));
}
async function instances(m) {
  const r = (await api("GET", "/region/instances")); if (!r.ok) return m.append(h("div", { class: "card bad" }, "region manager: " + (r.json.error || r.status)));
  const list = r.json.instances, regions = [...new Set(list.map(i => i.region))];
  m.append(h("div", { class: "card" }, h("h2", {}, "Instances (region manager)"), tbl(["id", "region", "mode", "state", "pid", "port", "restarts", ""], list.map(i => [i.id, i.region, i.mode, h("span", { class: i.state === "running" ? "ok" : i.state === "failed" ? "bad" : "warn" }, i.state), i.pid ?? "", i.port, i.restarts, { act: [btn("start", () => act("POST", `/region/instances/${i.id}/start`, {}, "started")), btn("stop", () => act("POST", `/region/instances/${i.id}/stop`, {}, "stopped (graceful)")), btn("restart", () => act("POST", `/region/instances/${i.id}/restart`, {}, "restarted")), btn("remove", () => confirm(`Remove ${i.id}?`) && act("DELETE", `/region/instances/${i.id}`, {}, "removed"), "danger")] }])),
    h("div", { class: "row" }, regions.map(g => btn(`rolling restart ${g}`, () => act("POST", `/region/regions/${encodeURIComponent(g)}/rolling-restart`, {}, "rolling restart started"))))));
  m.append(h("div", { class: "card" }, h("h2", {}, "Add instance"), h("div", { class: "row" }, h("input", { id: "ai-region", placeholder: "region", value: regions[0] || "" }), h("input", { id: "ai-id", placeholder: "id" }), num("ai-port", 7050), h("select", { id: "ai-mode" }, h("option", {}, "normal"), h("option", {}, "sandbox")), num("ai-cp", "", 90), btn("add + start", () => act("POST", "/region/instances", { region: val("ai-region"), start: true, instance: { id: val("ai-id"), port: +val("ai-port"), mode: val("ai-mode"), ...(val("ai-cp") ? { controlPort: +val("ai-cp") } : {}) } }, "added"))), h("div", { class: "mut" }, "Sandbox instances need a control port.")));
}
async function accounts(m) {
  const q = sessionStorage.getItem("acq") || "", r = await api("GET", "/accounts/accounts?limit=100&q=" + encodeURIComponent(q)); if (!r.ok) return m.append(h("div", { class: "card bad" }, "account server: " + (r.json.error || r.status)));
  m.append(h("div", { class: "card" }, h("h2", {}, `Accounts (${r.json.total})`), h("div", { class: "row" }, h("input", { id: "acq", value: q, placeholder: "search username / nickname", onkeydown: e => { if (e.key === "Enter") { sessionStorage.setItem("acq", e.target.value); render(); } } }), btn("search", () => { sessionStorage.setItem("acq", val("acq")); render(); })),
    tbl(["username", "nickname", "created", "last login", "best XP", "games", "coins", "gems", "skins", "state", ""], r.json.accounts.map(a => [a.username, a.profile.nickname, new Date(a.createdAt).toLocaleDateString(), a.lastLoginAt ? new Date(a.lastLoginAt).toLocaleString() : "never", a.profile.bestXp, a.profile.gamesPlayed, a.profile.coins, a.profile.gems ?? 0, (a.profile.inventory ?? []).length, a.banned ? h("span", { class: "bad", title: a.banned.reason }, "banned") : a.locked ? h("span", { class: "warn" }, "locked") : "ok",
      { act: [a.banned ? btn("unban", () => act("POST", `/accounts/accounts/${a.id}/unban`, {}, "unbanned")) : btn("ban", () => { const reason = prompt("Ban reason?", "violation"); if (reason !== null) act("POST", `/accounts/accounts/${a.id}/ban`, { reason }, "banned"); }, "danger"), btn("revoke sessions", () => act("POST", `/accounts/accounts/${a.id}/revoke-sessions`, {}, "sessions revoked")), btn("coins", () => { const c = prompt("Set coins", a.profile.coins); if (c !== null) act("POST", `/accounts/accounts/${a.id}/coins`, { coins: Number(c) }, "updated"); }), btn("gems", () => { const c = prompt("Set gems", a.profile.gems ?? 0); if (c !== null) act("POST", `/accounts/accounts/${a.id}/wallet`, { currency: "GEMS", amount: Number(c) }, "updated"); }), btn("grant skin", () => { const c = prompt("Skin item id (e.g. mouse_classic)"); if (c) act("POST", `/accounts/accounts/${a.id}/grant`, { itemId: c }, "granted"); }), btn("grant ALL skins", () => confirm(`Give ${a.username} every skin for free?`) && act("POST", `/accounts/accounts/${a.id}/grant`, { itemId: "all-skins" }, "all skins granted")), btn("delete", () => confirm(`Delete account ${a.username}?`) && act("DELETE", `/accounts/accounts/${a.id}`, {}, "deleted"), "danger")] }]))));
}
async function audit(m) { const r = (await api("GET", "/audit")).json.audit.slice().reverse(); m.append(h("div", { class: "card" }, h("h2", {}, "Dashboard actions (this process)"), tbl(["time", "ip", "method", "path", "status"], r.map(a => [new Date(a.at).toLocaleTimeString(), a.ip, a.method, a.path, a.status])))); }

async function sandbox(m) {
  const inst = (await api("GET", "/region/instances")).json.instances?.filter(i => i.mode === "sandbox") ?? [];
  if (!inst.length) return m.append(h("div", { class: "card mut" }, "No sandbox instance configured (add one with mode=sandbox under Instances)."));
  if (!inst.some(i => i.id === sbId)) sbId = inst[0].id; const B = p => `/sandbox/${sbId}${p}`;
  m.append(h("div", { class: "card" }, h("div", { class: "row" }, "Sandbox:", h("select", { onchange: e => { sbId = e.target.value; render(); } }, inst.map(i => h("option", { value: i.id, selected: i.id === sbId }, `${i.id} (${i.state})`))))));
  const st = await api("GET", B("/status")); if (!st.ok) return m.append(h("div", { class: "card bad" }, "sandbox unreachable: " + (st.json.error || st.status)));
  const s = st.json, post = (p, b, msg) => act("POST", B(p), b, msg);
  m.append(h("div", { class: "cols" },
    h("div", { class: "card" }, h("h2", {}, `Rules · tick ${s.tick} · seed ${s.seed} · ${s.world.width}×${s.world.height}`), h("div", { class: "row" }, ["paused", "peaceful", "invulnerable"].map(k => btn(k, () => post("/rules", { [k]: !s.rules[k] }, k + " toggled"), s.rules[k] ? "on" : "")), "xp×", num("xpm", s.rules.xpMultiplier, 70), btn("set", () => post("/rules", { xpMultiplier: +val("xpm") }, "xp multiplier set"))),
      h("div", { class: "row" }, btn("reset rules", () => post("/rules/reset", {}, "rules reset")), "seed", num("rseed", "", 90), btn("reset world", () => confirm("Disconnects all players. Continue?") && post("/reset", val("rseed") ? { seed: +val("rseed") } : {}, "world reset"), "danger"))),
    h("div", { class: "card" }, h("h2", {}, "Command"), h("div", { class: "row" }, h("input", { id: "cmd", style: "flex:1", placeholder: "xp 5 +100 · tp 5 100 200 · god 5 on · kick 5 · players", onkeydown: e => { if (e.key === "Enter") runCmd(); } }), btn("run", runCmd)), h("pre", { id: "cmdout" }, ""))));
  async function runCmd() { const r = await api("POST", B("/command"), { line: val("cmd") }); document.getElementById("cmdout").textContent = JSON.stringify(r.ok ? r.json.result : r.json, null, 1); if (r.ok) toast("ok"); else toast(r.json.error, true); }
  m.append(h("div", { class: "card" }, h("h2", {}, `Players & bots (${s.players.length})`), tbl(["id", "name", "animal", "tier", "xp", "pos", ""], s.players.map(p => [p.id, (p.bot ? "🤖 " : "") + p.name + (p.alive ? "" : " (dead)"), p.animal, p.tier, p.xp, `${p.x},${p.y}`, { act: [
    btn("heal", () => post("/player/heal", { id: p.id }, "healed")), p.alive ? btn("kill", () => post("/player/kill", { id: p.id }, "killed"), "danger") : btn("revive", () => post("/player/revive", { id: p.id }, "revived")),
    btn("xp", () => { const x = prompt("Set XP", p.xp); if (x !== null) post("/player/xp", { id: p.id, xp: Number(x) }, "xp set"); }), btn("tp", () => { const v = prompt("x,y", `${p.x},${p.y}`); if (v) { const [x, y] = v.split(",").map(Number); post("/player/teleport", { id: p.id, x, y }, "teleported"); } }),
    btn("upgrade", () => post("/player/upgrade", { id: p.id }, "next milestone")), btn("apex", () => post("/player/apex", { id: p.id, action: "fill" }, "wheel filled")), btn("god", () => post("/player/god", { id: p.id, on: true }, "god on")), btn("evolve", () => post("/animal/evolve", { id: p.id }, "evolved")), btn("animal", async () => { const n = prompt("Animal name", p.animal); if (n) post("/animal/select", { id: p.id, animal: n }, "changed"); }),
    p.bot ? btn("remove", () => post("/despawn", { id: p.id }, "removed")) : btn("kick", () => post("/player/kick", { id: p.id }, "kicked"), "danger")] }]))));
  const aiT = (await api("GET", B("/ai/types"))).json.types || [];
  m.append(h("div", { class: "card" }, h("h2", {}, "AI creatures"), h("div", { class: "row" }, h("select", { id: "aitype" }, aiT.map(t => h("option", { value: t.key }, `${t.name} (${t.biomes.join("/")})`))), num("aicount", 1, 60), h("select", { id: "ainear" }, s.players.map(p => h("option", { value: p.id }, `near ${p.id} ${p.name}`))),
    btn("spawn", () => post("/ai/spawn", { type: val("aitype"), count: Number(val("aicount") || 1), near: Number(val("ainear")) }, "AI spawned")))));
  const an = (await api("GET", B("/animals"))).json.animals || [];
  m.append(h("div", { class: "cols" },
    h("div", { class: "card" }, h("h2", {}, "Spawn bots"), h("div", { class: "row" }, h("select", { id: "sp-a" }, an.map(a => h("option", { value: a.name }, `${a.name} (T${a.tier})`))), num("sp-n", 1, 60), h("select", { id: "sp-b" }, h("option", {}, "wander"), h("option", {}, "idle")), btn("spawn", () => post("/spawn", { animal: val("sp-a"), count: +val("sp-n"), behavior: val("sp-b") }, "spawned")), btn("remove all bots", () => post("/despawn", { all: true }, "bots removed"))),
      h("h2", {}, "Per-animal tuning"), h("div", { class: "row" }, h("select", { id: "ac-a" }, an.map(a => h("option", { value: a.name }, a.name))), "speed×", num("ac-s", 1, 60), "size×", num("ac-r", 1, 60), btn("apply", () => post("/animal-config", { animal: val("ac-a"), speedMul: +val("ac-s"), radiusMul: +val("ac-r") }, "applied")), btn("clear all", () => post("/animal-config/reset", {}, "cleared")))),
    await worldCard(B, post)));
  await settingsCard(m, B, post);
}
async function worldCard(B, post) {
  const w = (await api("GET", B("/world"))).json, c = w.config; if (!c) return h("div", { class: "card bad" }, "world unavailable");
  return h("div", { class: "card" }, h("h2", {}, `World · food ${w.food.total} · AI ${w.ai.total}`), h("div", { class: "row" }, "seed", num("g-seed", c.seed, 80), "w", num("g-w", c.width, 70), "h", num("g-h", c.height, 70), h("label", {}, h("input", { id: "g-d", type: "checkbox", checked: c.desert }), " desert"), btn("generate", () => confirm("Disconnects all players. Continue?") && post("/world/generate", { seed: +val("g-seed"), width: +val("g-w"), height: +val("g-h"), desert: document.getElementById("g-d").checked }, "world generated"), "danger")),
    h("div", { class: "row" }, "hills", num("c-hills", c.counts.hills, 60), "mud", num("c-mud", c.counts.mud, 50), "lakes", num("c-lakes", c.counts.lakes, 50), btn("apply counts", () => post("/world/generate", { counts: { hills: +val("c-hills"), mud: +val("c-mud"), lakes: +val("c-lakes") } }, "world generated"), "danger")),
    h("div", { class: "row" }, "food respawn s", num("e-r", w.environment.foodRespawnSeconds, 60), "mud speed", num("e-m", w.environment.mudSpeed, 60), btn("set", () => post("/environment", { foodRespawnSeconds: +val("e-r"), mudSpeed: +val("e-m") }, "environment set")), btn(w.environment.foodEnabled ? "food: on" : "food: off", () => post("/environment", { foodEnabled: !w.environment.foodEnabled }, "toggled"))),
    h("div", { class: "row" }, h("select", { id: "f-t" }, w.food.types.map(t => h("option", {}, t.key))), num("f-n", 10, 60), h("select", { id: "f-b" }, w.biomes.map(b => b.biome).filter((x, i, a) => a.indexOf(x) === i).map(b => h("option", {}, b))), btn("spawn food in biome", () => post("/food/spawn", { type: val("f-t"), count: +val("f-n"), biome: val("f-b") }, "food spawned")), btn("clear biome food", () => post("/food/clear", { biome: val("f-b") }, "cleared"), "danger")),
    h("div", { class: "row" }, "biome food ×", num("bf-m", 1, 60), btn("apply to biome", () => post("/biome/food", { biome: val("f-b"), multiplier: +val("bf-m") }, "biome food set")), btn("rescatter", () => post("/food/rescatter", {}, "rescattered"))));
}
async function settingsCard(m, B, post) {
  const r = (await api("GET", B("/settings"))).json, pr = (await api("GET", B("/settings/presets"))).json.presets || [];
  m.append(h("div", { class: "card" }, h("h2", {}, "Settings document (rules · environment · gameplay · animals · abilities · server)"), r.enforcedAbilities === false ? h("div", { class: "warn" }, "Note: ability settings are stored but not enforced by the engine yet.") : "",
    h("textarea", { id: "sj", spellcheck: "false" }, JSON.stringify(r.settings, null, 2)),
    h("div", { class: "row" }, btn("apply (merge)", () => { try { post("/settings", JSON.parse(val("sj")), "settings applied"); } catch (e) { toast("invalid JSON", true); } }), btn("reset to defaults", () => post("/settings/reset", {}, "defaults restored"), "danger"),
      h("input", { id: "pn", placeholder: "preset name" }), btn("save preset", () => post("/settings/presets/save", { name: val("pn") }, "preset saved")), pr.map(n => h("span", { class: "pill" }, n, " ", btn("load", () => post("/settings/presets/load", { name: n }, "preset loaded")), btn("✕", () => post("/settings/presets/delete", { name: n }, "preset deleted"), "danger"))))));
  const a = (await api("GET", B("/audit"))).json.audit || []; m.append(h("div", { class: "card" }, h("h2", {}, "Sandbox audit (last 30)"), tbl(["time", "action", "ok", "detail"], a.slice(-30).reverse().map(x => [new Date(x.at).toLocaleTimeString(), x.action, x.ok ? "✓" : "✗", x.ok ? JSON.stringify(x.args).slice(0, 80) : x.error]))));
}
start();
