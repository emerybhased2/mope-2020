#!/usr/bin/env python3
"""Extract the game's food list and per-tier XP thresholds from the LIVE mope.io client bundles.

Reads only public files (unauthenticated GET of index.html and the JS modules it imports; 401/403/404 are final, nothing is probed).
Parses three data structures out of the minified bundle:
  1. the 17-entry tier table   [{requiredXP:N, animals:[Y.mouse,...]}, ...]
  2. the food enum             e[e.berry=1]=`berry` ...
  3. FoodsConfig               name:{minimumTier:N,maximumTier:N|1/0}
and derives, for each tier 1..17, the XP needed and the foods that tier can eat.
The values describe TODAY'S live game (2026, gameVersion in index), NOT December 2020. Per-food XP amounts are not in the client
(the food classes are empty; amounts come from the server) — the script checks for them and records that none were found.

Usage:
  python3 -I asset-fetcher/extract_live_game_data.py --out docs/evidence/live-game-data
  python3 -I asset-fetcher/extract_live_game_data.py --from-dir asset-fetcher/output/js-all/live/mope.io --out ...   # offline, no network
"""
import argparse, concurrent.futures as cf, hashlib, json, pathlib, re, sys, time, urllib.error, urllib.request
from urllib.parse import urljoin, urlparse

UA = "mopeio-2020-archive-research/0.1 (public files only)"
MAX_FILES = 80

def get(url, retries=3, timeout=30):
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=timeout) as r:
                return r.status, r.read(), r.headers.get("content-type", "")
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 404, 400): return e.code, b"", ""          # final: never retried, never worked around
            if e.code not in (429, 500, 502, 503, 504) or attempt == retries: return e.code, b"", ""
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == retries: return 0, b"", ""
        time.sleep(1.5 * (attempt + 1))
    return 0, b"", ""

SRC_RE = re.compile(r"""(?:src|href)=["']([^"']+\.js[^"']*)["']""")
IMPORT_RE = re.compile(r"""(?:from|import)\s*\(?\s*["'`](\.{0,2}/[^"'`]+\.js)["'`]""")

def crawl(base, workers):
    """Fetch index.html, then follow static/dynamic imports (same host only). Returns {url: bytes}, log."""
    host = urlparse(base).netloc; seen, files, log = set(), {}, []
    st, html, _ = get(base)
    log.append({"url": base, "status": st}); index = html.decode("utf-8", "replace") if st == 200 else ""
    queue = [urljoin(base, m) for m in SRC_RE.findall(index)]
    with cf.ThreadPoolExecutor(workers) as ex:
        while queue and len(seen) < MAX_FILES:
            batch = [u for u in dict.fromkeys(queue) if u not in seen and urlparse(u).netloc == host]; queue = []
            seen.update(batch)
            for u, (st, body, ct) in zip(batch, ex.map(get, batch)):
                log.append({"url": u, "status": st, "bytes": len(body)})
                if st == 200 and "html" not in ct.lower():
                    files[u] = body; queue += [urljoin(u, m) for m in IMPORT_RE.findall(body.decode("utf-8", "replace"))]
    return index, files, log

def num(s):
    s = s.strip()
    return float("inf") if s == "1/0" else float(s)

def parse(texts):
    """texts: {name: source}. Returns dict with tiers, foods, foodsConfig + provenance of which file held what."""
    out = {"tiers": None, "foodEnum": None, "foodsConfig": None, "foundIn": {}}
    for name, s in texts.items():
        if out["tiers"] is None:
            m = re.search(r"\[\{requiredXP:[\d.e+]+,animals:\[.*?\]\}(?:,\{requiredXP:[\d.e+]+,animals:\[.*?\]\})+\]", s, re.S)
            if m:
                rows = re.findall(r"\{requiredXP:([\d.e+]+),animals:\[(.*?)\]\}", m.group(0), re.S)
                out["tiers"] = [{"tier": i + 1, "requiredXP": int(float(x)), "animals": [a.split(".", 1)[-1].strip() for a in an.split(",") if a.strip()]} for i, (x, an) in enumerate(rows)]
                out["foundIn"]["tiers"] = name
        if out["foodEnum"] is None:
            m = re.search(r"e\[e\.water=0\]=`water`(?:,e\[e\.\w+=\d+\]=`\w+`)+", s)
            if m:
                out["foodEnum"] = [{"id": int(i), "key": k} for k, i in re.findall(r"e\[e\.(\w+)=(\d+)\]", m.group(0))]
                out["foundIn"]["foodEnum"] = name
        if out["foodsConfig"] is None:
            m = re.search(r"\{water:\{minimumTier:\d+,maximumTier:[\d/]+\}(?:,\w+:\{minimumTier:\d+,maximumTier:[\d/]+\})+\}", s)
            if m:
                out["foodsConfig"] = {k: {"minimumTier": int(a), "maximumTier": None if b == "1/0" else int(b)} for k, a, b in re.findall(r"(\w+):\{minimumTier:(\d+),maximumTier:([\d/]+)\}", m.group(0))}
                out["foundIn"]["foodsConfig"] = name
    return out

