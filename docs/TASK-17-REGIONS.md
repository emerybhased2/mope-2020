# Task 17 — Regional game servers, independent instances, lifecycle

Status: **Done** (our own design; no original server/orchestration source was recovered — see delta #29).

## Model
- A **region** is a label (`USA-East`, `Europe`, …) grouping **instances**. An instance = one OS process running `server/` (its own world seed, port, capacity, tick loop and state). Instances share nothing; a crash or restart of one never touches another.
- `region-manager/` reads a validated JSON file (`regions.example.json`), spawns each instance with env `PORT, WSS_PORT, SEED, MAX_PLAYERS, SERVER_ID, SERVER_NAME, SERVER_REGION, PUBLIC_HOST, MASTER_URL, MASTER_SECRET`. The game server registers/heartbeats itself with the master (Task 16), so the manager needs no knowledge of players except through the master.
- Validation: unique ids and ports (incl. WSS ports), ports 1-65535, capacity 1-1000, integer seed, ≥1 region and instance per region.

## Lifecycle (state machine)
`stopped → starting → running → draining → stopping → stopped`; unexpected exit → `crashed` (restart after backoff) → `starting`; too many crashes in the window (default 5/60 s) → `failed` (manual `start` revives).
- **Graceful stop**: `POST /admin/drain` at the master (no new players matched), wait until the master reports 0 players (max `drainTimeoutMs`), SIGTERM (game server deregisters and exits; shutdown capped at 2 s), SIGKILL after `killTimeoutMs`.
- **Rolling restart** of a region: one instance at a time, waits for it to re-register before the next.
- Manager shutdown stops all instances. Instances can be added/removed at runtime.

## Admin API (`PORT` 7530, bearer `ADMIN_SECRET`, binds 127.0.0.1 unless `BIND`)
`GET /instances`, `POST /instances {region, instance, start?}`, `POST /instances/:id/{start|stop|restart}` (`{"graceful":false}` to skip drain), `DELETE /instances/:id`, `POST /regions/:id/rolling-restart`, `GET /health`.

## Run
`cd region-manager && npm i && npm run build && ADMIN_SECRET=… MASTER_SECRET=… node dist/src/main.js regions.json` (master must be running).

## Verification
- `region-manager`: `npm test` → 9 tests (config validation, env isolation, backoff, crash loop, SIGKILL escalation, drain wait/timeout, runtime add/remove) with fake children and fake clock.
- `node tests/region-integration.mjs`: real master + manager + two real game servers in two regions: registration, matchmaking by region, SIGKILL crash → supervised restart (other instance untouched), graceful stop, live add, rolling restart, clean shutdown. Passed.
- Found and fixed along the way: a lingering raw TCP socket kept `server/` from exiting on SIGTERM (now capped).

## Not done
Per-instance game modes, cross-host orchestration (one manager per host; the master already aggregates hosts), autoscaling. Admin dashboard UI is Task 20+.
