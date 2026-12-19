# Task 15 — Account server

**Status: Partial.** Registration, login, session auth, profiles and persistence are built and tested. Linking the game server to accounts is not done.

## What exists (`account-server/`, Node 22 + TypeScript, no runtime dependencies)
| Endpoint | Purpose |
|---|---|
| `POST /api/register` `{username,password}` | 3–16 chars `[A-Za-z0-9_]`, case-insensitive unique; password 8–128 chars |
| `POST /api/login` | returns `{token, account, expiresAt}` (30-day session) |
| `POST /api/logout`, `GET /api/me`, `PATCH /api/profile` (nickname ≤15, skin), `POST /api/password` (revokes all sessions), `DELETE /api/account`, `GET /api/leaderboard` | |
| `POST /internal/verify`, `POST /internal/record` | game-server calls, bearer `INTERNAL_SECRET`; `record` adds xp/kills/death/tier/coins to the profile (values clamped) |
| `GET /health` | liveness |

- **Security:** scrypt (N=16384) password hashes; session tokens are 256-bit random and only their SHA-256 is stored; constant-time compare; dummy hash on unknown user (timing); 5 failed logins lock the account 15 min; per-IP rate limit (60/min); 16 KB body cap; CORS allowlist (`ALLOWED_ORIGINS`); nicknames strip control chars and `<>`.
- **Persistence:** one JSON file (`ACCOUNT_DB`, default `./data/accounts.json`), atomic write via tmp+rename, mode 0600. Mount a volume for Docker/Sevalla (Task 29). The `Store` class is the seam for swapping in a database.
- **Env:** `PORT` (7600), `ACCOUNT_DB`, `INTERNAL_SECRET`, `ALLOWED_ORIGINS`.
- **Client:** `client/src/account-ui.js` (delta #27) wires `#btnLogin/#btnRegister/#btnLogout2/#loggedInNameTxt/#loginCoins/#nickInput`; token kept in `localStorage`. `config.js` gets `accountUrl`.

## Tests
`cd account-server && npm test` — 6 tests (validation, login/logout, lockout, profile/password, restart persistence with no plaintext secrets in the file, internal endpoints, CORS/rate limit/delete). `node tests/client-account.mjs` — Chromium registers, reloads (session persists), logs out against the real server.

## Not done / unknown
- **Game-server linkage:** the 2018 spawn packet carries no auth token and the 2020 one is unrecoverable, so `/internal/verify` and `/internal/record` are not yet called by `server/`. Needs a reconstructed handshake extension (Task 16/17).
- Google/Facebook login, xsolla store, test-account buttons, shop/skins and coin earning rules: not implemented (coin amounts are caller-supplied; skins other than `default` can't be unlocked yet).
- No email/password reset. No admin account actions (Task 22).
