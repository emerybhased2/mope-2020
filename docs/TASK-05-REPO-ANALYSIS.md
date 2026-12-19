# Task 5 — Repository analysis (tested against the 2018 baseline client)
Method: instead of trusting READMEs, each source's protocol was compared byte-for-byte with what `original/baseline-2018-client/client.js`
actually reads/writes (beautified; dispatcher `C(e)`, world update `R(e)`, sender `N(e)`). Verified facts: `shared/protocol/baseline-2018.json`.

## Ground truth established from the 2018 client
- Binary WebSocket, **big-endian**, game ports 7020/7021, master `master1.mope.io:7500/7501` (player counts only; server list is hard-coded).
- Strings: u16 length + bytes, and the 2018 reader **drops the last byte** (terminator expected inside the length).
- Client rejects servers reporting protocol version > 209.
- Server→client opcodes: 1,2,4,8,10,14,18,19,23,24,25,255. Client→server: 2,5,17,19,20,21,24,28,255.

## Per-source verdicts
| Source | License | Compatibility with 2018 baseline (measured) | Decision |
|---|---|---|---|
| **GoldenDr/universalmope** (2021, Node/JS, ws+victor) | Apache-2.0 | Opcode set **identical** (it writes 1,2,4,8,10,14,18,19,23,24,25,255; handles c2s 2,5,19,20,21,24,28; lacks 17 and 255). **Byte-identical**: leaderboard (8), chat (19). **Mismatch**: opcode 1 has 2 extra bytes (gameMode, state) before players/version; strings lack the terminator byte; opcode 4 differs after zoom (server writes a constant u8 `2`, bar and xp fields; 2018 client reads a flag byte then conditional ability/dive bytes). Protocol version constant is 99 (<209, so the 2018 client only logs a warning). | **Reuse ideas, not wire format.** Port quadtree, collision, map/biome, food-spawn and ability algorithms to TypeScript (Tasks 10–13, 28) with attribution; write packets to the 2018 reader spec. Do not run it as the game server. |
| **aasb13/mope-io** (2026, MIT) | MIT | Opcode **numbers** largely stable 2018→2026 (4,8,14,18,19,24,25,255 keep their meaning) but **layouts changed**: leaderboard gained a self-entry, chat gained a flags byte, countdown u8→u32, upgrade menu gained ~9 fields/choice, new login/Turnstile/rate-limit packets. | **Reference for naming/semantics only.** Never copy layouts. Useful as a decoder for the opcode 2/14/18 branches once cross-checked with the client. |
| **imarealmexican/Mope.io** (2017) | none | Older client; no `serverVer` check found; not a server. | Reading only, not redistributable. Possibly useful to see what changed 2017→2018 (animal data) in Task 6. |
| **Epic-Modpack** (userscript) | none | Targets the modern client. | Not used. |
| **mopeio-local (itch)** | closed | Not inspectable. | Behaviour reference only (Task 19–23). |

## Dependencies / platform compatibility
universalmope: `ws`, `victor` (both maintained; Node ≥ 18 fine). aasb13: `seleniumbase`, `python-socketio` — **not needed** (we won't ship a browser controller). No component needs a native build. Docker-friendly.

## Integration decisions (nothing is imported yet)
1. Server: new TypeScript server; protocol written from `baseline-2018.json`; algorithms ported from universalmope with a NOTICE (Apache-2.0 §4) in the consuming module.
2. Packet decoders for opcodes 2/4/14/18/23 must be derived from the 2018 client (Task 14); aasb13 is a cross-check only.
3. No assets are taken from any repository: none contains 2018/2020 art under a usable license; art comes from the 2020 snapshot / Task 3 fetches.
4. Uncertain: protocol drift 2018→2020 is unknown. Flag every layout we change for 2020 in `docs/2018-to-2020-deltas.md`.
