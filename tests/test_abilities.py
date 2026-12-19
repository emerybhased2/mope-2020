import json, pathlib, unittest
R = pathlib.Path(__file__).resolve().parents[1]
def load(p):
    with open(R / p, encoding="utf-8") as f: return json.load(f)
class T(unittest.TestCase):
    def setUp(self):
        self.a = {x["animal"]: x for x in load("shared/data/abilities-2020.json")["animals"]}
        self.roster = load("shared/data/roster-2020.json")["animals"]
    def test_one_entry_per_roster_animal(self): self.assertEqual(len(self.a), len(self.roster))
    def test_known_abilities(self):
        for n, tag in (("Mole", "dig"), ("Rabbit", "hide"), ("Lion", "stun"), ("Cobra", "poison"), ("Dragon", "fly")):
            self.assertIn(tag, self.a[n]["tags"], n)
        self.assertEqual(self.a["Cheetah"]["cooldownSec"], 8.0)
    def test_no_invented_numbers(self):
        self.assertTrue(all(x["values"] is None for x in self.a.values()))
    def test_every_entry_has_a_source_or_is_flagged(self):
        for x in self.a.values(): self.assertTrue(x["sources"] or x["animal"] in ("Lemming",), x["animal"])
if __name__ == "__main__": unittest.main()
