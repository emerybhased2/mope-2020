#!/usr/bin/env python3
"""shared/data/tier-xp.json: XP threshold per tier (17) = live client value vs wiki value, plus foods each tier can eat (live FoodsConfig).
Inputs: docs/evidence/live-game-data/live-game-data.json (asset-fetcher/extract_live_game_data.py), shared/data/progression-2020.json.
Run: python3 -I shared/tools/build_tier_xp.py"""
import collections, json, pathlib
R = pathlib.Path(__file__).resolve().parents[2]
def load(p):
    with open(R / p, encoding="utf-8") as f: return json.load(f)
live = load("docs/evidence/live-game-data/live-game-data.json"); prog = load("shared/data/progression-2020.json")["animals"]
wiki = collections.defaultdict(list)
for a in prog:
    if a["xpToEnter"] is not None: wiki[a["tier"]].append(a["xpToEnter"])
OWNER = {2: 150, 6: 5000}   # project owner: tier 2 = 150 (live 2026 says 100); tier 6 = 5000 (live 2026 says 4000)
rows = []
for t, pt in zip(live["tiers"], live["perTier"]):
    w = collections.Counter(wiki[t["tier"]]).most_common(1); wv = w[0][0] if w else (0 if t["tier"] == 1 else None)
    rows.append({"tier": t["tier"], "xpLive2026": t["requiredXP"], "xpWiki": wv, "agree": wv == t["requiredXP"],
                 "xpUsedFor2020": OWNER.get(t["tier"], wv if wv is not None else t["requiredXP"]), "ownerConfirmed": t["tier"] in OWNER, "foodsLive2026": pt["ediblePlantFood"]})
(R / "shared/data/tier-xp.json").write_text(json.dumps({"_about": "XP needed to BE each tier. 'live' = parsed from the live client bundle (2026); 'wiki' = most common 'upgrades from … at N XP' across that tier's animal pages. xpUsedFor2020 prefers the wiki where it exists (older, closer to 2020) — UNVERIFIED either way; Dec 2020 values are not in any archive. Foods list = live FoodsConfig min/max tier (2026) incl. post-2020 foods.", "tiers": rows}, indent=1))
print(sum(r["agree"] for r in rows), "of 17 agree;", [(r["tier"], r["xpLive2026"], r["xpWiki"]) for r in rows if not r["agree"]])
