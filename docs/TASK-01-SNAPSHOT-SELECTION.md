# Task 1 — 2020 snapshot selection (PROVISIONAL, blocked on client.js)

Status: **in progress — not complete.** The HTML shell and most assets of 2020 are
recoverable from Arquivo.pt, but **no 2020 capture of `client.js` exists there**.

## Evidence (Arquivo.pt CDX, queried 2026-12-19)
Raw rows: `docs/evidence/arquivo-cdx-mope.io-2020.json` (622 rows, reproduce with `cdxpull.py`).

- `https://mope.io/` has ~110 HTML captures in 2020 (2020-01-16 → 2020-12-31, daily from Oct).
- The page loads the game with `script.src = 'client.js?x=' + Date.now()`. The cache-buster
  means the URL was never archived under a replayable key.
- Arquivo.pt `client.js` captures that exist: **2017-02-13, 2018-04-21** (123 KB, minified,
  references `master1.mope.io`) and **2025-09-05, 2025-12-10** (2.7 MB, obfuscated, gameVersion 0x128).
  None fall in 2020.
- `s3.mope.io/*`, `updates.txt`, `beta.mope.io` (2020): no usable captures. `s3.mope.io/` live returns 403.
- web.archive.org is blocked by this sandbox's egress proxy; not probed further.

## HTML snapshot candidates (all with `id_` raw replay available)
| Timestamp | main.css | Notes |
|---|---|---|
| 20200314110404 | v1.224 | Best early-2020 coverage: jquery, css, ads.js, ~40 images/skins captured minutes later |
| 20200613164902 | v1.224 | Mid-2020, same asset set, skins captured |
| 20200910235546 | v1.224 | Adds dfp.js, promo images |
| 20201203172055 | v1.255 | Latest full-coverage capture (+ 20201212122535 duplicate); Thanksgiving skins, 2020-11-26 update images |

## Provisional selection
**`20201203172055`** — richest asset coverage and the end-of-2020 state. This is a
*page/asset* selection only. It is **not** a verified match for any client.js build.

## Blocker / decision needed
The 2020 gameplay code cannot be recovered from Arquivo.pt. Options:
1. Accept the 2018-04-21 client.js (nearest archived, ~2 years older) as the code reference.
2. Find a 2019–2020 client.js in the approved repos (imarealmexican/Mope.io, aasb13/mope-io) — Task 4/5.
3. Use another archive (needs network allowlisting for web.archive.org / archive.ph).
Any of these changes what "exact 2020" can mean; the choice is the owner's.
