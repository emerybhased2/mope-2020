#!/usr/bin/env python3
"""Build food/food-2020.json + food/ai-creatures-2020.json.
Facts (XP ranges, who can eat it, where it spawns) are taken from the Fandom 'Food' page (docs/evidence/fandom-food/Food.json, MODERN game)
and linked to 2018-client object type ids by sprite name (food/objects-2018.json). Tier bounds are computed from shared/data/roster-2020.json.
Run: python3 -I shared/tools/build_food.py"""
import json, pathlib
R = pathlib.Path(__file__).resolve().parents[2]
def load(p):
    with open(R / p, encoding="utf-8") as f: return json.load(f)
# tier lookup: wiki tiers (all 93 animals) so food bounds can name animals outside the 2020 roster (e.g. Deer = tier 5)
tier = {a["name"].lower(): a["tier"] for a in load("shared/data/tiers-wiki.json")["animals"]}
sprite = {o["sprite"]: o["typeId"] for o in load("food/objects-2018.json") if o.get("sprite")}
def T(n): return None if n is None else tier[n.lower()]
# key, name, xpMin, xpMax, eaterFrom, eaterTo(None='+'), biomes, spawnsFrom, 2018 sprite prefix, hp(hits; None unknown)
F = [
 ("berry","Berry",1,6,"Mouse","Zebra",["land"],"berry bushes, land",None),
 ("arctic_berry","Arctic Berry",1,6,"Mouse","Zebra",["arctic"],"berry bushes, arctic",None),
 ("plankton","Plankton",1,6,"Mouse",None,["ocean"],"plankton bushes, ocean",None),
 ("date","Date",5,20,"Mouse","Cheetah",["desert"],"around hills in desert",None),
 ("brown_mushroom","Brown mushroom",10,15,"Pig",None,["land","arctic"],"land, rivers, mud",None),
 ("red_mushroom","Red mushroom",150,300,"Fox",None,["land"],"land, rivers, mud (150 at tier 7, 300 at tier 8+)",None),
 ("mushroom_bush","Mushroom bush",3400,12000,"Zebra",None,["land","arctic"],"land, arctic, rivers, lakes",None),
 ("raspberry","Raspberry",20,50,"Mole",None,["land"],"bushes, mud","img/rasp"),
 ("seaweed","Seaweed",12,12,"Fox",None,["ocean"],"oceans","img/seaweed"),
 ("kelp","Kelp",200,1000,"Fox",None,["ocean"],"oceans","img/kelp"),
 ("cloudberry","Cloudberry",150,450,"Deer",None,["arctic"],"arctic bushes","img/cloudberry"),
 ("lilypad","Lilypad",75,200,"Deer",None,["land"],"lakes","img/lillypad"),
 ("starfish","Starfish",75,75,"Fox",None,["ocean"],"oceans, rivers, beaches","img/starfish"),
 ("arctic_nut","Arctic nut",1000,1000,"Zebra",None,["arctic"],"arctic, snowballs","img/arcticNut"),
 ("pear","Pear",1200,1200,"Zebra",None,["land","arctic"],"bushes","img/pear"),
 ("banana","Banana",800,800,"Cobra",None,["land"],"trees","img/banana"),
 ("coconut","Coconut",200,1500,"Cheetah",None,["land"],"trees","img/coconut"),
 ("clam","Clam",400,800,"Crocodile",None,["ocean"],"oceans, rivers","img/clam"),
 ("conch","Conch",3400,12000,"Crocodile",None,["ocean"],"oceans","img/conch"),
 ("carrot","Carrot",48,48,"Rabbit",None,["land"],"mud","img/carrot"),
 ("orange","Orange",110,350,"Bear",None,["desert"],"hills in desert",None),
 ("cactus_pear","Cactus pear",20,60,"Rabbit","Crocodile",["desert"],"cacti (wiki lists Chicken as lower bound; Chicken is out of roster)",None),
 ("melon","Melon",1000,3000,"Zebra",None,["desert"],"quicksand",None),
 ("melon_slice","Melon slice",660,660,"Fox",None,["desert"],"melons",None),
 ("aloevera","Aloevera",18000,36000,"Crocodile",None,["desert"],"desert",None),
 ("aloevera_leaf","Aloevera leaf",70,450,"Mouse",None,["desert"],"aloevera",None),
 ("cactus","Cactus",4000,105000,"Rhino",None,["desert"],"desert",None),
 ("meat_small","Small meat",100,200,"Mouse",None,["land","ocean","arctic","desert"],"death of animals (100 t1, 150 t2, 200 t3+)","img/meat"),
 ("meat_medium","Medium meat",1000,4000,"Fox",None,["land","ocean","arctic","desert"],"death of animals (1K t6, 2K-4K t7+)","img/meat"),
 ("meat_big","Big meat",33000,44000,"Crocodile",None,["land","ocean","arctic","desert"],"death of animals (33K t11, 38K t12, 44K t13+)","img/meat"),
 ("carcass","Carcass",3000,3000,"Hyena",None,["land","ocean","arctic","desert"],"anywhere an animal dies (scavengers only: Hyena, Crocodile, Vulture, Komodo Dragon, T-Rex, Pterodactyl)",None),
 ("egg","Egg",30,30,"Mole",None,["land","arctic"],"ducks",None),
 ("golden_egg","Golden egg",325,325,"Mole",None,["land","arctic"],"ducks",None),
]
out = []
for k, n, lo, hi, a, b, bio, src, spr in F:
    out.append({"key": k, "name": n, "xp": {"min": lo, "max": hi}, "eaterTiers": {"min": T(a), "max": T(b) if b else 17},
                "biomes": bio, "spawnsFrom": src, "client2018TypeId": sprite.get(spr) if spr else None,
                "hitPoints": None, "sources": ["fandom-wiki-food"] + (["2018-client"] if spr and sprite.get(spr) else [])})
