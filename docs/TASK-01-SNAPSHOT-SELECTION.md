# Task 1 — 2020 snapshot selection (PROVISIONAL, blocked on client.js)

Status: **selected (2026-12-19): 20201203172055.** Owner decided one capture suffices; client.js gap carried into Task 2.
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

## Update — option 2 result (approved repos checked for a 2019–2020 client.js)
Neither approved repo contains a 2020 client:

| Repo | HEAD | Content | Verdict |
|---|---|---|---|
| imarealmexican/Mope.io | 8ca225e (2017-04-14) | `client.js` 104 KB + beautified copy, `index.html`, skins, audio; `master1.mope.io`; changelog top entry "April 10" | **2017** client. Not identical to Arquivo's 2018-04-21 capture. No license file. |
| aasb13/mope-io | e8992da (2026-06-25) | Userscript/packet-logger (~64 packets reverse engineered), `assets/deobf.js` 1.7 MB, gameVersion `0x12a`; has LICENSE | **2026** client. Useful for protocol research (Task 14) only; its packets are not guaranteed to match 2020. |

Shallow clones live in `repositories/` locally (untracked for now; provenance + licensing review is Task 4/5).

### Resulting situation
No recovered code is dated 2020. Archived client code brackets 2020: 2017-04 (GitHub), 2017-02 and 2018-04 (Arquivo), 2025/2026 (Arquivo, GitHub). Remaining options:
- A. Use the 2018-04-21 Arquivo client.js as the code baseline; the 2020 page/assets as the visual baseline; document every 2018→2020 delta as reconstructed.
- B. Allow web.archive.org / archive.ph in the environment network settings and search for a real 2020 client.js.
- C. Investigate the other approved sources (itch.io mopeio-local, Roams/BetterMope, private servers) for a 2019–2020 client.
