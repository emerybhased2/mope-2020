#!/usr/bin/env python3
"""Fetch the PUBLIC mope.io store catalogue (skins, bundles, deals, currency packs) and its images.

  python3 asset-fetcher/fetch_live_store.py --out reference/modern-live-store [--no-images]

POLICY: unauthenticated GET only, generic User-Agent. 401/403/404 are final (never retried / worked around).
Only endpoints that answer 200 without credentials are used: /store, /currency-bundles. Image URLs found in those
responses are fetched from the same public CDN hosts (s3.mope.io). Existing files are not overwritten.
"""
import argparse, concurrent.futures as cf, hashlib, json, pathlib, re, sys, time, urllib.request, urllib.error
UA = "mopeio-2020-archive-research/0.1"; API = "https://api.mope.io"; ENDPOINTS = ["/store", "/currency-bundles"]
HOSTS = {"s3.mope.io", "mope.io", "api.mope.io"}

def get(url, binary=False):
    last = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json,*/*"}), timeout=30) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 404): return e.code, b""          # final
            if e.code != 429 and e.code < 500: return e.code, b""
            last = e.code
        except Exception as e: last = str(e)
        time.sleep(2 ** attempt)
    return last, b""

def urls_in(obj):
    s = json.dumps(obj); return sorted(set(re.findall(r"https://[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]+?\.(?:webp|png|jpg|jpeg|svg|gif|json|mp3|ogg)", s)))

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--out", required=True); ap.add_argument("--no-images", action="store_true"); a = ap.parse_args()
    out = pathlib.Path(a.out)
    if "original" in out.parts or "untouched-2020-snapshot" in out.parts: sys.exit("refusing to write inside original/")
    (out / "api").mkdir(parents=True, exist_ok=True); manifest = {"fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "ua": UA, "endpoints": {}, "files": []}
    data = {}
    for ep in ENDPOINTS:
        st, body = get(API + ep); manifest["endpoints"][ep] = st
        if st == 200:
            (out / "api" / (ep.strip("/") + ".json")).write_bytes(body); data[ep] = json.loads(body)
        else: print(f"{ep}: HTTP {st} (final)", file=sys.stderr)
    if not a.no_images:
        want = set(urls_in(data))
        for it in data.get("/store", {}).get("catalog", []):          # skin card art, same path the live client uses (items/<id>/<animal>.ui.webp)
            if it.get("itemId") and it.get("forAnimal"): want.add(f"https://s3.mope.io/mope-prod/items/{it['itemId']}/{it['forAnimal']}.ui.webp")
        def one(u):
            host = u.split("/")[2]
            if host not in HOSTS: return {"url": u, "status": "skipped-host"}
            dest = out / "img" / host / u.split("/", 3)[3]
            if dest.exists(): return {"url": u, "status": "exists", "path": str(dest.relative_to(out))}
            st, body = get(u)
            if st == 200 and body and body.lstrip()[:1] != b"<":
                dest.parent.mkdir(parents=True, exist_ok=True); dest.write_bytes(body)
                return {"url": u, "status": 200, "bytes": len(body), "sha256": hashlib.sha256(body).hexdigest(), "path": str(dest.relative_to(out))}
            return {"url": u, "status": st}
        with cf.ThreadPoolExecutor(max_workers=8) as ex: manifest["files"] = list(ex.map(one, sorted(want)))
    (out / "MANIFEST.json").write_text(json.dumps(manifest, indent=1))
    ok = sum(1 for f in manifest["files"] if f["status"] in (200, "exists")); print(json.dumps({"endpoints": manifest["endpoints"], "images": len(manifest["files"]), "downloaded": ok}))
main()
