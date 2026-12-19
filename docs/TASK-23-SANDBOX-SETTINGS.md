# Task 23 — Configurable sandbox settings

Status: **Done**, with one stated limitation (abilities are stored but not yet enforced because the engine implements no abilities).

## One settings document (`server/src/settings.ts`)
```
{ version: 1,
  rules:       { paused, peaceful, xpMultiplier 0-1000, invulnerable },
  environment: { foodRespawnSeconds 1-3600, mudSpeed 0.05-2, foodEnabled, biomeFoodMul {biome: 0-10} },
  gameplay:    { spawnInvulnSeconds 0-60, predationRange 0.1-3, bodyOverlap 0-1.5, viewRadius 600-4000, foodXpMultiplier 0-100, foodXp {foodKey: 0-100} },
  animals:     { "Mouse": { speedMul 0.1-10, radiusMul 0.25-8 } },
  abilities:   { "<id>": { enabled, cooldownMul 0-100, durationMul 0-100 } },   // the 37 recovered 2018 abilities
  server:      { netEvery 1-25, maxPlayers 1-1000 } }
```
- `GET /settings` → current document, defaults, ability list. `POST /settings` deep-merges a patch (`null` removes a map entry); **validation is strict and atomic**: unknown keys, wrong types or out-of-range values → 400 and nothing changes. `POST /settings/reset` restores defaults.
- Defaults reproduce the constants they replace (a test asserts live == defaults), so a default sandbox still equals a normal server.
- **Presets**: `GET /settings/presets`, `POST /settings/presets/{save,load,delete} {name}` (names `[\w-]{1,40}`); loading applies a full document, so anything missing returns to default. Stored as JSON in `SANDBOX_DATA` (region manager sets `<sandboxDataDir>/<instanceId>`, default `./sandbox-data/<id>`).
- **Persistence**: every change autosaves `current.json`; the control API restores it at start (a corrupt file is ignored). Verified across a managed restart.
- Settings survive `generate`/`reset` (world generation config itself stays under Task 21 and is not part of presets).

## New engine hooks (neutral by default)
`Game.gameplay` (spawn invulnerability, predation reach, body overlap, view radius, food XP multipliers) read by join/eat/predation/collision/replication; `GameServer.setNetSettings` for send interval and capacity (live).

## Limitation
`abilities` settings are validated, saved, listed and audited, but **nothing reads them yet**: the 2020 abilities (digging, charge, etc.) are not implemented in the engine (Task 9 holds the recovered list/data only). `GET /settings` returns `enforcedAbilities: false` so tools can show that.

## Verification
server 49 tests (8 new in `settings.test.ts`: defaults equality, cross-section apply reaching the engine incl. food XP ×30 and view radius, null/neutral handling, 13 strict-validation cases with atomicity, biome rescatter/reset, presets, autosave+restore+corrupt file, persistence across generate); region-manager 10 (env carries `SANDBOX_DATA`); integration: HTTP settings, preset save, managed restart restores `maxPlayers 12`.
