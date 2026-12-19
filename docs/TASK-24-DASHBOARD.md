# Task 24 — Central administration dashboard

Status: **Done.** `admin-dashboard/` (Node + TypeScript, zero runtime dependencies, vanilla-JS single-page UI).

## What it manages
| Tab | Backend | Operations |
|---|---|---|
| overview | all | health of master / region manager / account server, player and account totals, running sandboxes with live status; one backend being down never breaks the others |
| servers | master | registry table, drain / undrain |
| instances | region manager | start / stop (graceful) / restart / remove, rolling restart per region, add instance (normal or sandbox + control port) |
| sandbox | sandbox control API of the chosen instance | rules and pause, world reset/generate/counts, environment, food spawn/clear/biome density/rescatter, bots spawn/remove, per-animal tuning, players table (heal, kill, revive, XP, teleport, god, evolve/change animal, kick), text command line, **settings JSON editor + presets**, sandbox audit log |
| accounts | account server | search, ban (reason) / unban, revoke sessions, set coins, delete |
| audit | dashboard | every write made through the dashboard (also logged as JSON lines) |

## Security model
- Login (`DASHBOARD_USER`/`DASHBOARD_PASSWORD`, password ≥ 12 chars or the process refuses to start); constant-time compare; 5 failed logins/min/IP → 429.
- Random 256-bit session id in an **HttpOnly, SameSite=Strict** cookie (`Secure` with `COOKIE_SECURE=1`, i.e. behind TLS), 8 h expiry; **CSRF token** required in `x-csrf-token` on every non-GET.
- All backend secrets stay server-side (`MASTER_ADMIN_SECRET`, `REGION_ADMIN_SECRET`, `ACCOUNT_ADMIN_SECRET`, `SANDBOX_SECRET`). Tests assert none appears in any response or in the rendered page.
- **Path allowlists** per backend: only known admin routes are forwarded (e.g. the account server's `/internal/*` and unknown sandbox routes are unreachable); identifiers are validated; sandbox calls resolve the control port from the region manager's list and only for `mode: sandbox` instances.
- Strict CSP (`default-src 'self'`, no inline script), `X-Frame-Options: DENY`; the UI inserts every backend string with `textContent` (player names/nicknames cannot inject markup). Binds to `127.0.0.1` by default (`BIND`).
- Auto-refresh (5 s) pauses while a form is being edited.

## Backend additions made for the dashboard
- Account server: `ADMIN_SECRET`; `/admin/stats`, `/admin/accounts` (search/paging), `/admin/accounts/:id` GET/DELETE, `/ban`, `/unban`, `/revoke-sessions`, `/coins`. Banned accounts cannot log in (403 `banned`) and their sessions are revoked; the internal (game-server) secret is not an admin secret; no password hashes are ever returned.
- Region manager: instance list now carries name, mode, control port, capacity, seed.

## Run
`cd admin-dashboard && npm i && npm run build && DASHBOARD_PASSWORD=… MASTER_URL=… MASTER_ADMIN_SECRET=… REGION_URL=… REGION_ADMIN_SECRET=… ACCOUNT_URL=… ACCOUNT_ADMIN_SECRET=… SANDBOX_SECRET=… node dist/src/main.js` → `http://127.0.0.1:7700`.

## Verification
- `admin-dashboard` 6 tests with fake backends: static+headers, auth/cookie flags/CSRF/expiry/logout, rate limit and no-password lockout, overview aggregation with failure isolation and secret non-disclosure, allowlists + path mapping + validation + error pass-through, 502/503 handling + audit. Account server 7 tests (new admin test).
- `node tests/dashboard-integration.mjs`: master + account server + region manager (normal + sandbox) + dashboard + **real Chromium**: bad/good login, overview counts, drain/undrain (master state verified), ban (account server refuses login with 403) and unban, sandbox peaceful toggle, bot spawn, command line, XP prompt, settings apply, preset save, audit tab, HttpOnly cookie, secrets absent from DOM, logout, no page errors. Passed twice in a row.
- Found while testing: the auto-refresh wiped half-filled forms (fixed).

## Not done
Per-admin accounts/roles (single shared login), TLS termination (use the reverse proxy / Sevalla), live push updates (polling only), persistent dashboard audit (in memory + log lines), ban of IPs.
