# repositories/ — research material (NOT production code)
Production code lives in the top-level modules (client/, servers/, …). Nothing here is imported at runtime.
Pinned commits, licenses and the reason each source was kept or rejected are below; Task 5 does the deep compatibility analysis.

| Dir | Upstream @ commit | Date | License | In git? | Verdict |
|---|---|---|---|---|---|
| `aasb13-mope-io/` | github.com/aasb13/mope-io @ e8992da | 2026-06 | MIT (© 2026 aasb13; covers its code only) | **Yes**, minus `assets/deobf.js` + `assets/gameAssets/downloads/` (Mope's proprietary content) | Keep. Packet IDs/structures (`src/userscript/network`, `structures`) = **2026** protocol; usable as a *reference*, must be verified against 2018/2020 behaviour. |
| `imarealmexican-mope-io/` | github.com/imarealmexican/mope.io @ 8ca225e | 2017-04 | **none** (all rights reserved by default) | **No** (pointer only; `./fetch_repositories.sh`) | Keep locally for reading only. 2017 client, older than our 2018 baseline. Cannot redistribute. |
| `historical-private-servers/goldendr-universalmope/` | github.com/GoldenDr/universalmope @ 2fb3d83 | 2021-09 | Apache-2.0 (`LICENSE.MD`; README asks for credit) | **Yes** | Keep — best server reference (quadtree, map, food, collisions, abilities, packet writer). 2021 protocol; no client included. |
| `roams-bettermope/epic43110-epic-modpack/` | github.com/Epic43110/epic-modpack @ bea6b05 | 2022+ | **none** | **No** (pointer only) | Only "BetterMope" material found; a userscript for the modern client. Not an architecture source. |
| `mopeio-local-research/` | krkika.itch.io/mopeio-local | 2023 | proprietary download, no source | notes only | Behavioural reference only. |

## Rejected (cloned, reviewed, deleted)
- `pxmodpack/mope.io` (2021): copy of the live page + UI bundle, no `client.js`, no license, README "stole that in 2 seconds".
- `iRaul50/Mope.io-hack` (2019): README only; cheat — not integrating.
- `FlOwwOlf40/mope` (2018): .bat launcher + ini only.
- `timsa720121981-dev/Mope.io`: empty repository.
- `neonnd/mope.io-bots`: excluded by project rules; never cloned.

## Rules
1. Don't commit unlicensed or proprietary content. 2. Keep upstream LICENSE files beside code. 3. Reuse needs a note in the consuming module citing source + commit.
