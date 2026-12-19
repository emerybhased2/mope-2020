# Task 6 — Game data extraction & technology stack
Reproduce: `npx prettier@3 --parser babel original/baseline-2018-client/client.js > client.pretty.js` then
`python3 -I shared/tools/extract_2018_gamedata.py client.pretty.js . <path to universalmope tierschoice.js>`.

## Data delivered (all from the 2018 baseline client unless stated)
| File | Records | Contents | Confidence for **2020** |
|---|---|---|---|
| `animals/animals-2018.json` | 59 | id, name, colour, sprite name, upgrade hint text (carries ability hints, e.g. Rabbit "Press W to burrow a hole") | Names/IDs: **medium** — 2020 added animals (see below). Texts may have changed. |
| `abilities/abilities-2018.json` | 37 | ability-type id → label + icon (Dive=100, Jaws Bite=37/46, Stomp=42, Fire=19/30 …) | **medium**; IDs cross-check with universalmope (37 = trex bite) |
| `food/objects-2018.json` | 61 | world-object type id → sprite or "procedural". Sprite-identified: 18 fire, 19 snowball, 23 lillypad, 29 banana, 30 coconut, 31 raspberry, 32 pear, 35 seaweed, 36 starfish, 37 kelp, 38 clam, 39 conch, 40 riverCurrent, 46 healingStone, 48 arcticNut, 49 carrot, 50 watermelon, 51 watermelonSlice, 52/53 meat, 57 spiderWeb, 60 cloudberry, 63 and 21 santa gifts (partial path `img/santa/gifts/`), 64 sleigh, 65 quill | **medium** |
Cross-source: 10 animals carry `tierHint` (tier 13–16) from GoldenDr/universalmope (2021 hobbyist reconstruction): Elephant, Giant Spider, Mammoth, Blue Whale = tier 13; Dragon, T-REX, Kraken, Yeti, King Crab = 14; Black Dragon = 16. **Low confidence**, unverified for 2020.

## What the client does NOT contain (server-side or unrecovered) — OPEN GAPS
- **Evolution tree and tiers 1–12**: the server sends upgrade choices as `(u8,u8)` pairs (opcode 24); the client holds no tree. universalmope covers only apex animals (22 of them, tiers 13–16). **No source recovered.**
- **Per-animal stats** (HP, speed, size, bite damage, XP thresholds): not in the client. universalmope has tier 13–16 values only (XP to next: 500k / 1M / 10M / 30M; max HP 150 / 250 for tiers 15/16; turn speed 28/25/23/20; camera 1.75→1.5) — 2021, hobbyist, **unverified**.
- **Food values / who eats what**: edibility is flagged by the server (`isEdibleOutlined`); values not in the client. universalmope lists food ids per tier (e.g. 50,51,83,82,35,37,32,48,22,24,21) — different numbering than client object types beyond 65, unverified.
- **Biomes & map**: the client receives world width/height as two u16 from the server (opcode 2) so map size is server config. Biome tint constants exist client-side (curBiome 1 and 2 seen in draw code) but the numbering disagrees with universalmope's (land 0 / sea 1 / ice 2 / lava 3), so **not merged**. Water-bar text "LOW Lava" shows a lava mechanic exists in 2018 code. Types 1 and 16 are rectangular land/arctic zones, type 2 is the animal draw call, 12 is the ocean zone (corroborated by universalmope's entity types).
- 34 of 61 object types are drawn procedurally and still **unnamed** (colours/shapes only); Task 7/11 must name them from rendered output.
- IDs 5 and 59 are absent from the client table (unknown).

## 2018 → 2020 evidence found (added to docs/2018-to-2020-deltas.md)
- 2020 snapshot assets include **Scorpion** (`desert/scorpion/giantscorpion`), **Snowman** (`arctic/snowman`), shark variants (tigershark, hammerhead), dragon skin variants, shrimp → desert biome / skin variants not in the 2018 client.
- 2020 skin path scheme `assets/s/1/skins/<biome>/<animal>/<n>/` vs 2018 flat `skins/<name>.png`.
- 2018 client IDs run to 61; 2021 universalmope uses IDs up to 85 → roster grew after 2018 (timing of each addition unknown).
- Sandbox: the **2018 client already has `button_GMsandbox` / `button_GMnormal`**, so a sandbox game mode pre-dates 2020 (relevant to Task 19).

## Technology stack
**Client (2018 code, 2020 page)**: single `client.js` = Browserify bundle (module map `{1:[function(t,a,i)…}`) of ~123 KB minified; **HTML5 Canvas 2D** (`getContext("2d")`, no WebGL/PIXI), jQuery 3.3.1 on the page, Howler audio (`Howl`), `requestAnimationFrame`, `localStorage` for settings/stats, binary WebSocket with a custom `MsgReader/MsgWriter` (big-endian). 2020 page also loads Google Sign-In (`apis.google.com/js/platform.js`), Google ad scripts (`dfp.js`, adblock detector), and is served behind Cloudflare (`/cdn-cgi/` paths in the capture).
**Server (identifiable facts only)**: WebSocket servers on ports 7020/7021 (game) and 7500/7501 (master player counts) on `master1.mope.io` + per-region hosts; protocol version 209 in 2018. The implementation language/framework of Wolfpack's server is **not identifiable** from the client or archive. (Community clones such as universalmope use Node.js + `ws`.)
