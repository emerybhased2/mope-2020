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
| `admin-dashboard` | `admin-dashboard/` | **Ported** — authenticated UI/API proxy (CSRF, allow-lists, audit, secrets never reach the browser), serves the existing `admin-dashboard/public` UI; tests mirror the TS suite (`DashboardTest`) |

## How parity is kept
Each ported module has a golden file (`src/test/resources/golden-*.json`) written by the TypeScript build.
The Java tests must reproduce it (coordinates to 1e-6, map-info bytes exactly). Regenerate after changing TS behaviour:
see the commit that added them (a short `node -e` script importing `world-generation/dist` and `food/dist`).

The game data files (`food/*.json`, `shared/data/*.json`) are read from the repo root (found via `PROGRESS.md`, or `-Drepo.root=`), so there is one copy of the data.

## Running the Java services

`mvn -q package` builds a runnable fat jar per service (`<module>/target/<module>-0.1.0.jar`; the game server is `server/target/server-0.1.0.jar`).
The services use the same environment variables as the Node ones (see each `Main`). They read shared data (`shared/data/*.json`, `food/*.json`, schemas)
from the repository, so run them from inside the checkout or set `REPO_ROOT`.

Verified together: master (`PORT_WS`, `PORT_HTTP`) <- game server registers/heartbeats <- account server (`ACCOUNT_URL`), and the real browser client
against the Java game server (`JAVA_SERVER=1 node tests/client-vs-server.mjs`). The live Sevalla deployment is still the Node build.

## 2020-protocol server (real 2020 client)
`io.mope2020.server.p2020.Main2020` serves the **2020 client's** wire protocol (`docs/PROTOCOL-2020.md`) on top of the same game engine (`PORT` default 8020):
`REPO_ROOT=$PWD java -cp java/server/target/server-0.1.0.jar io.mope2020.server.p2020.Main2020`. `Codec2020` is byte-for-byte checked against the TypeScript codec (`golden-p2020.json`),
and `JAVA_SERVER=1 node tests/client-2020-live.mjs` plays the untouched 2020 `client.js` against it.
