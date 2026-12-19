#!/usr/bin/env python3
"""Task 6 — extract game data tables from the 2018 baseline client.

Input : prettier-beautified copy of original/baseline-2018-client/client.js
        (npx prettier@3 --parser babel client.js > client.pretty.js)  -- formatting only, no code change.
Optional: playergameplay/choices/tierschoice.js from GoldenDr/universalmope (Apache-2.0) for tier cross-reference.
Output: animals/animals-2018.json, abilities/abilities-2018.json, food/objects-2018.json
Every record carries `source`; cross-source values carry their own provenance and are never merged silently.
"""
import json, pathlib, re, sys

pretty = pathlib.Path(sys.argv[1]); root = pathlib.Path(sys.argv[2])
tiers_js = pathlib.Path(sys.argv[3]) if len(sys.argv) > 3 else None
S = pretty.read_text(); L = S.split("\n")
SRC = "original/baseline-2018-client/client.js (Arquivo 2018-04-21)"

def const(x):
    if x.isdigit(): return int(x)
    m = re.search(r"[\s,(]" + re.escape(x) + r"\s*=\s*(\d+)\s*[,;)]", S)
    return int(m.group(1)) if m else None

def block_end(start_idx, indent):
    return min(i for i in range(start_idx + 1, len(L)) if L[i].startswith(" " * indent + "}") and len(L[i]) - len(L[i].lstrip()) == indent)

# ---- animals: function W(e) ---------------------------------------------------------------
i = S.find("function W(e) {"); m = re.search(r"\n            function \w+\(", S[i + 10:])
body = S[i:i + 10 + m.start()]; parts = re.split(r"\n\s+case (\w+):", body)
animals = []
for k in range(1, len(parts), 2):
    b = parts[k + 1]; d = {"id": const(parts[k]), "source": SRC}
    for f, key in (("aniName", "name"), ("aniDesc", "description"), ("upgradeText", "upgradeText"), ("aniCol", "color"), ("skinName", "skin")):
        mm = re.search(r"t\." + f + r"\s*=\s*((?:\"(?:[^\"\\]|\\.)*\"\s*\+?\s*)+);", b)
        if mm: d[key] = "".join(re.findall(r'"((?:[^"\\]|\\.)*)"', mm.group(1))).encode().decode("unicode_escape")
    animals.append(d)
animals.sort(key=lambda a: a["id"])

# optional cross-reference: tiers 13-16 from universalmope (2021 hobbyist reconstruction, LOW confidence for 2020)
BIOME = {"land": 0, "sea": 1, "ice": 2, "lava": 3}
if tiers_js and tiers_js.exists():
    src = tiers_js.read_text(); cross = {}
    for fm in re.split(r"\n\s{4}(tier\d+|bosstier): function", src)[1:][::1]:
        pass
    chunks = re.split(r"\n\s{4}(tier\d+|bosstier): function", src)
    for k in range(1, len(chunks), 2):
        for lst in re.finditer(r"let (\w+) = \[([^\]]*)\]", chunks[k + 1]):
            nums = [int(x) for x in re.findall(r"\d+", re.sub(r"//.*", "", lst.group(2)))]
            if nums and len(nums) % 3 == 0:
                for a in range(0, len(nums), 3):
                    cross[nums[a]] = {"tier": chunks[k], "biomeList": lst.group(1), "source": "GoldenDr/universalmope@2fb3d83 (2021, Apache-2.0) - unverified for 2020"}
    for a in animals:
        if a["id"] in cross: a["tierHint"] = cross[a["id"]]

# ---- abilities: switch (this.abil_Type) ---------------------------------------------------
i = S.find('e = "Throw Snow"'); st = S.rfind("switch (", 0, i); depth = 0; j = S.find("{", st)
while True:
    depth += (S[j] == "{") - (S[j] == "}")
    if depth == 0: break
    j += 1
cases = re.split(r"\n\s+case (\w+):", S[st:j + 1]); abil = []
for k in range(1, len(cases), 2):
    b = cases[k + 1]; nm = re.search(r'e = "([^"]*)"', b); ic = re.search(r"t = ((?:\"[^\"]*\"|W\(Ss\)\.skinName|\s|\+)+);", b)
    icon = re.sub(r"\s+", " ", ic.group(1)).replace('" + W(Ss).skinName + "', "<skin>").replace('"', "") if ic else None
    abil.append({"id": const(cases[k]), "name": nm.group(1) if nm else None, "icon": icon, "source": SRC})
abil.sort(key=lambda a: a["id"])

# ---- object types: switch (this.oType) ----------------------------------------------------
n = [x for x, l in enumerate(L) if '"img/carrot"' in l][0]
ci = max(x for x in range(n) if re.match(r"\s*case \w+:", L[x])); ind = len(L[ci]) - len(L[ci].lstrip())
sw = max(x for x in range(ci) if re.match(r"\s*switch \(", L[x]) and len(L[x]) - len(L[x].lstrip()) == ind - 2)
blk = "\n".join(L[sw:block_end(sw, ind - 2) + 1]); cs = re.split(r"\n\s{%d}case (\w+):" % ind, blk); objs = []; pend = []
for q in range(1, len(cs), 2):
    pend.append(cs[q]); b = cs[q + 1]
    if not b.strip(): continue
    imgs = re.findall(r'"((?:img|skins)/[A-Za-z0-9_/.+-]*?)"', b)
    for p in pend: objs.append({"typeId": const(p), "draw": "sprite" if imgs else "procedural", "sprite": imgs[0] if imgs else None, "source": SRC})
    pend = []
objs.sort(key=lambda o: o["typeId"])

for sub, name, data in (("animals", "animals-2018.json", animals), ("abilities", "abilities-2018.json", abil), ("food", "objects-2018.json", objs)):
    (root / sub).mkdir(exist_ok=True); (root / sub / name).write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
print(f"animals={len(animals)} abilities={len(abil)} objectTypes={len(objs)} tierHints={sum('tierHint' in a for a in animals)}")
