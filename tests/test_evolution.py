import json, pathlib, unittest
R = pathlib.Path(__file__).resolve().parents[1]
class T(unittest.TestCase):
    def setUp(self):
        self.a = {x["id"]: x for x in json.load(open(R/"shared/data/evolution-2020.json"))["animals"]}
        self.base = {x["id"] for x in json.load(open(R/"animals/animals-2018.json"))}
    def test_ids_match_roster(self): self.assertEqual(set(self.a), self.base)
    def test_edges_valid_and_ascending(self):
        for x in self.a.values():
            for p in x["upgradesFrom"] or []:
                self.assertIn(p, self.a, x["name"])
                self.assertLess(self.a[p]["tier"], x["tier"], f'{x["name"]} from {self.a[p]["name"]}')
    def test_reachable_from_start(self):
        starts = {i for i, x in self.a.items() if x["tier"] == 1}
        seen, ch = set(starts), True
        while ch:
            ch = False
            for i, x in self.a.items():
                if x["tier"] and i not in seen and any(p in seen for p in x["upgradesFrom"] or []): seen.add(i); ch = True
        self.assertEqual({i for i, x in self.a.items() if x["tier"]} - seen, set())
unittest.main() if __name__ == "__main__" else None
