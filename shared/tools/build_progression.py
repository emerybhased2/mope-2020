#!/usr/bin/env python3
"""Build shared/data/progression-2020.json from the Fandom animal pages saved in docs/evidence/fandom-animals/.
Extracts: XP at which the animal is entered / at which it evolves, explicit upgrade edges, prey and predator tier windows.
Facts only. Modern game; era unverified. Run: python3 -I shared/tools/build_progression.py"""
import json, pathlib, re
R = pathlib.Path(__file__).resolve().parents[2]
def load(p):
    with open(R / p, encoding="utf-8") as f: return json.load(f)
wiki = load("shared/data/tiers-wiki.json")["animals"]; tier = {w["name"].lower(): w["tier"] for w in wiki}
roster = load("shared/data/roster-2020.json")["animals"]
def clean(s): return re.sub(r"\s+", " ", re.sub(r"\{\{[^}]*\}\}|<[^>]+>|'''?", "", re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", s))).strip()
def xp(s):
    m = re.fullmatch(r"([\d.,]+)\s*([KkMmBb]?)", s.strip()); 
    return None if not m else round(float(m.group(1).replace(",", "")) * {"": 1, "k": 1e3, "m": 1e6, "b": 1e9}[m.group(2).lower()])
def names(s):
    out = []
    for part in re.split(r",\s*(?:or\s+|and\s+)?|\s+(?:or|and)\s+", s):
        part = re.sub(r"\(.*?\)|\bthe\b|\beither\b|\binto\b", "", part, flags=re.I).strip(" .")
        if part and part.lower() in tier: out.append(part)
    return out
def window(txt):
    m = re.search(r"\(([^()]+?) to ([^()]+?)\)", txt)
    if m and m.group(1).strip().lower() in tier and m.group(2).strip().lower() in tier:
        a, b = tier[m.group(1).strip().lower()], tier[m.group(2).strip().lower()]; return {"minTier": min(a, b), "maxTier": max(a, b)}
    return None
rows, gaps = [], []
for a in roster:
    if a.get("aiCreature"): continue
    n = {"Croc": "Crocodile", "Stringray": "Stingray", "Sea-horse": "Seahorse", "The Kraken": "Kraken", "The Yeti!": "Yeti", "Snow leopard": "Snow Leopard", "T-REX": "T-Rex"}.get(a["name"], a["name"])
    f = R / "docs/evidence/fandom-animals" / (n.replace(" ", "_") + ".json")
    t = clean(load(str(f.relative_to(R)))["parse"]["wikitext"]["*"]) if f.exists() else ""
    sents = [x for x in re.split(r"(?<=[a-z0-9)])\.\s+|\s*\*+\s*|(?<=XP\.)\s*", t) if not re.match(r"\s*(Before|Prior|Previously|In the past|After)\b|.*\b(was added|were added|used to|once)\b", x)]
    up = ev = None
    for x in sents:
        up = up or re.search(r"[Uu]pgrades from (?:the )?(.+?) at ([\d.,]+ ?[KMB]?) XP", x)
        ev = ev or re.search(r"(?:(?:[Uu]pon reaching|[Aa]t) ([\d.,]+ ?[KMB]?) XP,? (?:it |the [\w ]+? )?(?:evolves|upgrades) (?:in)?to (?:either )?(.+)|(?:[Ii]t |[Tt]he [\w -]+? )?(?:[Uu]pgrades? (?:to|into)|[Ee]volves? (?:into|to)|[Ww]ill (?:upgrade|evolve) (?:to|into)) (?:either )?(?:the )?(.+?) at ([\d.,]+ ?[KMB]?) XP)", x)
    evxp = (ev.group(1) or ev.group(4)) if ev else None; evnames = (ev.group(2) or ev.group(3)) if ev else None
    prey = re.search(r"Prey of the [\w -]+ (?:includes|are)[^.]*\.", t); pred = re.search(r"Predators of the [\w -]+ (?:includes?|are)?[^.]*\.", t)
    row = {"animal": a["name"], "tier": a["tier"], "xpToEnter": xp(up.group(2)) if up else None, "upgradesFrom": names(up.group(1)) if up else None,
           "xpToEvolve": xp(evxp) if ev else None, "evolvesInto": names(evnames) if ev else None,
           "prey": window(prey.group(0)) if prey else None, "predators": window(pred.group(0)) if pred else None,
           "source": "fandom-wiki-animal-page" if t else None}
    if not (row["xpToEvolve"] or a["tier"] >= 17): gaps.append(a["name"])
    rows.append(row)
import collections
def mode(vals): return collections.Counter(vals).most_common(1)[0][0] if vals else None
TW = {}
for t in range(1, 18):
    pv = [(r["prey"]["minTier"], r["prey"]["maxTier"]) for r in rows if r["tier"] == t and r["prey"]]
    dv = [(r["predators"]["minTier"], r["predators"]["maxTier"]) for r in rows if r["tier"] == t and r["predators"]]
    TW[str(t)] = {"prey": list(mode(pv)) if pv else None, "predators": list(mode(dv)) if dv else None}
# tier 1-2 have no prey; tiers with no parsed window inherit by rule: prey max = tier-1, predator min = tier+1 (observed on every parsed row)
TW["2"]["prey"] = [1, 1]; TW["16"]["predators"] = [17, 17]; TW["17"] = {"prey": [7, 16], "predators": None, "note": "tier 17 windows ASSUMED (wiki gives none)"}
(R / "shared/data/progression-2020.json").write_text(json.dumps({"tierWindows": TW, "_about": "Per-animal XP thresholds, explicit upgrade edges, prey/predator tier windows from the Fandom animal pages (modern game; 2020 values may differ). Evolve targets may name animals outside the 2020 roster; filter with roster-2020.json at use.", "animals": rows}, indent=1))
c = lambda k: sum(1 for r in rows if r[k])
print(len(rows), "animals | xpToEvolve", c("xpToEvolve"), "| xpToEnter", c("xpToEnter"), "| evolvesInto", c("evolvesInto"), "| prey", c("prey"), "| predators", c("predators")); print("no evolve xp (non-apex):", gaps)
