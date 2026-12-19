"""Offline tests for asset-fetcher/extract_live_game_data.py (synthetic minified fixture + optional check on the real saved bundle)."""
import importlib.util, json, pathlib, tempfile, unittest
R = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("elgd", R / "asset-fetcher/extract_live_game_data.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
FIX = ("var tl=function(e){return e[e.water=0]=`water`,e[e.berry=1]=`berry`,e[e.cactus=2]=`cactus`,e}({});"
       "nm=[{requiredXP:0,animals:[Y.mouse,Y.shrimp]},{requiredXP:100,animals:[Y.rabbit]},{requiredXP:12e3,animals:[Y.zebra,Y.donkey]}],rm=[];"
       "var zb={water:{minimumTier:1,maximumTier:1/0},berry:{minimumTier:1,maximumTier:2},cactus:{minimumTier:3,maximumTier:17}};")
class T(unittest.TestCase):
    def test_parse_fixture(self):
        p = m.parse({"a.js": FIX})
        self.assertEqual([t["requiredXP"] for t in p["tiers"]], [0, 100, 12000]); self.assertEqual(p["tiers"][2]["animals"], ["zebra", "donkey"])
        self.assertEqual([e["key"] for e in p["foodEnum"]], ["water", "berry", "cactus"])
        self.assertEqual(p["foodsConfig"]["berry"], {"minimumTier": 1, "maximumTier": 2}); self.assertIsNone(p["foodsConfig"]["water"]["maximumTier"])
    def test_derive_per_tier(self):
        per, foods = m.derive(m.parse({"a.js": FIX}))
        self.assertEqual(per[0]["ediblePlantFood"], ["berry"]); self.assertEqual(per[2]["ediblePlantFood"], ["cactus"]); self.assertEqual(per[1]["nextTierXP"], 12000)
        self.assertEqual(next(f for f in foods if f["key"] == "cactus")["firstEdibleAtXP"], 12000)
    def test_per_food_xp_detector(self):
        self.assertEqual(m.per_food_xp_present({"a.js": FIX}, ["berry"]), [])
        self.assertEqual(len(m.per_food_xp_present({"a.js": "x={berry:{xp:5,name:1}}"}, ["berry"])), 1)
    def test_offline_cli_and_refusal(self):
        with tempfile.TemporaryDirectory() as d:
            src = pathlib.Path(d) / "src"; src.mkdir(); (src / "a.js").write_text(FIX); out = pathlib.Path(d) / "out"
            m.main(["--from-dir", str(src), "--out", str(out)]); doc = json.loads((out / "live-game-data.json").read_text())
            self.assertEqual(len(doc["tiers"]), 3); self.assertEqual(doc["perFoodXpInClient"], [])
            (src / "a.js").write_text("nothing here")
            with self.assertRaises(SystemExit): m.main(["--from-dir", str(src), "--out", str(out)])
    def test_committed_evidence_has_17_tiers(self):
        d = json.loads((R / "docs/evidence/live-game-data/live-game-data.json").read_text())
        self.assertEqual([t["requiredXP"] for t in d["tiers"]][:3], [0, 100, 400]); self.assertEqual(len(d["tiers"]), 17); self.assertEqual(len(d["foods"]), 45)
if __name__ == "__main__": unittest.main()
