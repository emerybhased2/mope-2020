// Extract the per-species config table (`am`), the tier table (`nm`) and the species enum (`Y`) from the archived 2026 bundle by
// evaluating just those literals in a sandbox with stubbed helpers (no values are typed by hand).
// usage: node shared/tools/extract_modern_animals.mjs  ->  shared/data/animals-modern.json
import fs from "node:fs"; import vm from "node:vm"; import path from "node:path";
const root = path.resolve(new URL("../..", import.meta.url).pathname), src = fs.readFileSync(path.join(root, "reference/modern-live-20261219/site/c/DVpe_pLQ.js"), "utf8");
// balanced-literal grabber: from `name=` to the matching closing bracket
function literal(startMarker) {
  const i = src.indexOf(startMarker); if (i < 0) throw new Error("marker not found: " + startMarker);
  let j = i + startMarker.length - 1, depth = 0, q = null;
  for (; j < src.length; j++) { const c = src[j]; if (q) { if (c === "\\") j++; else if (c === q) q = null; continue; } if (c === "`" || c === '"' || c === "'") { q = c; continue; } if ("[{(".includes(c)) depth++; else if ("]})".includes(c) && --depth === 0) break; }
  return src.slice(i + startMarker.length - 1, j + 1);
}
const speciesEnum = (() => { const m = src.match(/\bY=function\(e\)\{(.{0,6000}?)\}\)\(\{\}\)/s); return m ? m[0] : null; })();
const sb = { out: {} }; vm.createContext(sb);
// species enum Y: `e[e.mouse=0]=\`mouse\`` style
const enumBody = src.match(/e\[e\.mouse=0\]=`mouse`[\s\S]*?return e\}\(\{\}\)/)?.[0] ?? null;
const names = {}; if (enumBody) for (const m of enumBody.matchAll(/e\[e\.([a-z_0-9]+)=(\d+)\]/g)) names[m[1]] = Number(m[2]);
const ctx = `var Y=new Proxy({}, {get:(t,k)=>k}); class Ap{constructor(a){this.v=[...a]}} var Wp={},om=(n,c)=>({id:n,...c});`;
const clean = t => t.replace(/subspeciesEnum:[A-Za-z_$][\w$]*/g, "subspeciesEnum:null");   // enum refs outside the table
try { vm.runInContext(ctx + `var __am=${clean(literal("am={"))}; var __nm=${literal("nm=[")};`, sb); } catch (e) { console.error("eval failed:", String(e.message).slice(0, 200)); process.exit(1); }
const conv = x => x instanceof Object && x.constructor?.name === "Ap" ? { comfortZones: x.v } : x;
const num = v => v === Infinity ? "inf" : v;
const animals = {}; for (const [k, v] of Object.entries(sb.__am)) { const o = {}; for (const [a, b] of Object.entries(v)) { if (a === "id") continue; if (a === "comfortZones") o.comfortZones = b.v; else if (a === "subspeciesOverrides") o.subspeciesOverrides = [...b].map(([i, c]) => [i, JSON.parse(JSON.stringify(c, (kk, vv) => vv?.v ? vv.v : vv))]); else if (a === "subspeciesEnum") continue; else o[a] = typeof b === "number" ? num(b) : b; } animals[k] = o; }
const tiers = sb.__nm.map((t, i) => ({ tier: i + 1, requiredXP: t.requiredXP, animals: t.animals }));
fs.writeFileSync(path.join(root, "shared/data/animals-modern.json"), JSON.stringify({ _about: "Mechanically extracted from the archived 2026 live bundle (reference/modern-live-20261219/site/c/DVpe_pLQ.js: tables `am` + `nm`). 'inf' = Infinity. Modern (17-tier) data, NOT proven 2020: see docs/TASK-MODERN-DATA.md. Durations/cooldowns in ms.", speciesEnum: names, tiers, animals }, null, 1));
console.log(JSON.stringify({ species: Object.keys(animals).length, tiers: tiers.length, enum: Object.keys(names).length }));
