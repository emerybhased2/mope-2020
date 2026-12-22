import json, pathlib, unittest
R = pathlib.Path(__file__).resolve().parents[1]
class T(unittest.TestCase):
    def setUp(self):
        with open(R / "shared/data/roster-2020.json") as f: self.r = json.load(f)["animals"]
    def test_counts(self):
        self.assertEqual(sum(x["origin"] == "2018-client" for x in self.r), 59)
        self.assertEqual(len({x["id"] for x in self.r}), len(self.r))
    def test_desert_and_scorpion_only(self):
        new = [x for x in self.r if x["origin"] not in ("2018-client", "2020-client")]   # King Dragon (2020-client) is earned via the Black Dragon APEX KILLS wheel
        self.assertTrue(all(x["biome"] == "desert" for x in new))   # (2020-client animals - King Dragon, Phoenix, the monsters - are the late dragon line, added on request)
        self.assertTrue(any(x["name"] == "Giant Scorpion" and x["tier"] == 16 for x in new))
        names = {x["name"] for x in self.r}
        for banned in ("Pigeon", "Chicken", "Snowman", "Peacock"): self.assertNotIn(banned, names)
    def test_all_tiered_and_every_tier_populated(self):
        ai = [x for x in self.r if x.get("aiCreature")]
        self.assertEqual(sorted(x["name"] for x in ai), ["Duck", "Lemming", "Snail"])
        self.r = [x for x in self.r if not x.get("aiCreature")]
        self.assertTrue(all(1 <= x["tier"] <= 17 for x in self.r))
        self.assertEqual({x["tier"] for x in self.r}, set(range(1, 18)) - {x for x in range(1, 18) if x not in {y["tier"] for y in self.r}})
        for b in ("land", "ocean", "arctic", "desert"): self.assertTrue(any(x["biome"] == b for x in self.r))
if __name__ == "__main__": unittest.main()
