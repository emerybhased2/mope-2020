#!/usr/bin/env python3
"""Build shared/data/abilities-2020.json from the Fandom tier wikitext (docs/evidence/fandom-tiers) + 2018 client upgrade hints.
Only facts are extracted (key, cooldown, passive traits, effect tags); free text is condensed, not copied wholesale.
Run: python3 -I shared/tools/build_abilities.py"""
import json, re, pathlib
R = pathlib.Path(__file__).resolve().parents[2]
def load(p):
    with open(R / p, encoding="utf-8") as f: return json.load(f)
roster = load("shared/data/roster-2020.json")["animals"]
base = {a["id"]: a for a in load("animals/animals-2018.json")}
wiki = {}
for t in range(1, 18):
    w = load(f"docs/evidence/fandom-tiers/tier{t}.json")["parse"]["wikitext"]["*"]
    for blk in w.split("|-"):
        m = re.search(r"'''\[\[([^\]|]+)(?:\|[^\]]*)?\]\]'''<br />(.*?)(?=----|\|\}|\Z)", blk, re.S)
        if m: wiki[m.group(1).lower()] = m.group(2)
def clean(s):
    s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", s); s = re.sub(r"</?code>", "", s)
    s = re.sub(r"\{\{[^}]*\}\}|<[^>]+>|'''?", "", s); return re.sub(r"\s+", " ", s).strip()
TAGS = [("stun", r"\bstun"), ("speed_boost", r"speed boost|sprint|dash|fast"), ("dig", r"\bdig|burrow"), ("hide", r"\bhide|hiding|hole"),
        ("projectile", r"shoot|spit|pellet|fire\b|breath|ink|venom"), ("charge", r"\bcharg"), ("poison", r"poison|venom"), ("fly", r"\bfl(y|ies|ying)\b"),
        ("area", r"nearby|radius|all animals|shockwave|sound wave"), ("bite_drag", r"bite|drag|grab"), ("dive", r"\bdiv(e|ing)"), ("climb", r"climb"),
        ("heal", r"heal|regenerat"), ("knockback", r"knock|kick|thrown|push")]
def parse(txt):
    keys = [k for k in ("W", "S") if re.search(rf"\b{k}\b(?: key| button)?(?= to |\b)", txt) and re.search(rf"(press|pressing|hold|holding|using|use|the|key|click)\s+(the\s+)?{k}\b|\b{k} key|\b{k} to\b", txt)]
    if not keys and re.search(r"special ability|activat(e|es|ing|ed) (its|their|the) ability|when its ability", txt, re.I): keys = ["W"]   # generic activation = main ability key
    cd = re.search(r"(?:cooldown|recharge|every)[^.\d]{0,30}?(\d+(?:\.\d+)?)\s*(?:s\b|sec)", txt, re.I) or re.search(r"(\d+(?:\.\d+)?)\s*(?:s\b|seconds?)[^.]{0,20}(?:cooldown|recharge)", txt, re.I)
    return keys, float(cd.group(1)) if cd else None, [t for t, p in TAGS if re.search(p, txt, re.I)]
OVERRIDE = {"Meerkat": ["W"], "Fennec Fox": ["W"]}   # inferred from "like the Mole, can dig" / named "Whine" ability; flagged inferred
out, missing = [], []
for a in roster:
    name = a["name"]; key = {"Croc": "crocodile", "Stringray": "stingray", "Sea-horse": "seahorse", "The Kraken": "kraken", "The Yeti!": "yeti"}.get(name, name).lower()
    txt = clean(wiki.get(key, "")) if key in wiki else ""
    hint = (base.get(a["id"], {}).get("upgradeText") or "").replace("\n", " ").strip()
    keys, cd, tags = parse(txt + " " + hint)
    inferred = name in OVERRIDE and not keys
    keys = keys or OVERRIDE.get(name, [])
    if not txt: missing.append(name)
    out.append({"animalId": a["id"], "animal": name, "tier": a["tier"], "aiCreature": bool(a.get("aiCreature")), "triggers": keys or None, "cooldownSec": cd, "tags": tags,
                "wikiDescription": txt or None, "hint2018": hint or None,
                "triggerInferred": inferred, "sources": [s for s, ok in (("fandom-wiki-tiers", bool(txt)), ("2018-client", bool(hint))) if ok],
                "values": None})   # damage/duration/range numbers: NOT recoverable from any source; see docs/TASK-09-ABILITIES.md
doc = {"_about": "Per-animal ability facts for the 2020 roster. 'values' (damage, duration, range, stun time) are null: no archived source has them; the server (Task 14) will use documented reconstructed defaults. Wiki describes the modern game (era unverified).",
       "abilityIcons2018": load("abilities/abilities-2018.json"), "animals": out}
(R / "shared/data/abilities-2020.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False))
print(len(out), "animals;", sum(1 for o in out if o["triggers"]), "with key;", sum(1 for o in out if o["cooldownSec"]), "with cooldown; no wiki text:", missing)
