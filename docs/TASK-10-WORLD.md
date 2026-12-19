# Task 10 — World generation

`world-generation/` — TypeScript, seeded and deterministic (`generateWorld({seed,width,height,desert,counts})`), plus
`encodeMapInfo()` for the map block the 2018 client reads on spawn. Test: `cd world-generation && npm i && npm test` (5 tests).

## Evidence used
| Fact | Source |
|---|---|
| Map size is server-sent (two u16) | 2018 client (opcode 2) |
| Layout block: ocean width, arctic width/height, water rects, lava/water/mud/ice/… circles | 2018 client function `H` (read from beautified code; format documented in `src/mapinfo.ts`) |
| 9000×8000 default; ocean strips 2000 wide; arctic = top band H/4; land between; 2 rivers 300 tall; mud/lakes/hills counts (15/5+3/300); lakes near rivers | GoldenDr/universalmope (Apache-2.0; algorithm only, no code copied) |
| Biome ids/colours: land #09992F, water #007ec0, arctic grey | 2018 client constants |

## Reconstructed (NOT archived) — do not treat as fact
1. **Desert placement — CONFIRMED by the project owner: the desert covered the bottom of the map.** Implemented as a full-width band (H/4 tall, mirroring the arctic); land and the two ocean strips occupy y 2000–6000. Exact band height is still unsourced. `desert:false` reproduces the universalmope/2018 shape.
2. River y positions (25%/75% of land height) re-fitted from universalmope's 3500/6500 because of the desert band.
3. Circle radii for mud/lakes/hills, berry-spot count, and spawn zones are plausible values, not sourced.
4. Map size in Dec 2020 unknown (9000×8000 is a 2021 hobbyist value).
5. The 2018 map block cannot carry the desert; the 2020 protocol (Task 14) needs a new field → delta #23.

## Known limits
Volcano/lava (2021 universalmope feature) deliberately absent; `encodeMapInfo` sends 0 lava. Encoder is verified for header and length only — a round-trip against the real client parser happens in Task 14 integration tests.