(R / "food/food-2020.json").write_text(json.dumps({"_about": "Food types for the 2020 build. Facts from the Fandom Food page (modern game; era unverified). XP at a given tier = linear interpolation min..max across the eater tier range — an ASSUMPTION (wiki gives only the ends). hitPoints unknown. Excluded: volcano/lava items, honeycomb/bees, goose/arctic duck/flytrap mango/chicken (not in the 2020 roster scope).", "food": out}, indent=1, ensure_ascii=False))
# AI creatures: Snail/Lemming/Duck are in the 2018 client roster (ids 45/60/58) but are NOT player tiers on the wiki -> they are AI prey.
AI = [
 {"key": "snail", "name": "Snail", "client2018AnimalId": 45, "biomes": ["ocean"], "xp": {"min": 4000, "max": 10000}, "eaterTiers": {"min": T("Cheetah"), "max": 17}, "behaviour": "slow wander", "flees": False},
 {"key": "lemming", "name": "Lemming", "client2018AnimalId": 60, "biomes": ["arctic"], "xp": {"min": 60, "max": 5000}, "eaterTiers": {"min": T("Rabbit"), "max": T("Deer")}, "behaviour": "wander, flee from larger animals", "flees": True},
 {"key": "chipmunk_ai", "name": "Chipmunk (AI)", "client2018AnimalId": 33, "biomes": ["arctic"], "xp": {"min": 60, "max": 5000}, "eaterTiers": {"min": T("Rabbit"), "max": T("Deer")}, "behaviour": "wander, flee from larger animals", "flees": True},
 {"key": "duck", "name": "Duck", "client2018AnimalId": 58, "biomes": ["land"], "xp": {"min": 1000, "max": 15000}, "eaterTiers": {"min": T("Zebra"), "max": 17}, "behaviour": "wander near lakes, flee; lays eggs", "flees": True},
 {"key": "duckling", "name": "Duckling", "client2018AnimalId": None, "biomes": ["land"], "xp": {"min": 73, "max": 73}, "eaterTiers": {"min": T("Pig"), "max": T("Bear")}, "behaviour": "follows duck near lakes", "flees": False},
]
for a in AI: a.update(speed=None, fleeRadius=None, hp=None, sources=["fandom-wiki-food"] + (["2018-client"] if a["client2018AnimalId"] else []))
(R / "food/ai-creatures-2020.json").write_text(json.dumps({"_about": "AI creatures (prey). Speeds/flee radii/hp are NOT recoverable: null here, reconstructed defaults live in food/src/ai.ts and are labelled. Snail/Duck/Lemming being AI explains their absence from the wiki player tiers (shared/data/roster-2020.json guessed tiers for them: superseded).", "creatures": AI}, indent=1))
print(len(out), "food types;", len(AI), "AI creatures;", sum(1 for f in out if f["client2018TypeId"]), "linked to 2018 client ids")
