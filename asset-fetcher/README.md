# asset-fetcher
- `recover_snapshot.py` — Task 2: byte-exact recovery of the Arquivo.pt capture into `original/untouched-2020-snapshot/`.
- `fetch_assets.py` — Task 3: live-site/`s3.mope.io` fetcher (concurrency, retries, JSONL log, original paths preserved).
- `fetch_live_js.py` — follows the live site's JS module graph (imports/dynamic imports) and fetches every `.js`/`.css`.

Policy: unauthenticated GET only. 401/403/404 are final (never retried, no listing/signing tricks); retries only for network errors,
429, 5xx; HTML answers to non-HTML paths (SPA fallback) are rejected; `..` segments are collapsed so nothing is written outside `--out`.
Outputs go to `asset-fetcher/output/` (git-ignored; **modern 2026 site files, not 2020**). Logs/manifests are committed under
`docs/evidence/asset-fetch/`. Tests: `python3 -I tests/test_fetch_assets.py` (offline).

## Observed results (2026-12-19)
- `s3.mope.io`: root and every candidate path → 403 (or 400 for malformed keys). **Nothing public retrieved.** Left alone.
- `mope.io` live: 57 files (UI assets, JS/CSS bundles). The 2020 paths (`assets/s/1/skins/...`, `client.js`) no longer exist
  there — they come back as the SPA's HTML fallback and are rejected.
- Live JS: 15 `.js` + 1 `.css`, 3.0 MB, `gameVersion` "2.2.1", main bundle 1.5 MB. `GET /client.js` returns HTML. Not usable as 2020 code.
