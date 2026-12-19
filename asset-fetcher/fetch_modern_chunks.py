#!/usr/bin/env python3
"""Complete the archived modern mope.io bundle: fetch lazily-imported chunks and literal asset paths that the
bundle text references. Unauthenticated GET on https://mope.io only; 401/403/404 are final (nothing bypassed).
usage: python3 fetch_modern_chunks.py SITE_DIR [--paths < list_of_paths]   (e.g. reference/modern-live-20261219/site)"""
import re, sys, glob, os, json, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
UA = "mopeio-2020-archive-research/0.1"
site = sys.argv[1]
def text(): return "".join(open(f, encoding="utf8", errors="replace").read() for f in glob.glob(site + "/c/*.js") + glob.glob(site + "/packages/*.js"))
def get(path):
    dest = os.path.join(site, path)
    if os.path.exists(dest): return path, "have", 0
    try:
        r = urllib.request.urlopen(urllib.request.Request("https://mope.io/" + path, headers={"User-Agent": UA}), timeout=60)
        data, ct = r.read(), r.headers.get("content-type", "")
        if "text/html" in ct and not path.endswith(".html"): return path, "html-fallback", 0   # SPA fallback = not a real file
        os.makedirs(os.path.dirname(dest), exist_ok=True); open(dest, "wb").write(data); return path, "ok", len(data)
    except urllib.error.HTTPError as e: return path, f"http-{e.code}", 0
    except Exception as e: return path, "error:" + type(e).__name__, 0
if "--paths" in sys.argv:        # explicit list on stdin: paths the browser actually requested and got 404 for (see docs/MODERN-PROTOCOL.md)
    paths = [l.strip().lstrip("/") for l in sys.stdin if l.strip() and not l.strip().startswith("/v4")]
    with ThreadPoolExecutor(16) as ex: out = list(ex.map(get, paths))
    from collections import Counter; print(Counter(r[1] for r in out)); sys.exit(0)
results, rounds = [], 0
while rounds < 6:                                   # new chunks can import further chunks
    rounds += 1; S = text()
    want = {"c/" + n for n in re.findall(r"[\w\-]{6,10}\.js(?=[`\"'])", S)}
    want |= set(re.findall(r"(?:\./)?(assets/[\w\-./@]+\.(?:webp|png|svg|woff2?|json|mp3|ogg|wav|jpg|css))", S))
    want = {w for w in want if not os.path.exists(os.path.join(site, w)) and w not in {r[0] for r in results}}
    if not want: break
    with ThreadPoolExecutor(16) as ex: out = list(ex.map(get, sorted(want)))
    results += out
    if not any(o[1] == "ok" for o in out): break
from collections import Counter
print(Counter(r[1] for r in results)); json.dump(results, open(os.path.join(site, "..", "FETCH_CHUNKS.json"), "w"), indent=1)
