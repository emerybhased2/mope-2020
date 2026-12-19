# Task 20 — Sandbox animals: spawning, selection, evolution, configuration

Status: **Done** (commands + engine hooks; UI is the Task 24 dashboard). Builds on Task 19; same engine, same control API (`SANDBOX_SECRET`, loopback).

## Commands (`server/src/sandbox.ts`, routes in `control.ts`)
| Route | Body | Effect |
|---|---|---|
| `GET /animals` | – | Whole roster: tier, biome, `xpToEnter`, `xpToEvolve`, `evolvesInto`, `clientVisible` (can the 2018 client draw it), active `mods` |
| `POST /spawn` | `animal, count 1-50, near? / x,y?, behavior idle\|wander` | Spawns **bots**: ordinary engine entities without a connection. They eat, grow, auto-evolve, get eaten (and then disappear), and are replicated to players exactly like players. Max 400 entities. |
| `POST /despawn` | `{id}` or `{all:true}` | Removes bots only (never real players) |
| `POST /animal/select` | `id, animal` | Turns player/bot `id` into that animal at the XP it would have on entering that tier |
| `POST /animal/evolve` | `id, animal?, force?` | Evolves one step now (XP threshold ignored); `animal` must be a legal evolution unless `force` |
| `POST /animal/devolve` | `id` | One step back (parent found from `upgradesFrom` or reverse `evolvesInto`) |
| `POST /animal-config` / `/reset` | `animal, speedMul 0.1-10, radiusMul 0.25-8` | Per-animal speed and body-size multipliers, read by movement, eating range, collisions and replication (`Game.speedFor/radiusFor`). Neutral values remove the override. They survive a world reset. |

## Notes / reconstruction
- Entry XP: the recovered progression data has `xpToEnter: null` for tiers 2-5 and empty `upgradesFrom`; sandbox derives them from the parent's `xpToEvolve` (e.g. Rabbit enters at 150, matching the owner-confirmed value). Normal-mode `chooseUpgrade` is untouched.
- `clientVisible=false` animals (desert additions) can be selected, but the 2018 client falls back to drawing a Mouse sprite (delta #23).
- Bots wander by picking a random target 200-900 units away every 3 s (our design); they are excluded from the player count packet.
- Per-animal tuning replaces nothing in normal mode: with no overrides every value reduces to the tier formulas, and the identical-engine test from Task 19 still passes.

## Verification
`cd server && npm test` → 29 tests (6 new in `animals.test.ts`: roster, spawn validation/placement/replication/player-count, wander and death cleanup, select/evolve/devolve incl. animalChanged packet, per-animal config effects, reset persistence). `tests/sandbox-integration.mjs` extended: spawn/despawn/select/evolve/config over HTTP against a live sandbox with a real WebSocket player. Real-client E2E (`tests/client-vs-server.mjs`) still passes.

## Not done
Bot AI beyond wandering (no hunting/fleeing), editing XP thresholds/HP/abilities per animal (Task 23 settings), custom animal definitions with new art.
