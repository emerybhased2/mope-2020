# Modern live mope.io bundle — reference only (NOT the 2020 client)

- Fetched 2026-12-19 from https://mope.io/ with `asset-fetcher/fetch_live_js.py` (unauthenticated GET, public paths only).
- It is a modular Vite bundle (`c/*.js`, `packages/*.js`, `gameVersion` 2.2.1), **not** a single `client.js`.
- Requested "2025 client.js": none exists. `https://mope.io/client.js` now returns the SPA HTML; Arquivo has only 2017-02-13 and 2018-04-21 captures of `client.js`; the Wayback Machine is unreachable from the build container.
- Use: data/reference only (tiers, foods, abilities; see `docs/TASK-12b-LIVE-TIER-XP.md`). It is not wired into `client/` and the game server does not speak its protocol. Third-party proprietary code kept as an archive, like `original/`.
- `MANIFEST.json` / `GRAPH.json` are the fetcher's records (sha256 per file).
