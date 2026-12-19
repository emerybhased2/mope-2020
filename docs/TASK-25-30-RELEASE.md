# Tasks 25–30 — testing, performance, Docker, Sevalla, hardening, release

Confirmed scope: 25–28 = testing, optimisation and deployment work; 29–30 = Docker/Sevalla deployment and the final release. Mapping used:

| Task | Scope | Deliverable |
|---|---|---|
| 25 | Testing | `npm run test:all` → `tests/run-all.mjs`; `.github/workflows/ci.yml` |
| 26 | Load testing | `tests/load-test.mjs` |
| 27 | Optimisation | tick metrics (`GameServer.perf`, `METRICS_INTERVAL`), leaderboard once per broadcast, numeric grid keys |
| 28 | Deployment work | `deploy/check-env.mjs`, `deploy/web.mjs` (config.js from env), `deploy/entrypoint.sh`, `tests/deploy-smoke.mjs` |
| 29 | Docker + Sevalla | `Dockerfile`, `docker-compose.yml`, `.env.example`, §Sevalla below (written; not built or deployed) |
| 30 | Final release | README, this document, PROGRESS.md |

## Verified vs not verified
* **Verified here:** all test suites (`npm run test:all`), `tests/deploy-smoke.mjs` which runs `deploy/entrypoint.sh` exactly as the container does (`APP_DIR=repo`): unsafe configs are refused, web server + generated `config.js`, account + master + region manager (spawning a normal and a sandbox game server that registers with master) + dashboard.
* **NOT verified:** `docker build` / `docker compose up` and any Sevalla deployment. The build container had no Docker daemon (client only). The Dockerfile follows the layout the smoke test uses, but treat the first real build as untested; CI has a `docker` job that will catch errors.

## Load results (in-process bots, 25 Hz, budget 40 ms/tick; one core of a cloud VM)
| bots | avg tick | max tick | overruns | out per bot |
|---|---|---|---|---|
| 50 | 8.5 ms | 18.8 ms | 0 | 5.4 KB/s |
| 100 | 13.4 ms | 23.6 ms | 0 | 8.8 KB/s |
Cost is ~linear-plus (view-radius food queries dominate: `nearbyFood`, `buildTick`). Default `MAX_PLAYERS` is 50 per instance; 100 fits the budget with ~3× headroom. Bots here are protocol-level (steering only), not full-behaviour players, so expect real load to be somewhat higher.

## Services (image selects by `SERVICE`)
| SERVICE | Port(s) | Exposure | Required secrets |
|---|---|---|---|
| web | 8080 | public | – |
| master | 7500 (client WS) / 7510 (HTTP API) | 7500 public; 7510 internal | MASTER_SECRET, ADMIN_SECRET |
| account | 7600 | public (CORS-restricted) | INTERNAL_SECRET, ADMIN_SECRET, ALLOWED_ORIGINS |
| regions | 7530 admin API; game 7020/7021… | game ports public; 7530 internal | MASTER_SECRET, ADMIN_SECRET, SANDBOX_SECRET |
| dashboard | 7700 | **private** / behind auth + TLS | DASHBOARD_PASSWORD (+ backend *_ADMIN_SECRET) |

`game` can also run standalone (`SERVICE=game`) but normally the region manager spawns it from `deploy/regions.docker.json`.
Persistent data: `/data` (account DB `ACCOUNT_DB`, sandbox settings `SANDBOX_DATA`).

## Sevalla (untested; follow Sevalla's current docs)
Sevalla builds Applications from a Git repo + Dockerfile. Create one Application per service from this repo, same Dockerfile, differing only in env:
1. **web** — `SERVICE=web`, `PUBLIC_GAME_HOST`, `PUBLIC_MASTER_HOST`, `PUBLIC_ACCOUNT_URL`; port 8080; health check `/healthz`.
2. **master** — `SERVICE=master`, secrets, `ALLOWED_ORIGINS`. Expose 7500 as a TCP/WebSocket port.
3. **account** — `SERVICE=account`, secrets, `ALLOWED_ORIGINS=https://<web domain>`, attach a persistent disk at `/data`, `ACCOUNT_DB=/data/accounts.json`.
4. **regions** — `SERVICE=regions`, `BIND=0.0.0.0`, `MASTER_URL`, `ACCOUNT_URL`, `INTERNAL_SECRET`, secrets; edit `deploy/regions.docker.json` (`publicHost` = public hostname; ports). The 2018 client connects to the game port directly (WS 7020, WSS 7021): the platform/proxy must forward those and terminate TLS on 7021 (`wss`). Game traffic is long-lived WebSocket: choose a plan without idle-connection cuts.
5. **dashboard** — `SERVICE=dashboard`, `COOKIE_SECURE=1`, no public route unless protected; `MASTER_URL`, `REGION_URL`, `ACCOUNT_URL`, matching `*_ADMIN_SECRET`s.
Generate every secret with `openssl rand -hex 24`. The `api.sevalla.com` credential available to this session was **not used**; nothing has been deployed.

## Security checklist
* No default secrets: services exit on weak/missing ones (`SKIP_ENV_CHECK=1` bypasses, for tests only).
* Account API: explicit CORS origins; scrypt hashes; lockout; per-IP rate limit. Game server: packet rate limit, 1 KiB max payload, chat sanitised.
* Control API (sandbox) is loopback-bound with bearer secret; the dashboard is the only intended client.
* Never forward modern-protocol packet 205 (client evals its JS) — not implemented anywhere.
* Container runs as non-root uid 10001.

## Known limitations (see PROGRESS.md)
Abilities, status effects, water/oxygen, hit-point damage and exact 2020 numbers (densities, desert extents, death-XP) remain reconstructed or absent because no 2020 source exists; the client is the 2018 build + documented patches (docs/2018-to-2020-deltas.md).

## Single-port mode (`SERVICE=all`) — used for Sevalla
Sevalla exposes one HTTPS port per app, but the 2018 client dials game servers on dedicated ports. The client takes its ports from `config.js`, so `deploy/all.mjs` runs account + master + region manager (+ a game server on 7020) in one container behind a gateway on `PORT` (8080): static client, `/config.js`, `/account/*` → account server, and WebSocket upgrades → the game server. Env: `GAME_PORT=443 GAME_WSS_PORT=443 PUBLIC_ACCOUNT_URL=same-origin` plus the secrets. Verified locally by `tests/deploy-all.mjs` (real client plays through the gateway). Master binary sockets are not used by the patched client. Admin dashboard is not part of this mode.
