#!/usr/bin/env python3
"""Task 2: recover the selected Arquivo.pt capture byte-for-byte (id_ raw replay).
Only captures taken on the snapshot's calendar day (or --also-day) are used, so
nothing from another date is mixed into original/. Writes MANIFEST.json."""
import json, hashlib, sys, time, pathlib, urllib.request, urllib.parse, concurrent.futures as cf
CDX = pathlib.Path(sys.argv[1]); OUT = pathlib.Path(sys.argv[2])
MAIN = "20201203172055"; DAYS = (MAIN[:8],)
rows = [r for r in json.loads(CDX.read_text()) if r["status"] == "200" and r["timestamp"][:8] in DAYS]
best = {}
for r in rows:
    if r["url"] not in best or abs(int(r["timestamp"]) - int(MAIN)) < abs(int(best[r["url"]]["timestamp"]) - int(MAIN)):
        best[r["url"]] = r
def fetch(r):
    u = f'https://arquivo.pt/noFrame/replay/{r["timestamp"]}id_/{r["url"]}'
    for i in range(4):
        try:
            return r, urllib.request.urlopen(u, timeout=90).read(), None
        except Exception as e:
            err = str(e); time.sleep(2 * (i + 1))
    return r, None, err
man = []
with cf.ThreadPoolExecutor(4) as ex:
    for r, data, err in ex.map(fetch, best.values()):
        p = urllib.parse.urlparse(r["url"]); rel = p.path.lstrip("/") or "index.html"
        if p.query: rel_q = rel + "?" + p.query
        else: rel_q = rel
        if data is None: man.append({"url": r["url"], "ts": r["timestamp"], "error": err}); continue
        dest = OUT / rel; dest.parent.mkdir(parents=True, exist_ok=True); dest.write_bytes(data)
        man.append({"url": r["url"], "ts": r["timestamp"], "path": rel, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "mime": r["mime"]})
(OUT / "MANIFEST.json").write_text(json.dumps(sorted(man, key=lambda m: m["url"]), indent=1))
print(len(man), "entries,", sum(1 for m in man if "error" in m), "errors")
