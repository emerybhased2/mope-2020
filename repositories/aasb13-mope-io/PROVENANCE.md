Upstream: https://github.com/aasb13/mope-io  @ e8992da0da000950c7950e33a1049f2c88362a10 (2026-06-25), MIT.
Retrieved 2026-12-19 (shallow clone, `.git` removed). Omitted from this tree on purpose (proprietary Wolfpack content, not covered by MIT):
`assets/deobf.js` (deobfuscated 2026 client, gameVersion 0x12a) and `assets/gameAssets/downloads/` (game art). Re-create with a fresh clone.
Content: userscript + Python/SeleniumBase controller that logs WebSocket packets; ~64 packet classes in `src/userscript/network` (names carry the opcode, e.g. `4_SEntityUpdatePacket.js`).
Caveat: describes the 2026 protocol (handshake with Turnstile, login, rate limiting). 2020 differences are unknown until verified.