def per_food_xp_present(texts, keys):
    """Look for an XP amount next to any food key in an object literal. Expected: none (server-side)."""
    hits = []
    for name, s in texts.items():
        for k in keys:
            for m in re.finditer(r"\b" + re.escape(k) + r":\{([^{}]{0,200})\}", s):
                if re.search(r"\b(xp|xpValue|xpAmount|exp|experience)\w*:\s*[\d.]", m.group(1), re.I): hits.append({"file": name, "food": k, "snippet": m.group(0)[:160]})
    return hits

def derive(p):
    tiers, cfg = p["tiers"], p["foodsConfig"]
    per_tier = []
    for t in tiers:
        edible = [k for k, c in cfg.items() if k not in ("water",) and c["minimumTier"] <= t["tier"] <= (c["maximumTier"] or 99)]
        per_tier.append({"tier": t["tier"], "requiredXP": t["requiredXP"], "nextTierXP": tiers[t["tier"]]["requiredXP"] if t["tier"] < len(tiers) else None,
                         "animalCount": len(t["animals"]), "ediblePlantFood": edible, "ediblePlantFoodCount": len(edible)})
    enum = {e["key"]: e["id"] for e in p["foodEnum"]}
    foods = [{"key": k, "enumId": enum.get(k), **c, "firstEdibleAtXP": tiers[c["minimumTier"] - 1]["requiredXP"], "xpPerBite": None} for k, c in cfg.items()]
    return per_tier, foods

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", default="https://mope.io/"); ap.add_argument("--out", required=True)
    ap.add_argument("--from-dir", help="parse already-downloaded .js files instead of fetching (offline)")
    ap.add_argument("--workers", type=int, default=16); ap.add_argument("--save-js", action="store_true", help="also store the fetched bundles under <out>/js/")
    a = ap.parse_args(argv)
    out = pathlib.Path(a.out).resolve()
    if "original" in out.parts and "untouched-2020-snapshot" in out.parts: sys.exit("refusing to write inside the untouched 2020 snapshot")
    out.mkdir(parents=True, exist_ok=True)
    index, log, srcmeta = "", [], {}
    if a.from_dir:
        texts = {str(p.relative_to(a.from_dir)): p.read_text("utf-8", "replace") for p in pathlib.Path(a.from_dir).rglob("*.js")}
        for n in texts: srcmeta[n] = {"sha256": hashlib.sha256(texts[n].encode()).hexdigest(), "source": "local file"}
    else:
        index, files, log = crawl(a.base, a.workers)
        texts = {urlparse(u).path.lstrip("/"): b.decode("utf-8", "replace") for u, b in files.items()}
        for u, b in files.items(): srcmeta[urlparse(u).path.lstrip("/")] = {"url": u, "bytes": len(b), "sha256": hashlib.sha256(b).hexdigest()}
        if a.save_js:
            for n, t in texts.items(): (out / "js" / n).parent.mkdir(parents=True, exist_ok=True); (out / "js" / n).write_text(t, "utf-8")
    p = parse(texts)
    missing = [k for k in ("tiers", "foodEnum", "foodsConfig") if not p[k]]
    if missing: sys.exit(f"could not find {missing} in {len(texts)} files — the bundle format changed; nothing written")
    per_tier, foods = derive(p)
    ver = re.search(r"gameVersion['\"`]?\s*[:=]\s*['\"`]([\d.]+)", " ".join(texts.values())[:50_000_000]) or re.search(r"gameVersion\W{1,4}([\d.]+)", index)
    doc = {"_about": "Extracted from the LIVE mope.io client (modern game, NOT December 2020). tiers[].requiredXP = XP at which a player is that tier; per-food XP amounts are server-side and absent (xpPerBite null).",
           "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "base": a.base if not a.from_dir else None, "gameVersion": ver.group(1) if ver else None,
           "foundIn": p["foundIn"], "tiers": p["tiers"], "perTier": per_tier, "foods": foods, "foodEnum": p["foodEnum"],
           "perFoodXpInClient": per_food_xp_present(texts, list(p["foodsConfig"])), "sources": srcmeta, "fetchLog": log}
    (out / "live-game-data.json").write_text(json.dumps(doc, indent=1))
    # human-readable matrix
    lines = ["tier  requiredXP   foods edible (plant/object foods; water, coins, gems excluded where tier-agnostic)"]
    for r in per_tier: lines.append(f"{r['tier']:>4}  {r['requiredXP']:>10,}   {r['ediblePlantFoodCount']:>2}  " + ", ".join(r["ediblePlantFood"]))
    (out / "tiers-and-foods.txt").write_text("\n".join(lines) + "\n")
    print(f"tiers: {len(p['tiers'])} | foods in config: {len(foods)} | enum: {len(p['foodEnum'])} | per-food XP found in client: {len(doc['perFoodXpInClient'])} | files scanned: {len(texts)} | gameVersion: {doc['gameVersion']}")
    print(f"wrote {out/'live-game-data.json'}")

if __name__ == "__main__": main()
