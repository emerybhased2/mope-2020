# Live extraction: foods and XP threshold per tier

Script: `asset-fetcher/extract_live_game_data.py` (new). Run result (live mope.io, gameVersion 2.2.1, 35 public JS files, 0 failed requests):
`docs/evidence/live-game-data/live-game-data.json` + `tiers-and-foods.txt`; derived `shared/data/tier-xp.json` (`shared/tools/build_tier_xp.py`).

## Found in the live client (all in `c/DVpe_pLQ.js`)
- **XP to reach each of the 17 tiers:** 0 · 100 · 400 · 1K · 2K · 4K · 12K · 25K · 40K · 60K · 90K · 145K · 350K · 650K · 1M · 5M · 10M (plus the animals of each tier).
- **45 foods** (enum) and for each its **minimum/maximum tier that can eat it** (e.g. berry 1–8, mushroom 4–17, red mushroom 6–17, cactus 12–17, date 1–9).
- Per-tier list of edible foods (`tiers-and-foods.txt`).

## NOT in the client
**XP gained per food item** — the food classes are empty shells; amounts are computed on the server. The script searches all 35 files and finds none
(`perFoodXpInClient: []`). The only sourced per-food XP we have remains the wiki ranges in `food/food-2020.json`. Getting true values would need
the server (not public) or measuring XP gain in a live game session (not attempted: that would mean playing against the production service).

## Cross-check with the wiki thresholds
15 of 17 tier thresholds agree exactly between the live client and the wiki animal pages. Differences: **tier 2** (live 100, wiki 150), **tier 6** (live 4,000, wiki 5,000).
**Tier 2 = 150 is confirmed by the project owner** (the wiki was right, the 2026 client changed it; client patch C5 sets the pre-server default to 150). **Tier 6 = 5,000 is also confirmed by the owner** (live 2026 says 4,000). All 17 tier thresholds are now settled for 2020.

## Caveat
Live data is the 2026 game: it includes foods that postdate 2020 (e.g. cake, cookie, gift, pepper, gem, coin, mango, ostrich egg) and its eater-tier ranges are today's
(they differ from the wiki in places, e.g. berry max tier 8 here vs Zebra=7 on the wiki). The food list for the 2020 build stays the curated `food/food-2020.json`.
