#!/usr/bin/env python3
"""Build shared/data/store.json + client/store-art/ from the fetched public store catalogue (reference/modern-live-store).
Source: https://api.mope.io/store and /currency-bundles (unauthenticated GET; see asset-fetcher/fetch_live_store.py).
This is the LIVE (2026) catalogue, not 2020 data: see docs/TASK-STORE.md and delta #38."""
import json, pathlib, shutil, re
ROOT = pathlib.Path(__file__).resolve().parents[2]; SRC = ROOT / "reference/modern-live-store"; ART = ROOT / "client/store-art"
store = json.loads((SRC / "api/store.json").read_text()); packs = json.loads((SRC / "api/currency-bundles.json").read_text())
roster = {a["name"] for a in json.loads((ROOT / "shared/data/roster-2020.json").read_text())["animals"]}
norm = lambda s: re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")
alias = {"crocodile": "Croc", "hippopotamus": "Hippo", "kraken": "The Kraken", "orca": "Killer Whale", "stingray": "Stringray", "trex": "T-REX", "yeti": "The Yeti!", "rhinoceros": "Rhino",
         "black_widow": "Blackwidow Spider", "rattle_snake": "Rattlesnake", "boa": "Boa Constrictor", "sea_monster": None}
byname = {norm(n): n for n in roster}
def to2020(a): return alias[a] if a in alias else byname.get(a)
img = SRC / "img/s3.mope.io/mope-prod"; (ART / "skins").mkdir(parents=True, exist_ok=True); (ART / "packs").mkdir(exist_ok=True)
skins = []; missing = 0
for i in store["catalog"]:
    src = img / "items" / i["itemId"] / f"{i['forAnimal']}.ui.webp"
    if not src.exists(): missing += 1; continue
    shutil.copyfile(src, ART / "skins" / f"{i['itemId']}.webp")
    skins.append({"id": i["itemId"], "animal": i["forAnimal"], "animal2020": to2020(i["forAnimal"]), "rarity": i["itemRarity"], "price": i["basePrice"], "currency": i["currency"],
                  "salePrice": i.get("salePrice"), "discountPercent": i.get("discountPercent"), "alwaysAvailable": i.get("alwaysAvailable", False), "purchasable": not i.get("notIndividuallyPurchasable", False)})
sh = {s["key"]: s for s in store["shelves"]}
bundles = [{"id": p["id"], "price": p["basePrice"], "currency": p["currency"], "tag": p["tag"], "items": [c["itemId"] for c in p["bundleContents"]]} for p in sh["bundles"]["products"]]
daily = [p["id"] for p in sh["daily"]["products"]]
# extra deals (shared/data/store-packs.json): price = sum of live item prices less the pack's discount (reconstructed); items must exist in the live catalogue
_extra = ROOT / "shared/data/store-packs.json"
if _extra.exists():
    _byid = {x["id"]: x for x in skins}
    for xp in json.loads(_extra.read_text())["packs"]:
        assert xp["items"] and all(i in _byid and _byid[i]["currency"] == xp["currency"] for i in xp["items"]), xp["id"]
        total = sum(_byid[i]["price"] for i in xp["items"])
        bundles.append({"id": xp["id"], "price": round(total * (100 - xp["discountPercent"]) / 100), "currency": xp["currency"], "tag": xp["tag"], "items": xp["items"]})
pk = []
for p in packs:
    f = img / "currency-packs" / p["sku"] / "card-v2.webp"
    if f.exists(): shutil.copyfile(f, ART / "packs" / f"{p['sku']}.webp")
    pk.append({"sku": p["sku"], "currency": p["currencyCode"], "amount": p["amount"], "priceUsdCents": p["price"], "bonusPercent": p["bonusPercent"], "tag": p["tag"] or None, "image": f.exists()})
for n, f in (("mopecoins", "mopecoins.webp"), ("gems", "gems.webp")):
    shutil.copyfile(ROOT / "reference/modern-live-20261219/site/assets/UI/icons/store/currency" / f, ART / f"{n}.webp")
out = {"_about": "LIVE mope.io (2026) store catalogue, fetched via public GET on " + store.get("serverTime", "")[:10] + ". Not 2020 data. In-game rendering only for animals present in the 2020 roster (animal2020 != null).",
       "currencies": {"MOPECOINS": {"name": "MopeCoins", "icon": "mopecoins.webp"}, "GEMS": {"name": "Gems", "icon": "gems.webp"}},
       "skins": skins, "bundles": bundles, "dailyPool": daily, "dailyCount": len(daily), "packs": pk}
# default sprites: for every 2020 roster animal that has a "<animal>_classic" skin, that classic art is the animal's base look
base = {}
for sk in skins:
    if sk["id"] == sk["animal"] + "_classic" and sk["animal2020"]: base[sk["animal2020"].lower()] = sk["id"]
(ART / "base-sprites.json").write_text(json.dumps(base, separators=(",", ":"), sort_keys=True))
print("base sprites:", len(base), "of", len(roster), "roster animals; without:", sorted(n for n in roster if n.lower() not in base))
(ROOT / "shared/data/store.json").write_text(json.dumps(out, separators=(",", ":")))
print(json.dumps({"skins": len(skins), "missingArt": missing, "bundles": len(bundles), "daily": len(daily), "packs": len(pk), "skins2020": sum(1 for s in skins if s["animal2020"]), "artBytes": sum(p.stat().st_size for p in ART.rglob("*") if p.is_file())}))
