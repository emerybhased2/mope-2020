# asset-fetcher
- `recover_snapshot.py` — Task 2: byte-exact recovery of the Arquivo.pt capture into `original/untouched-2020-snapshot/`.
- `fetch_assets.py` — Task 3: live-site/`s3.mope.io` fetcher (concurrency, retries, JSONL log, original paths preserved).
- `fetch_live_js.py` — all public mope.io JavaScript, **live and archived** (75 workers by default):
  live module-graph crawl saved to `<out>/live/<host>/<path>`; Arquivo.pt CDX sweep (mope.io, www, s3, beta; year windows are split
  automatically because the CDX API caps responses at ~999 rows) saved raw to `<out>/archive/<timestamp>/<host>/<path>`;
  same URL+digest fetched once, the rest listed as `duplicate`; archived index pages are parsed for referenced scripts and scripts
  that were referenced but never captured are listed as `not-archived`; `--verify-original` compares (read-only) with the untouched
  snapshot. Refuses `--out` inside `original/`; never overwrites existing files. `MANIFEST.json` = `{summary, files[]}` with
  sourceUrl, archiveTimestamp, localPath, status, bytes, sha256, duplicateOf, discoveredFrom, replayUrl.
  Example: `python3 -I asset-fetcher/fetch_live_js.py --out asset-fetcher/output/js-all --verify-original original/untouched-2020-snapshot/MANIFEST.json`
- `extract_live_game_data.py` — reads the LIVE client bundles (public GET only; follows the module imports of `index.html`) and parses the
  17-entry tier table (`requiredXP` per tier + animal lists), the 45-entry food enum and `FoodsConfig` (min/max eater tier per food), then derives
  per-tier XP and edible foods. `--from-dir` parses saved bundles offline. Output: `docs/evidence/live-game-data/{live-game-data.json,tiers-and-foods.txt}`.
  **Per-food XP amounts are not in the client** (server-side); the script searches for them and records none. Values are the 2026 game.
  Test: `python3 -I tests/test_extract_live_game_data.py`.

Policy: unauthenticated GET only. 401/403/404 are final (never retried, no listing/signing tricks); retries only for network errors,
429, 5xx; HTML answers to non-HTML paths (SPA fallback) are rejected; `..` segments are collapsed so nothing is written outside `--out`.
Outputs go to `asset-fetcher/output/` (git-ignored; **modern 2026 site files, not 2020**). Logs/manifests are committed under
`docs/evidence/asset-fetch/`. Tests (offline, local fake server): `python3 -I tests/test_fetch_assets.py` and `python3 -I tests/test_fetch_live_js.py` (~1 min).

## Observed results (2026-12-19)
- `s3.mope.io`: root and every candidate path → 403 (or 400 for malformed keys). **Nothing public retrieved.** Left alone.
- `mope.io` live: 57 files (UI assets, JS/CSS bundles). The 2020 paths (`assets/s/1/skins/...`, `client.js`) no longer exist
  there — they come back as the SPA's HTML fallback and are rejected.
- Live JS: 15 `.js` + 1 `.css`, 3.0 MB, `gameVersion` "2.2.1", main bundle 1.5 MB. `GET /client.js` returns HTML. Not usable as 2020 code.

## JS sweep result (2026-12-19, `docs/evidence/js-fetch/`)
- Arquivo.pt: 1,006 CDX rows across 2017–2025, 51 JavaScript captures → 22 distinct downloads (6.9 MB) + 29 duplicates. `s3.mope.io`: 0 archived captures.
- `client.js` is archived for 2017-02-13, 2018-04-21, 2025-09-05 and 2025-12-10 — **never in 2020** (listed `not-archived`: the 2020 page loads it via `client.js?x=<timestamp>`).
- The four 2020-12-03 scripts in the untouched snapshot (`jquery_3_3_1.js`, `dfp.js`, `adblockdet/ads.js`, Cloudflare `cdn-cgi` script) are byte-identical to the archived captures (`matchesUntouchedOriginal: true`).
- Live: 17 files (current UI app); `/client.js`, `/dfp.js`, `/jquery_3_3_1.js` now return the SPA HTML fallback; `s3.mope.io` paths return 403 (respected).
- 75 workers: 159 requests, 0 retries, ~66 s.
