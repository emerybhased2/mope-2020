# Task 14 — Client/server protocol and synchronisation

**Scope:** reconstruct the wire protocol the *baseline (2018) client* speaks, implement the server side (world updates, entity replication, HUD, upgrade menu, death), and verify it.
No 2020 client exists (Task 2), so **the 2020 wire format is unknown**; what is implemented is the 2018 protocol, which is the only readable ground truth. The full byte layouts are in
`shared/protocol/baseline-2018.json` (`decodedInTask14`).

## Implemented (`server/src/{protocol,wire,session}.ts`)
| Direction | Opcode | Content |
|---|---|---|
| s2c | 1 | server info (players, version 209) |
| s2c | 2 | spawn result (+ map-layout block for playing) |
| s2c | **4** | **world update**: camera, HUD (water/XP/XP%), new / updated / removed objects, per-connection interest management (view radius 1800) |
| s2c | 8, 10 | leaderboard (top 10 + own rank), player count — every 2 s |
| s2c | 14 | death (reason, XP kept for respawn) |
| s2c | 18 | own animal changed: type, own entity id, XP for next animal, predator / prey / tail-bitable animal lists and edible object types (from `gameplay` windows + `food` rules) |
| s2c | 24 | upgrade menu (client-compatible choices) and close (mode 5) |
| c2s | 2, 5, 24, 255 | spawn/play, mouse target, pick upgrade, ping; 17/19/20/21/28 are accepted and ignored |

Replication: statics (biome rectangles, beaches, rivers) once; hills/mud/lakes/food when within view; animals (players + AI) every tick; removal when leaving view or eaten.
Objects the 2018 client cannot draw are never sent: desert (no object type), foods without a 2018 object id (plankton, dates, cactus …), animals with provisional ids ≥ 1000 (desert line). Upgrade menus offer only client-compatible animals.

## Verification
- `cd server && npm test` — 11 tests. `test/sync.test.ts` contains a **line-by-line port of the client's readers** (`R`, `worldUpd_read*`, opcodes 8/10/14/18/24, BitGroup) and requires each packet to be consumed *exactly* across a 60-tick session, plus upgrade/death/respawn flows.
- `node tests/client-vs-server.mjs --screenshot out.png` — real patched client ↔ real server: renders biomes, lakes, mud, food, own Mouse, AI creature, leaderboard ("1. E2E (15)") and HUD "15 xp (150 xp Next Animal)" (the owner-confirmed tier-2 threshold travels through opcode 18).

## aasb13/mope-io as reference (MIT, 2026 client)
Opcode numbers for death (14), animal-changed (18), leaderboard (8), upgrade menu (24), chat (19), keep-alive (255), spectate etc. are stable, but layouts grew: 18 adds species/sub-species u16, change-state, session state, two ability-type u16 fields before the four lists; 14 adds coins label, rank, killer name, play time, kills, max XP, 1v1 wins; handshake (c2s 1) carries magic, game version, viewport, scale, session id; server info is opcode 2. These are **2026** formats and were *not* backported to the 2020 server; they only confirm which fields exist and how the four animal lists evolved.

## Not done / unknown
- Real 2020 wire format (version number, handshake, 2019–2020 additions such as login, skins, coins, graphics options): **unrecoverable**; the page's 2020-only UI is inert (Task 7, deltas #15–16).
- Implemented since: chat (19, sanitised, 1 msg/s, view-radius delivery), heading angle, desert object (type 70), account handshake (c2s 250), packet rate limit.
- Abilities (c2s 20/21/28, HUD ability blocks, status effects, opcode 23 messages), tail-bite messages, water/oxygen, hit points, hiding holes, spectator camera updates: not implemented (no recovered 2020 values).
- Animal angle is sent as 0 (no heading simulation yet); AI creatures are drawn with the client's default "mope.io" label; no per-object hp bars.
- Interest management is a simple radius; no delta compression, no rate limiting, no auth.
- Desert biome cannot be displayed by the 2018 object set (delta #23): needs a client extension.
