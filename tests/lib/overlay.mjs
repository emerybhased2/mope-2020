// Resolves a request path that is missing from the untouched 2020 snapshot through client/asset-overlay-2020.json (fetched live/store art, by file name). Returns an absolute path or null.
import fs from "node:fs"; import path from "node:path";
const root = path.resolve(new URL("../..", import.meta.url).pathname);
let map = null;
export function overlayPath(urlPath) {
  map ??= JSON.parse(fs.readFileSync(path.join(root, "client/asset-overlay-2020.json"), "utf8")).overlay;
  const p = decodeURIComponent(urlPath).replace(/^\/+/, ""), own = path.join(root, "client/original-art", p);   // our own drawn art (tools/make_desert_food_art.py)
  if (p.startsWith("img/") && fs.existsSync(own) && fs.statSync(own).isFile()) return own;
  const e = map[p] ?? map[p.replace(/^assets\/s\/\d+\//, "")];
  return e ? path.join(root, e.from) : null;
}
