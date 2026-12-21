# mopeio-2020 — Java port of the backend services

A multi-module Maven build (Java 21) that is being ported **module by module** from the Node/TypeScript services.
The browser client stays JavaScript (`client/`); the Java services keep the same wire protocol, so the existing client works unchanged.

Run everything: `cd java && mvn test`

| Module | TypeScript source | Status |
|---|---|---|
| `world-generation` | `world-generation/` | **Ported.** Bit-exact with the TS generator (mulberry32 RNG, both layouts, map block bytes) — `GoldenParityTest` |
| `food` | `food/` | **Ported** (food spawn, XP, AI creatures) — `FoodParityTest` |
| `common` | (repo-root + shared JSON data loader) | **Done** |
| `gameplay` | `gameplay/` | **Ported** (tier windows, XP, evolve/upgrade, bites, respawn) — `RulesTest` vs TS golden |
| `modern-protocol` | `modern-protocol/` (codec + protocol; its demo `game.ts` comes with the server) | **Ported** — 1250 random packets across every schema encode to the same bytes as TS (`CodecParityTest`) |
| `server` (game loop, WebSocket, sandbox, control API) | `server/` | **Ported** — wire, engine and session replication byte/state-identical to TS (golden tests); Jetty WebSocket server; sandbox + settings + authenticated control API; the real browser client passes E2E against `java -jar server/target/server-0.1.0.jar` (`JAVA_SERVER=1 node tests/client-vs-server.mjs`) |
| `master-server` | `master-server/` | **Ported** — registry, matchmaking, 2018 binary reply (packets 100/101), HTTP API, WebSocket; tests mirror the TS suite (`MasterTest`) |
| `region-manager` | `region-manager/` | **Ported** — config validation, process supervisor (restart/backoff/crash-loop, graceful drain, rolling restart), admin API; `serverEntry` is the Java server jar (`ManagerTest`, `AdminHttpTest`) |
| `account-server` (live shop) | `account-server/` | **Ported** — accounts, sessions, scrypt (reads Node-made hashes), profile, admin API, live-catalogue shop (daily shelf, bundles, buy-all, infinite wallet); golden parity vs TS shop + HTTP tests (`ShopParityTest`, `AccountApiTest`) |
| `admin-dashboard` | `admin-dashboard/` | planned |

## How parity is kept
Each ported module has a golden file (`src/test/resources/golden-*.json`) written by the TypeScript build.
The Java tests must reproduce it (coordinates to 1e-6, map-info bytes exactly). Regenerate after changing TS behaviour:
see the commit that added them (a short `node -e` script importing `world-generation/dist` and `food/dist`).

The game data files (`food/*.json`, `shared/data/*.json`) are read from the repo root (found via `PROGRESS.md`, or `-Drepo.root=`), so there is one copy of the data.
