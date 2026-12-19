import json, pathlib, unittest
R = pathlib.Path(__file__).resolve().parents[1]
def load(p):
    with open(R / p) as f: return json.load(f)
class T(unittest.TestCase):
    def setUp(self):
        self.a = {x["id"]: x for x in load("shared/data/evolution-2020.json")["animals"]}
        self.base = {x["id"] for x in load("animals/animals-2018.json")}
        self.wiki = load("shared/data/tiers-wiki.json")["animals"]
    def test_ids_match_roster(self): self.assertEqual(set(self.a), self.base)
    def test_tiers_in_range_and_contiguous(self):
        tiers = {x["tier"] for x in self.a.values() if x["tier"]}
        self.assertEqual({w["tier"] for w in self.wiki}, set(range(1, 18)))
        self.assertTrue(tiers <= set(range(1, 18)))
        self.assertTrue(all(1 <= t <= 17 for t in tiers))
    def test_matches_wiki(self):
        for w in self.wiki:
            if w["id2018"]: self.assertEqual(self.a[w["id2018"]]["tier"], w["tier"], w["name"])
    def test_every_tier_has_a_next(self):
        t = {x["tier"] for x in self.wiki}
        self.assertTrue(all(n + 1 in t for n in range(1, 17)))
    def test_unplaced_are_explicit(self):
        self.assertEqual(sorted(x["name"] for x in self.a.values() if x["tier"] is None), ["Duck", "Lemming", "Snail"])
if __name__ == "__main__": unittest.main()
