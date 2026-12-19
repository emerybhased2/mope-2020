# Task 21 — Sandbox world administration

Status: **Done** (commands + engine hooks; UI is the Task 24 dashboard). Same control API/auth as Tasks 19-20.

## Commands
| Route | Body | Effect |
|---|---|---|
| `GET /world` | – | Generation config, biome rectangles, object counts, environment, food totals by biome/type, spawnable food types, AI by type |
| `POST /world/generate` | partial `{seed, width 3000-20000, height 3000-20000, desert, counts:{hills,mud,lakes,arcticLakes,berrySpots 0-2000}}` | Rebuilds the world from the merged config. Rules, per-animal config and environment survive; players are disconnected and reconnect. Invalid patch → 400, nothing changes. `POST /reset {seed?}` is the same with the config unchanged. |
| `POST /environment` (+`/reset`) | `foodRespawnSeconds 1-3600`, `mudSpeed 0.05-2`, `foodEnabled` | Engine settings (`Game.env`); defaults equal the old constants (30 s, 0.6, on) |
| `POST /biome/food` | `biome, multiplier 0-10` | Per-biome food density (0 = no food and no respawn). Re-scatters **all** food with fresh ids, so hand-placed food is lost |
| `POST /food/spawn` | `type, count 1-500, x,y,radius` or `biome` | Places food; replicated to clients in view |
| `POST /food/clear` | `type?`, `biome?` | Removes matching food (everything if neither) |
| `POST /food/rescatter` | – | Fresh standard scatter (respecting biome multipliers) |
| `POST /ai/population` | `perBiome {ocean,arctic,land,desert 0-200}` | Replaces AI creatures |

## Engine changes (shared with normal servers)
`Game.env` (read for mud speed and food respawn), `addFood`, `removeFoodWhere`, `rescatterFood`, `setAi`; `spawnFood(world, seed, mul)` gained an optional density multiplier (default 1 → unchanged output; food tests pass). Normal servers never call these.

## Notes
- Biomes themselves are not individually movable: the layout (arctic top, oceans at the sides, land centre, desert bottom — owner-confirmed) is generated from width/height/desert; "biome controls" are desert on/off, world size, and per-biome food and AI density.
- Respawn only returns food to the biome it was eaten in; changing density mid-game takes effect via rescatter.

## Verification
server 35 tests (6 new in `world-admin.test.ts`: info, generate validation/persistence, respawn timing/enable/mud, food spawn/clear + client replication, biome multiplier, AI population); food 4, world-generation 5; `tests/sandbox-integration.mjs` extended (info, environment, food, biome, generate with a live player kicked, reset); real-client E2E still passes.

## Not done
Editing individual hills/mud/lakes/rivers, moving biome boundaries, saving named world presets (Task 23).
