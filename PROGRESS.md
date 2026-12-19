# mopeio-2020 progress
| # | Task | Status |
|---|------|--------|
| 1 | Select 2020 snapshot | **Done** — Arquivo.pt 20201203172055 (decided: one capture suffices) |
| 2 | Recover original files | **Partial** — 27 files + manifest; no 2020 client.js exists; 2018-04-21 client.js stored as code baseline in original/baseline-2018-client/ (owner decision A) |
| 3 | Asset fetcher | **Done (tool)** — fetch_assets.py + fetch_live_js.py, 6 offline tests pass. Result: s3.mope.io exposes nothing public (403); live site has only modern assets |
| 4 | Repositories | **Done** — organized under repositories/ with pinned commits, license verdicts, 2 licensed repos committed, 2 unlicensed as pointers, 4 rejected (repositories/README.md). Roams.io/BetterMope: no source exists publicly |
| 5 | Repository analysis | **Done** — tested against 2018 client; verdicts in docs/TASK-05-REPO-ANALYSIS.md; protocol facts in shared/protocol/baseline-2018.json |
| 6 | Game data extraction | **Partial** — animals(59)/abilities(37)/object types(61) extracted reproducibly + stack documented; evolution tree, tier 1–12, stats, food values, biome/map config NOT recoverable from client (docs/TASK-06-GAME-DATA.md) |
| 7 | Client interface | **Partial** — patched 2018 baseline + 2020 page boots and sends spawn in headless test (tests/client-boot.mjs passes); 2020-only UI inert; 36 sprites unobtainable; see docs/TASK-07-CLIENT.md |
| 8 | Animals & evolution | **Partial** — tiers/biomes from Fandom wiki (93 animals, 17 tiers; `shared/data/tiers-wiki.json`, raw in docs/evidence/fandom-tiers) applied to the 2018 roster; 5 tests pass. Roster decided: `shared/data/roster-2020.json` = 59 (2018) + 16 desert + Giant Scorpion = 76 (3 tests pass). Open: upgrade edges (rule only), stats/XP, real desert ids, Snail/Duck/Lemming tiers (guessed) |
| 9 | Abilities | **Partial** — `shared/data/abilities-2020.json` (76 animals: key, tags, cooldown where known, descriptions) + generator + 4 tests; all numeric values (damage/duration/range) unknown → null; see docs/TASK-09-ABILITIES.md |
| 10 | World generation | **Partial** — `world-generation/` TS generator (seeded, 5 tests pass) + 2018 map-block encoder; desert at bottom (owner-confirmed, exact size unsourced); river/object parameters reconstructed; see docs/TASK-10-WORLD.md |
| 11 | Food & AI creatures | **Partial** — 33 food types + 5 AI creatures (data from wiki, linked to 2018 ids where possible), TS spawn/XP/AI-step module, 4 tests; densities/AI constants reconstructed; Snail/Duck/Lemming reclassified as AI; see docs/TASK-11-FOOD-AI.md |
| 12 | Core mechanics | **Partial** — sourced XP thresholds, upgrade edges, predator/prey windows (`shared/data/progression-2020.json`) + `gameplay/` TS rules (relation, XP/evolve, bites, tail bite, respawn), 7 tests; HP/damage and death-XP rule unsourced; see docs/TASK-12-MECHANICS.md |
| 12b | Live tier XP / food extraction | **Done (live data)** — `asset-fetcher/extract_live_game_data.py` + evidence + `shared/data/tier-xp.json`; 17 tier thresholds and 45 foods with eater tiers; per-food XP not in client; see docs/TASK-12b-LIVE-TIER-XP.md |
| 13 | Game server | **Partial** — `server/` (TS, `ws`, 25 Hz authoritative sim: movement, eating, XP, AI, predator/prey kills), 7 tests + real-client↔real-server E2E (`tests/client-vs-server.mjs`) pass; no per-tick world updates yet (Task 14); see docs/TASK-13-SERVER.md |
| 14 | Protocol & sync | **Partial** — 2018 world-update/object/HUD/18/14/24/8/10 protocol decoded + implemented (`server/`), 11 server tests incl. exact-consumption client-parser port; real client renders our world (screenshot-verified); 2020 wire format unrecoverable; abilities/chat/status effects missing; see docs/TASK-14-PROTOCOL.md |
| 15–30 | — | Not started |
