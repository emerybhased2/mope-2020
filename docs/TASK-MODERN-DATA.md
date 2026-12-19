# Modern bundle data inside the 2020 page (delta #39)

Requested: "use the 2025 client.js in the 2020 index.html and let it use everything decoded". There is **no single 2025 client.js** (the live client is the modular 2026 Vite bundle; only 2017/2018 `client.js` captures exist). Owner's choice: keep the 2018-based client and **feed it the data decoded from the modern bundle** (not the modern protocol/mechanics).

## What was decoded and where it is used
| Decoded from `c/DVpe_pLQ.js` | File | Used for |
|---|---|---|
| Per-species config table `am` (103 species): biome(s), min/max size, `ability1/2` Cooldown / Duration / InputMode / CancelCooldown, climb flags, `terrainSpeedComfort`, oxygen, subspecies rarities | `shared/data/animals-modern.json` via `shared/tools/extract_modern_animals.mjs` (evaluates only the table literals in a sandbox; nothing typed by hand) | server **ability engine** (`server/src/abilities.ts`) and terrain speed overrides |
| Tier table `nm` (17 tiers, requiredXP, species per tier) | same file | reference only: the project's owner-confirmed 2020 XP values (tier 2 = 150 etc.) are **not** overridden |
| Live store art: `<animal>_classic` skin cards | `client/store-art/` + `store/base-sprites.json` | default sprites for 72 of 76 roster animals (the original sprite files are in no archive; this replaces the circle fallback). Not covered: Desert Rat, Duck, Lemming, Snail |

## Ability engine (closes the "ability numbers" gap of Tasks 9/14)
Client protocol read from the 2018 client: c2s `21`/`20` = press/release `[u8 1|0]` for ability slot 1/2; HUD header bits 1/2 = slot possible, bits 4-6 = slot-1 usable/recharging/active (+ type byte), slot-2 state byte; s2c `25 [slot][u8 seconds*10]` starts the recharge bar; animal flag `usingAbility`.
Server (`Game.abilityInput/stepAbilities/abilityHud`): ready/active/cooldown state per slot, `hold` vs `toggle`, finite / infinite / pulse (missing Duration = 400 ms) durations, `CancelCooldown` (Infinity = cannot be cancelled early), reset on evolve/respawn. Numbers are the decoded ones.
**Reconstructed / not done:** the *effects* of the ~100 abilities (dash, roar, bite, …) live in the unrecovered server; only the timing, HUD, recharge bar and the `usingAbility` flag exist. The second slot is drawn by the 2018 client as "Dive" (it only knows that icon). The Task 23 per-ability sandbox settings remain stored-but-unenforced (they are keyed by 2018 ability ids).

## Terrain
Only the **explicit** overrides in the table are applied (crab 0.34 on land / 0.17 in mud, elephant 0.75 water / 0.8 mud, bear 0.8 water, …); everything else keeps the project's own mud factor. Water = our rivers and lakes.

## Not integrated (and why)
Modern wire protocol, 17-tier mechanics, biome-size and damage rules: owner chose the data-only route; server-side rules are not in the client.

Tests: `server/test/abilities.test.ts` (5), updated client-parser mirror `server/test/replica.ts`, real client E2E (`tests/client-vs-server.mjs`, HUD ability button visible).
