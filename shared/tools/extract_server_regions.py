#!/usr/bin/env python3
"""Mechanically extract the hard-coded server/region list and the server-selection logic from the archived client.js.
usage: python3 -I shared/tools/extract_server_regions.py   ->  shared/data/server-regions.json

IMPORTANT: only the 2018-04-21 client.js (original/baseline-2018-client) contains a list. The 2020 snapshot's client.js was never archived (docs/TASK-01),
so the 2020 list is NOT recoverable; the 2018 list is the closest archived evidence. The IPs are historical; this tool never connects to them."""
import hashlib, json, pathlib, re
ROOT = pathlib.Path(__file__).resolve().parents[2]; SRC = ROOT / "original/baseline-2018-client/client.js"
s = SRC.read_text(encoding="utf-8"); raw = SRC.read_bytes()
region_names = re.search(r'ge=\[((?:"[^"]+",?)+)\]', s); assert region_names, "region array not found"
regions = json.loads("[" + region_names.group(1) + "]")
start = s.index('i="USA-East";s("USA 1"'); end = s.index(";var ke=ge[p(0", start); seg = s[start:end]
servers, cur = [], None
for m in re.finditer(r'i="([^"]+)"|s\("([^"]+)","([\d.]+)",i\)', seg):
    if m.group(1): cur = m.group(1)
    else: servers.append({"name": m.group(2), "ip": m.group(3), "region": cur})
assert all(x["region"] in regions for x in servers)
by = {r: [x for x in servers if x["region"] == r] for r in regions}
# connection/selection logic evidence
ports = re.search(r'"wss://"==e\?(\d+):(\d+)\)', s); sel = re.search(r"ke=ge\[p\(0,Math\.max\(0,ge\.length-1-1\)\)\]", s)
out = {"_about": "Server regions and servers hard-coded in the ARCHIVED 2018-04-21 mope.io client.js (protocol version 209). NOT the 2020 list: no 2020 client.js was archived. IPs are historical and must not be contacted.",
       "source": {"file": "original/baseline-2018-client/client.js", "sha256": hashlib.sha256(raw).hexdigest(), "capture": "Arquivo.pt 2018-04-21"},
       "regions": [{"id": r, "servers": len(by[r]), "firstServer": by[r][0]["name"] if by[r] else None} for r in regions],
       "servers": servers,
       "connection": {"wsPort": int(ports.group(2)), "wssPort": int(ports.group(1)), "ping": "3 x opcode 255 round trips per server, averaged; lowest ping wins", "pingSuffix": "ws:// on http pages, wss:// on https pages"},
       "initialRegion": "random among the first (n-1) regions: the last region (Asia/Australia) is never the initial pick" if sel else None}
(ROOT / "shared/data/server-regions.json").write_text(json.dumps(out, indent=1))
print(json.dumps({"regions": [(r["id"], r["servers"]) for r in out["regions"]], "servers": len(servers), "ports": out["connection"]}))
