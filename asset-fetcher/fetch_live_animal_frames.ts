// Fetch the live mope.io per-animal art ("frames": <animal>.ui.webp for the default + every subspecies, body.webp, ability icons)
// and build the 2020 client's sprite map from it.  Run:  bun asset-fetcher/fetch_live_animal_frames.ts [--dry] [--no-fetch]
//
// Rules (project-wide): unauthenticated GET only, generic UA, 401/403/404 final (never worked around), polite delay, no other host.
// The site is a SPA that answers 200 text/html for unknown paths, so a hit only counts when content-type is image/*.
// Paths come from the archived 2026 bundle (reference/modern-live-20261219): species table biomes + the subspecies enums.
//   raw downloads  -> reference/modern-live-animals/img/...   (gitignored; MANIFEST.json is committed)
//   client art     -> client/store-art/animals/<animal>[/<sub>].webp  + client/store-art/animal-frames.json  (delta #43)
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, ".."), HOST = "https://mope.io", UA = "mopeio-2020-archive-research/0.1";
const DRY = process.argv.includes("--dry"), NOFETCH = process.argv.includes("--no-fetch");
const bundle = await readFile(path.join(ROOT, "reference/modern-live-20261219/site/c/DVpe_pLQ.js"), "utf8");
const animals: Record<string, { biome: string }> = JSON.parse(await readFile(path.join(ROOT, "shared/data/animals-modern.json"), "utf8")).animals;

// enum variable -> member slugs (lower-case), e.g. Gp = DEFAULT, DOE, MARSH
const enums = new Map<string, string[]>();
for (const m of bundle.matchAll(/[,;\s]([A-Za-z_$][\w$]*)=function\(e\)\{return ((?:e\[e\.[A-Za-z0-9_]+=\d+\]=`[A-Za-z0-9_]+`,)+)e\}\(\{\}\)/g))
  enums.set(m[1], [...m[2].matchAll(/e\.([A-Za-z0-9_]+)=\d+/g)].map(x => x[1].toLowerCase()).filter(s => s !== "default"));
