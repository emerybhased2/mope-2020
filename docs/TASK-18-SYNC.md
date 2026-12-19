# Task 18 — Multiplayer synchronisation

Status: **Done** for the 2018-protocol game server (`server/`). Physics/collision numbers are reconstructed, not sourced (delta #30).

## What the original client already does (recovered from the 2018 `client.js`)
- **Interpolation is client-side.** Every updated object keeps `ox/oy → nx/ny` and is linearly interpolated over `Ee = 0.175 s` (`moveUpdate`, radius eases 10 %/frame, camera over 0.2 s). The server therefore only has to send *authoritative positions at a steady cadence* — there is no client prediction and no sequence/ack in protocol v209.
- Spawn/despawn: "newly visible" and "removed" records (opcode 4), and the client logs an error for updates to unknown ids — so the server must never update an id it has not announced.

## Server side (this task)
| Concern | Implementation |
|---|---|
| Send rate | Simulation 25 Hz; world updates every `netEvery` ticks (env `NET_EVERY`, default 4 → 6.25 Hz = 160 ms < the client's 175 ms window, so motion never stalls). Staggered per player by id. Death, level-up and first packet are sent immediately. |
| Spawn/despawn | Per-connection `known` set; diff each send → added / updated / removed. Skipped ticks are folded into the next diff. |
| Edge flicker | Hysteresis: objects appear inside `R` (1800) and are removed only beyond `1.15 R`. |
| Collisions | Server-authoritative, run after movement each tick: hills solid (push to rim), mud slows ×0.6, neutral pairs (neither can eat the other) pushed apart below 0.7 × sum of radii, prey/predator pairs do not push (predator eats), clamp to map. Clients only see resulting positions. |
| Consistency | Replica test decodes every packet with a port of the client parser, for two clients, and checks positions/names/ghosts. |

## Bugs found by this task
- **Encoder bug (real):** the 2018 client always reads two extra bytes (angle, specType) for object type 21 (arctic berry) and 64, and a specType byte for 56/57. Our encoder omitted them, so any player near arctic berries would desync. Fixed in `server/src/wire.ts`; guarded by the multiplayer test.
- `main.ts` ignored `MAX_PLAYERS` (capacity only registered with the master, never enforced); now passed to `GameServer`.
- Zero-distance collision (entity exactly at a hill centre / identical positions) produced no push; fixed.

## Verification
`cd server && npm test` → 18 tests (11 earlier + 7 in `test/multiplayer.test.ts`: two-client convergence, despawn on death/leave, hysteresis, peer push-apart, predator exemption, hill/mud, send-rate gating over a real socket). `node tests/client-vs-server.mjs` (real client) still passes.

## Not done / open
Lag compensation, client prediction (not in the 2018 protocol), bandwidth delta-compression of unchanged positions, collisions for AI creatures, tail-bite/HP combat. The modern-protocol server (`modern-protocol/`) was not changed.
