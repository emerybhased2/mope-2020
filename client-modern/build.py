#!/usr/bin/env python3
"""Build client-modern/public from the archived modern bundle (reference/modern-live-*/site, never modified).
Only change to the bundle: the hard-coded directory host is redirected to this deployment's /directory mock.
usage: python3 client-modern/build.py [--ref reference/modern-live-20261219]"""
import argparse, shutil, pathlib, json, hashlib
R = pathlib.Path(__file__).resolve().parents[1]
ap = argparse.ArgumentParser(); ap.add_argument("--ref", default="reference/modern-live-20261219"); a = ap.parse_args()
src, out = R / a.ref / "site", R / "client-modern" / "public"
if out.exists(): shutil.rmtree(out)
shutil.copytree(src, out)
html = (out / "index.html").read_text()
import re
html = re.sub(r'<script>window\.__CF\$cv\$params.*?</script>', '', html, flags=re.S)           # Cloudflare challenge injector
html = re.sub(r'<script type="module" src="https://static\.cloudflareinsights[^>]*></script>', '', html)
html = html.replace('<link rel="preconnect" href="https://directory.mope.io">', '')
(out / "index.html").write_text(html)
n = 0
for f in (out / "c").glob("*.js"):
    s = f.read_text(encoding="utf8")
    if "https://directory.mope.io" in s:
        n += s.count("https://directory.mope.io")
        f.write_text(s.replace("`https://directory.mope.io`", "`${location.origin}/directory`"), encoding="utf8")
left = sum(f.read_text(encoding="utf8").count("https://directory.mope.io") for f in (out / "c").glob("*.js"))
json.dump({"source": a.ref, "directoryRefsRewritten": n, "directoryRefsLeft": left}, open(out / "BUILD.json", "w"))
print(f"built {out}: {n} directory refs rewritten, {left} left")
