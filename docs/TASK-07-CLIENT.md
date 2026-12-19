# Task 7 — Client interface reconstruction

**Method:** nothing under `original/` is edited. `client/build.py` takes the untouched 2020 page
(`original/untouched-2020-snapshot/index.html`, capture 20201203172055) and the 2018-04-21 baseline `client.js`
(no 2020 `client.js` exists in any reachable archive), applies the declarative, count-checked patches in
`client/patches.json`, adds `client/src/{config.default,mope-compat}.js`, copies the archived 2020 CSS/images,
and writes `client/public/` (gitignored; rebuild with `python3 -I client/build.py`; `BUILD.json` records hashes).

## Patches (8: 4 client.js, 4 index.html)
| id | what |
|---|---|
| C1 | hard-coded 49-server list → `MOPE_CONFIG.servers` (region lists reset first; the client picks a random region among all but the last, so empty preset regions crashed it) |
| C2 | game ports 7020/7021 → config |
| C3 | master host/ports → config |
| C4 | video-ad gate `te()` → false |
| H1–H3 | remove Google platform.js ×2, Cloudflare injection, dfp.js |
| H4 | load `config.js` + `mope-compat.js` before the loader script |

## Verification
`node tests/client-boot.mjs [--screenshot out.png]` (Playwright, all WebSockets mocked, non-localhost requests aborted):
no page errors; canvas + start menu; server list shows "Local 1"; sockets only to 127.0.0.1:7020/7500; no contact
with mope.io; Play sends a correct opcode-2 spawn with the nickname. **PASSED.** Screenshot shows the authentic
2020 menu (updates panel, login banner, app-store badges) over the green tiled world.

## Known gaps (honest status)
- **Not a finished 2020 client**: gameplay rendering is the 2018 code. 2020-only UI (login, shop, graphics buttons, spectate) is inert markup — deltas #15–18.
- **Sprites:** 112 core files needed, 76 obtainable, only ~6 from public archives; ~70 exist only in an unlicensed 2017 repo (cannot be committed); **36 exist nowhere** (12 animal bodies + ~24 ability icons). `build.py --art DIR` supplies local art without overwriting. **Decision pending (user):** local-only 2017 art / procedural placeholders / redraw.
- Sound files missing → audio `play()` rejections (tolerated in test).
- Master player counts match servers by IPv4; hostname servers show "[... players]" (Task 16).
