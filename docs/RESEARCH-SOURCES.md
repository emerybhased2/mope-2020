# Research sources sweep (option C) — 2026-12-19
Goal: find a 2019–2020 mope.io `client.js` or server code. **Result: no 2019–2020 client.js found anywhere.**
Clones are shallow, local-only and git-ignored under `repositories/` until the Task 4/5 license/provenance review.

| Source | Date | What it really is | 2020 client? | Reuse notes |
|---|---|---|---|---|
| krkika.itch.io/mopeio-local | 2023 (v1.2.0) | Closed single-player download; "food will be added soon". No source link. itch.io returned 429 to direct fetch; details from search snippets only. | No | Reference for sandbox behavior only; nothing to import. |
| Roams.io | — | No public source found by web or GitHub search. | — | Unresolved; needs a URL/author from you. |
| "BetterMope" | 2022–2024 | Only hit: Epic43110/Epic-Modpack, a TamperMonkey userscript for the *modern* client (no license). | No | Not a multiplayer architecture. Stored in `roams-bettermope/` as the only BetterMope material found. |
| GoldenDr/universalmope | 2021-09-18 | Node.js (`ws`, `victor`) **server reimplementation + sandbox**: quadtree, map, food spawn, collisions, abilities table (e.g. trex bite), packet reader/writer, `objids.js`. Client served from glitch.me, not included. **Apache-2.0**. | No (server only) | **Best find** for Tasks 11–14, 19–23. Targets the 2021 protocol, so packet layouts must be verified against 2020 behaviour. Credit author per README. |
| pxmodpack/mope.io | 2021-07-23 | Copy of the live 2021 page + `ui_bundle.js`; **`client.js` not included**. No license; README "stole that in 2 seconds". | No | Provenance doubtful; do not integrate. |
| FlOwwOlf40/mope | 2018-04-11 | Windows .bat launcher + ini only. | No | Nothing reusable. |
| iRaul50/Mope.io-hack | 2019-04-10 | README only ("9999999999999 xp"). | No | Nothing. Not integrating cheats. |
| timsa720121981-dev/Mope.io | — | Empty repository. | No | — |
| (earlier) imarealmexican/Mope.io | 2017-04 | 2017 client, no license | No | Visual/asset reference at most. |
| (earlier) aasb13/mope-io | 2026-06 | 2026 packet logger, has LICENSE | No | Protocol research, Task 14. |

Excluded per instructions: neonnd/mope.io-bots (appeared in search; not cloned).

## Consequence
The 2020 client code is unrecoverable from every source reachable so far. Remaining options to close the gap:
- B. allow web.archive.org / archive.ph in the environment network settings and search for a 2019–2020 `client.js`;
- A. adopt Arquivo's 2018-04-21 `client.js` as the code baseline and document 2018→2020 deltas as reconstructed.
