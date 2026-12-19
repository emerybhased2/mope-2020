# mope-2020

Archive reconstruction of **2020 mope.io**: a patched archived client plus a from-scratch Node/TypeScript backend
(game servers, master, accounts, region manager, sandbox mode, admin dashboard). No proprietary production
server source was recovered — everything server-side is **reconstructed** from the archived client, public
data and documented measurements. See `PROGRESS.md` for per-task status and `docs/2018-to-2020-deltas.md` for every
reconstructed difference.

* `original/` — archived files, **untouched** (2020 `index.html` snapshot, 2018-04-21 `client.js` baseline).
* `client/` — build script + patches → `client/public` (git-ignored). `server/`, `master-server/`, `account-server/`,
  `region-manager/`, `admin-dashboard/` — services. `shared/`, `animals/`, `food/`, `gameplay/`, `world-generation/` — data and rules.
* `asset-fetcher/` — unauthenticated-GET-only fetch/extract tools. `reference/` — modern bundle kept apart, never wired in.

## Quick start
```
npm run install:all && npm run build        # needs Node 22, Python 3
npm run test:all                            # needs Playwright+Chromium for integration suites
# local stack without Docker: see tests/deploy-smoke.mjs for a working start-up recipe
cp .env.example .env  # fill secrets (openssl rand -hex 24), then:
docker compose up --build                   # web :8080, master :7500, account :7600, games :7020-7021
```
Deployment, load results and security checklist: `docs/TASK-25-30-RELEASE.md`. Docker/Sevalla paths are written but were not run in the authoring environment.
