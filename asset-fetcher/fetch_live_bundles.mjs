// Fetch the live mope.io deal bundles ("bundles" shelf of GET https://api.mope.io/store) with their exact prices and currencies.
// Rules (project-wide): unauthenticated GET only, generic UA, 401/403/404 are final (never worked around).
// usage: node asset-fetcher/fetch_live_bundles.mjs [--out reference/modern-live-store/api/bundles-live.json]
import fs from "node:fs"; import path from "node:path";
const ROOT = path.resolve(new URL("..", import.meta.url).pathname), UA = "mopeio-2020-archive-research/0.1";
const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "reference/modern-live-store/api/bundles-live.json";
const r = await fetch("https://api.mope.io/store", { headers: { "user-agent": UA, accept: "application/json" } });
if (!r.ok) { console.error(`GET /store -> ${r.status} (final)`); process.exit(1); }
const store = await r.json(), shelf = store.shelves.find(s => s.key === "bundles");
const items = new Map(store.catalog.map(p => [p.itemId, p]));
const bundles = (shelf?.products ?? []).filter(p => p.kind === "BUNDLE").map(p => {
  const contents = (p.bundleContents ?? []).map(c => c.itemId), list = contents.reduce((n, id) => n + (items.get(id)?.basePrice ?? 0), 0);
  return { id: p.id, price: p.basePrice, currency: p.currency, tag: p.tag, salePrice: p.salePrice ?? null, discountPercent: p.discountPercent ?? null, releaseAt: p.releaseAt, delistAt: p.delistAt,
    items: contents, itemCount: contents.length, listTotal: list, savings: list - p.basePrice };
});
const doc = { fetchedAt: new Date().toISOString(), serverTime: store.serverTime, ua: UA, source: "https://api.mope.io/store (shelves.bundles)", shelves: store.shelves.map(s => ({ key: s.key, kind: s.kind, products: s.products.length })), bundles };
fs.writeFileSync(path.join(ROOT, out), JSON.stringify(doc, null, 1));
console.log(`shelves: ${doc.shelves.map(s => `${s.key}(${s.products})`).join(", ")}`);
for (const b of bundles) console.log(`${b.id.padEnd(18)} ${String(b.price).padStart(7)} ${b.currency.padEnd(10)} items ${String(b.itemCount).padStart(3)}  list ${b.listTotal}  tag ${b.tag}  sale ${b.salePrice}`);
