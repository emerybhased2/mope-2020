# Task 13 — Authoritative game server (Node.js + TypeScript + WebSocket)

## Reuse investigation (details in `docs/TASK-05-REPO-ANALYSIS.md`)
| Candidate | License | Decision |
|---|---|---|
| GoldenDr/universalmope (2021 Node `ws` server) | Apache-2.0 | **Reference only.** Wire layouts differ from the 2018 client (opcode 1, string terminator, worldUpdate); used for world-layout constants (Task 10). No code copied. |
| aasb13/mope-io (2026) | MIT | Naming/semantics reference only; opcode layouts changed. |
| imarealmexican/Mope.io, Epic-Modpack | none | Not used, not committed. |
| neonnd/mope.io-bots | — | Excluded by project rule. |
→ The server is **written from scratch** against the 2018 client protocol, reusing this repo's own world/food/gameplay packages. Wolfpack's production server source was never recovered and is not claimed.

## What exists (`server/`, `npm test`, 7 tests)
- `src/protocol.ts` — big-endian reader/writer, spawn/move decoders, `info` and `spawnResult` encoders (layouts read from the client).
- `src/game.ts` — authoritative 25 Hz simulation: movement toward the client's mouse target (clamped to map), food eating via `gameplay`/`food` rules (XP, upgrade menu trigger), AI creatures, predator-eats-prey on contact with spawn protection, food respawn, deterministic per seed.
- `src/net.ts` — `ws` server: greeting `[1, players, 209]`, ping echo, spectator join → spawn result, Play → spawn result + map block, movement; malformed packets counted and dropped; 1 KB max frame; player cap.
- `src/main.ts` — `PORT` (default 7020), `SEED`.

## Verified end to end
`node tests/client-vs-server.mjs` drives the **real patched 2018 client** in headless Chromium against the **real server** (no mocks): the client lists "Local 1", shows the Play controls only after the server answers, spawns, hides the menu, and renders the minimap/HUD from our generated map block (screenshot: arctic strip, ocean strips, rivers, mud/lake dots, "0 xp (100 xp Next Animal)"), with no page errors.

## Not done yet (Task 14)
- **World updates (s2c opcode 4)**: nothing is streamed per tick, so the client shows an empty field. Also leaderboard, chat, death, upgrade-menu (24), ability opcodes, animal-changed (18).
- Desert is simulated server-side (food, bounds) but the 2018 map block cannot display it (delta #23).
- Constants in `PHYS` (speed, radii, pickup ranges, respawn time) are reconstructed guesses; HP/damage/tail-bite are not simulated; death → respawn flow and XP loss only exist as rules functions.
- Not hardened for production: no rate limiting beyond frame size, no auth, single process.
