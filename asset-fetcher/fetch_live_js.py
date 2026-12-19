#!/usr/bin/env python3
"""Fetch the live mope.io JavaScript module graph, preserving server paths.

Starts at the live HTML, collects <script src>, <link rel=modulepreload|preload|stylesheet>,
then follows every static `import ... from "./x.js"`, side-effect `import "./x.js"`,
dynamic `import("./x.js")`, `new URL("x.js", import.meta.url)` and "./x.js"-style
string references found in each JS file, resolving them against the importing file.

IMPORTANT: this is the CURRENT (modern) site code, NOT the 2020 client. Output goes to a
separate folder and must never be mixed into original/untouched-2020-snapshot/.

Same access policy as fetch_assets.py: unauthenticated GET only; 401/403/404 are final and
never retried; retries (exponential backoff) only for network errors, 429, 5xx; HTML served
for a .js path (SPA fallback) is rejected; only mope.io hosts are followed.

  python3 fetch_live_js.py --out DIR [--start https://mope.io/] [--workers 4] [--delay 0.2]
Writes DIR/<host>/<path>, DIR/fetch.log (JSONL), DIR/MANIFEST.json, DIR/GRAPH.json (who imports whom).
"""
import argparse, concurrent.futures as cf, hashlib, importlib.util, json, pathlib, re, sys
import urllib.parse

_spec = importlib.util.spec_from_file_location("fetch_assets", pathlib.Path(__file__).with_name("fetch_assets.py"))
fa = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(fa)

ALLOWED = {"mope.io", "www.mope.io", "s3.mope.io"}
# import x from "a.js" | import "a.js" | import("a.js") | export ... from "a.js" | new URL("a.js", import.meta.url)
IMPORT_RES = [
    re.compile(r"""(?:\bfrom|\bimport)\s*\(?\s*["']([^"'\s]+?\.(?:m?js)(?:\?[^"'\s]*)?)["']"""),
    re.compile(r"""new\s+URL\(\s*["']([^"'\s]+?)["']\s*,\s*import\.meta\.url"""),
    re.compile(r"""["']((?:\.{1,2}/|/)[A-Za-z0-9_./~@-]+?\.m?js)["']"""),
]
HTML_REF = re.compile(r"""(?:src|href)\s*=\s*["']([^"']+?\.(?:m?js|css))(?:\?[^"']*)?["']""", re.I)


def resolve(base_url, ref):
    u = urllib.parse.urljoin(base_url, ref)
    p = urllib.parse.urlparse(u)
    if p.scheme not in ("http", "https") or p.hostname not in ALLOWED:
        return None
    # collapse dot segments the same way fetch_assets.norm does; drop query/fragment (identity = path)
    return f"https://{p.hostname}/" + (fa.norm(p.path) or "")


def refs(url, text):
    out = set()
    pats = [HTML_REF] if url.endswith(("/", ".html")) or not pathlib.PurePosixPath(urllib.parse.urlparse(url).path).suffix else IMPORT_RES
    for rx in pats:
        for m in rx.findall(text):
            r = resolve(url, m)
            if r and r.endswith((".js", ".mjs", ".css")): out.add(r)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True)
    ap.add_argument("--start", default="https://mope.io/")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--delay", type=float, default=0.2)
    ap.add_argument("--retries", type=int, default=3)
    ap.add_argument("--timeout", type=int, default=45)
    ap.add_argument("--max-files", type=int, default=500)
    a = ap.parse_args()
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    F = fa.Fetcher(out, a.workers, a.delay, a.retries, a.timeout)

    # entry page (HTML is legitimately text/html, so fetch it directly)
    st, body, ct = F.get(a.start)
    F._log(url=a.start, status=st, type=ct, bytes=len(body))
    if st != 200:
        print(f"entry page failed: {st}"); return 2
    (out / "mope.io").mkdir(exist_ok=True); (out / "mope.io" / "index.html").write_bytes(body)

    graph, manifest, seen = {}, {}, {a.start}
    frontier = refs(a.start, body.decode("utf-8", "replace"))
    graph[a.start] = sorted(frontier)
    while frontier and len(manifest) < a.max_files:
        batch = sorted(u for u in frontier if u not in seen); seen.update(batch); frontier = set()
        def job(u):
            p = urllib.parse.urlparse(u)
            return u, F.fetch(f"https://{p.hostname}", p.path)
        for u, (rec, data) in F.pool.map(job, batch):
            if rec["status"] != 200: continue
            manifest[u] = rec
            kids = refs(u, data.decode("utf-8", "replace")) if u.endswith((".js", ".mjs")) else set()
            graph[u] = sorted(kids); frontier |= {k for k in kids if k not in seen}
    entry = {"url": a.start, "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest(), "path": "mope.io/index.html", "status": 200}
    (out / "MANIFEST.json").write_text(json.dumps([entry] + sorted(manifest.values(), key=lambda r: r["url"]), indent=1))
    (out / "GRAPH.json").write_text(json.dumps(graph, indent=1))
    missing = sorted({k for ks in graph.values() for k in ks} - set(manifest))
    total = sum(r["bytes"] for r in manifest.values())
    print(f"fetched {len(manifest)} files ({total/1e6:.2f} MB); referenced-but-not-fetched: {len(missing)}")
    for m in missing[:10]: print("  not fetched:", m)


if __name__ == "__main__":
    sys.exit(main())
