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

# ---- second output: the modern bundle hosted inside the (untouched) 2020 index.html -> client-modern/public-2020
out2 = R / "client-modern" / "public-2020"
if out2.exists(): shutil.rmtree(out2)
shutil.copytree(R / "original" / "untouched-2020-snapshot", out2, ignore=shutil.ignore_patterns("MANIFEST.json", "cdn-cgi", "dfp.js", "robots.txt"))
for d in ("c", "packages", "assets"):                       # modern files go next to the 2020 files; assets/ is merged
    shutil.copytree(out / d, out2 / d, dirs_exist_ok=True)
page = (R / "original/untouched-2020-snapshot/index.html").read_text(encoding="utf8", errors="replace")
mi = (out / "index.html").read_text()
page = re.sub(r'<script[^>]*src="(/cdn-cgi|https://apis\.google|/dfp\.js)[^"]*"[^>]*>\s*</script>', '', page)      # ad/Google/Cloudflare scripts
page = re.sub(r"<script>\s*var script = document\.createElement\('script'\);\s*script\.id = 'mopejs';.*?</script>", '', page, flags=re.S)  # legacy client.js loader
page = re.sub(r'<script[^>]*src="adblockdet/ads\.js"[^>]*></script>', '', page)
head_add = "".join(re.findall(r'<link rel="(?:modulepreload|stylesheet)"[^>]*>|<script type="module" crossorigin src="[^"]*"></script>', mi))
head_add += '<style id="modern-host">body.modern-host>#startMenuWrapper,body.modern-host>#loginButtons,body.modern-host>#loginDiv,body.modern-host>#serverSelect{display:none!important}html,body.modern-host,#canvas{background:#24b645!important}#canvas{position:fixed;inset:0;width:100%;height:100%}</style>'
page = page.replace("</head>", head_add + "</head>", 1)
page = page.replace("<body>", '<body class="modern-host"><div id="introGrid"></div><canvas id="canvas"></canvas><div id="app"></div>', 1)
(out2 / "index.html").write_text(page, encoding="utf8")
print(f"built {out2}: 2020 index.html + modern bundle (legacy menu hidden by #modern-host style)")
