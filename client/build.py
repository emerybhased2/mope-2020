#!/usr/bin/env python3
"""Build client/public from the untouched baselines + client/patches.json (+ our own src/). Deterministic.
usage: python3 client/build.py [--art DIR ...]   (--art: extra directories whose img/ skins/ audio/ are copied in; local use only)
Output client/public is git-ignored: it contains patched copies of third-party code and is rebuilt in Docker."""
import argparse, hashlib, json, pathlib, re, shutil, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent; C = ROOT / "client"; OUT = C / "public"
SNAP = ROOT / "original/untouched-2020-snapshot"; BASE = ROOT / "original/baseline-2018-client/client.js"

def apply(text, patches, name):
    log = []
    for p in patches:
        text, n = re.subn(p["regex"], p["replace"], text)
        if n != p["count"]: sys.exit(f"patch {p['id']}: expected {p['count']} matches in {name}, found {n}")
        log.append({"id": p["id"], "matches": n})
    return text, log

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--art", action="append", default=[]); a = ap.parse_args()
    patches = json.loads((C / "patches.json").read_text())
    if OUT.exists(): shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    js, l1 = apply(BASE.read_text(encoding="utf-8"), patches["client.js"], "client.js")
    html, l2 = apply((SNAP / "index.html").read_text(encoding="utf-8", errors="surrogateescape"), patches["index.html"], "index.html")
    (OUT / "client.js").write_text(js, encoding="utf-8"); (OUT / "index.html").write_text(html, encoding="utf-8", errors="surrogateescape")
    for f in ("config.default.js", "mope-compat.js", "account-ui.js", "store-ui.js", "animal-ids.js", "upgrade-ui.js"): shutil.copy(C / "src" / f, OUT / ("config.js" if f.startswith("config") else f))
    # static assets exactly as archived on 2020-12-03 (except files the HTML patches removed)
    skip = {"index.html", "client.js", "dfp.js", "robots.txt", "MANIFEST.json"}   # client.js: we serve the patched 2018 baseline built above, never the snapshot copy
    for p in SNAP.rglob("*"):
        rel = p.relative_to(SNAP)
        if p.is_file() and rel.name not in skip and rel.parts[0] != "cdn-cgi":
            (OUT / rel).parent.mkdir(parents=True, exist_ok=True); shutil.copy(p, OUT / rel)
    shutil.copytree(C / "store-art", OUT / "store"); shutil.copy(ROOT / "shared/data/store.json", OUT / "store/catalog.json")   # live shop catalogue + art (delta #38)
    copied = 0
    for art in a.art:                                   # optional local art; never overwrites archived files
        for sub in ("img", "skins", "audio"):
            for p in (pathlib.Path(art) / sub).rglob("*") if (pathlib.Path(art) / sub).exists() else []:
                d = OUT / p.relative_to(art)
                if p.is_file() and not d.exists(): d.parent.mkdir(parents=True, exist_ok=True); shutil.copy(p, d); copied += 1
    if hashlib.sha256((OUT / "client.js").read_bytes()).hexdigest() != hashlib.sha256(js.encode()).hexdigest(): sys.exit("client.js in the output is not the patched build")
    (OUT / "BUILD.json").write_text(json.dumps({"patches": l1 + l2, "extraArtFiles": copied,
        "clientJsSha256": hashlib.sha256(js.encode()).hexdigest()}, indent=1))
    print(f"built {OUT}: {len(l1)+len(l2)} patches applied, {copied} extra art files")

if __name__ == "__main__": main()