// animal key -> enum variable
const subOf = new Map<string, string[]>();
for (const m of bundle.matchAll(/([a-z0-9_]+):om\(`([a-z0-9_]+)`,\{(?:(?!\}\),[a-z0-9_]+:om\().){0,1500}?subspeciesEnum:([A-Za-z_$][\w$]*)/gs))
  if (m[1] === m[2] && enums.has(m[3])) subOf.set(m[2], enums.get(m[3])!);

interface Job { animal: string; sub: string | null; kind: string; url: string; rel: string }
const jobs: Job[] = [];
for (const [animal, d] of Object.entries(animals)) {
  const base = `${HOST}/assets/animals/${d.biome}/${animal}`;
  jobs.push({ animal, sub: null, kind: "ui", url: `${base}/${animal}.ui.webp`, rel: `${animal}/${animal}.ui.webp` });
  jobs.push({ animal, sub: null, kind: "body", url: `${base}/body.webp`, rel: `${animal}/body.webp` });
  jobs.push({ animal, sub: null, kind: "ability1", url: `${base}/ability.webp`, rel: `${animal}/ability.webp` });
  jobs.push({ animal, sub: null, kind: "ability2", url: `${base}/ability2.webp`, rel: `${animal}/ability2.webp` });
  for (const s of subOf.get(animal) ?? []) jobs.push({ animal, sub: s, kind: "ui", url: `${base}/${s}/${animal}.ui.webp`, rel: `${animal}/${s}/${animal}.ui.webp` });
}
console.log(`${Object.keys(animals).length} species, ${subOf.size} with subspecies, ${jobs.length} candidate URLs`);
if (DRY) { for (const j of jobs.slice(0, 12)) console.log(" ", j.url); process.exit(0); }

const IMG = path.join(ROOT, "reference/modern-live-animals/img"), manifestPath = path.join(ROOT, "reference/modern-live-animals/MANIFEST.json");
await mkdir(IMG, { recursive: true });
type Rec = { animal: string; sub: string | null; kind: string; url: string; status: number; contentType: string | null; bytes: number; sha256: string | null; rel: string | null };
let recs: Rec[] = [];
if (NOFETCH) recs = JSON.parse(await readFile(manifestPath, "utf8")).files;
else {
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  let i = 0;
  async function worker() {
    while (i < jobs.length) {
      const j = jobs[i++]; let status = 0, ct: string | null = null, buf: Uint8Array | null = null;
      for (let a = 0; a < 3; a++) {   // retry only transport errors / 5xx; 4xx are final
        try { const r = await fetch(j.url, { headers: { "user-agent": UA, accept: "image/webp,image/*" } }); status = r.status; ct = r.headers.get("content-type"); if (status >= 500) { await sleep(800 * (a + 1)); continue; } buf = new Uint8Array(await r.arrayBuffer()); break; }
        catch { await sleep(800 * (a + 1)); }
      }
      const ok = status === 200 && !!ct && ct.startsWith("image/") && buf !== null;
      let sha: string | null = null;
      if (ok) { sha = createHash("sha256").update(buf!).digest("hex"); const f = path.join(IMG, j.rel); await mkdir(path.dirname(f), { recursive: true }); await Bun.write(f, buf!); }
      recs.push({ animal: j.animal, sub: j.sub, kind: j.kind, url: j.url, status, contentType: ct, bytes: ok ? buf!.length : 0, sha256: sha, rel: ok ? j.rel : null });
      await sleep(120);
    }
  }
  await Promise.all([worker(), worker(), worker()]);   // 3 connections, ~25 req/s max
  recs.sort((a, b) => a.url.localeCompare(b.url));
  await writeFile(manifestPath, JSON.stringify({ fetchedAt: new Date().toISOString(), ua: UA, host: HOST, note: "hit = HTTP 200 with image/* content type; the SPA answers 200 text/html for missing paths", files: recs }, null, 1));
}
const hits = recs.filter(r => r.rel);
console.log(`hits ${hits.length}/${recs.length}  (ui ${hits.filter(r => r.kind === "ui").length}, body ${hits.filter(r => r.kind === "body").length}, ability ${hits.filter(r => r.kind.startsWith("ability")).length})`);

// ---- client integration: ui frames only (default + subspecies) ----
const OUT = path.join(ROOT, "client/store-art/animals");
const frames: Record<string, { default?: string; subs: Record<string, string> }> = {};
for (const r of hits.filter(r => r.kind === "ui")) {
  const rel = r.sub ? `${r.animal}/${r.sub}.webp` : `${r.animal}.webp`;
  await mkdir(path.dirname(path.join(OUT, rel)), { recursive: true });
  await Bun.write(path.join(OUT, rel), Bun.file(path.join(IMG, r.rel!)));
  const e = (frames[r.animal] ??= { subs: {} }); if (r.sub) e.subs[r.sub] = rel; else e.default = rel;
}
await writeFile(path.join(ROOT, "client/store-art/animal-frames.json"), JSON.stringify(frames));
console.log(`client art: ${Object.keys(frames).length} animals -> client/store-art/animals/`);

// ---- roster map: 2020 roster name (lower-case) -> default frame, so every roster animal is drawn with the live art ----
const ALIAS: Record<string, string> = { croc: "crocodile", hippo: "hippopotamus", "the kraken": "kraken", "killer whale": "orca", stringray: "stingray", "t-rex": "trex", "the yeti!": "yeti", rhino: "rhinoceros",
  "blackwidow spider": "black_widow", rattlesnake: "rattle_snake", "boa constrictor": "boa", "sea-horse": "sea_horse", "snow leopard": "snow_leopard",
  "desert rat": "kangaroo_rat" /* Desert Rat is not a modern species; the modern desert tier-1 rodent is the Kangaroo Rat (reconstructed) */ };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const roster: { name: string }[] = JSON.parse(await readFile(path.join(ROOT, "shared/data/roster-2020.json"), "utf8")).animals;
const map: Record<string, string> = {}, missing: string[] = [];
for (const a of roster) { const k = ALIAS[a.name.toLowerCase()] ?? norm(a.name), f = frames[k]?.default; if (f) map[a.name.toLowerCase()] = f; else missing.push(a.name); }
await writeFile(path.join(ROOT, "client/store-art/animal-frame-map.json"), JSON.stringify(map));
console.log(`roster map: ${Object.keys(map).length}/${roster.length}${missing.length ? "  missing: " + missing.join(", ") : ""}`);
