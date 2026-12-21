# 2020 client protocol — findings from the real `client.js`

Source: `original/untouched-2020-snapshot/client.js` (owner-supplied). Readable derived copy: `reference/2020-client-decoded/client.readable.js`.
Method: per-opcode read sequences of the incoming dispatcher (`a0_0x44f8c2`) compared with the 2018 baseline dispatcher (`C`),
see `reference/2020-client-decoded/opcode-signatures-20{18,20}.json`. Field widths are big-endian as in 2018 (`DataView` reader/writer classes).

**Headline: the 2020 wire protocol is not the 2018 protocol.** Of 25 server->client opcodes only 6 keep their 2018 shape
(6, 8, 19, 25, 64, 65). The world update (4) is a new bit-packed format, and 2/3 (spawn/map) were restructured. The reconstructed
servers (Node and Java) and the patched 2018 client speak the 2018 protocol; everything below is *evidence* for replacing that.

Client version constant: `250` (2018: `209`). The client reloads itself if `serverVer > 250`.

## Server -> client (incoming)
| op | 2020 layout | 2018 layout | notes |
|---|---|---|---|
| 1 | `str sessionId, u8, u8, u16 players, u16 serverVer, u8 [, u16 (÷10) if flag]` | `u16 players, u16 serverVer` | now carries a session id (reconnect: same id => "Reconnected to your game session"), two bytes (mode/region?) and a trailing byte |
| 2 | `u8 ok, str message, u8 flag [, u16, str]` | `u8 ok(1), then map block…` | spawn result is now just ok + message; the map moved to op 3. `ok=0` shows `message` in `#serverResponse` |
| 3 | `u8 spectating, u16, u16, u8, u16/4 x, u16/4 y, u16/1000 zoom, helper(map block)` | (inside op 2) | NEW. Same map data (lists of rects/circles per biome) but with different loop shapes |
| 4 | world update, bit-grouped (`BitGroup`), see below | `u16 u16 u16 u8 …` | completely new |
| 6 | (none) | (none) | "You spawned alive" trigger |
| 8 | `u16 myRank, u8 n, n×{u16 rank, str name, u32 score}` | same | unchanged |
| 10 | `u16 players [, u32 u32 u32 in one mode]` | `u16 players` | |
| 11 | `u8, str, u8` | – | new |
| 14 | `u8 cause, u32 score, str killerName` | `u8 cause, u32 score` | death packet gained the killer name; death-cause texts: 1 eaten, 2 tail-bite, 4 thirst, 13 burning, 27 air, 28 lava, 29 energy |
| 16 | `str` → toast | – | server notification |
| 18 | `u8 animalType, u8 species, u8 kind(0=downgrade,2=…), u32, u32, 4× {u8 n, n×u8}` | `u8 u8 u32 u32 4×{…}` | upgrade menu gained `species` and `kind` |
| 19 | `u32 id, str` | same | chat |
| 23 | `u8 code; 255: str, u16/100` | `u8 [255: str]` | status messages (tail bitten, stung, inked, frozen, kraken pull…) |
| 24 | `u8 t; t==0/1: u8 u8 u8 n×{6×u8}` | `u8 t; u8 u8 n×{u8 u8}` | ability/ui state |
| 25 | `u8 u8` | same | |
| 56, 59 | `u8` | – | new (1v1 invite flow with 52/53) |
| 58 | `u8, str` | – | new |
| 62 | `u16, str` | – | notification |
| 63 | `u32, str` | – | notification |
| 64, 65 | empty | empty | 64 = recap/captcha request; 65 = starts a 5.5 s timer |
| 67, 69 | `str` | – | 69 = JSON list of `{pid,nick}` (debug player list) |
| 102 | `u8 u8` | – | "Error: Server is full!" |

## Client -> server (outgoing)
| op | layout | meaning |
|---|---|---|
| 1 (handshake, on open) | `u8 1, u32 clientId, u32 86544311, u8 hasSession [, str session], u8 loggedIn [, str, str]` | session resume + account credentials |
| 255 | `u8` | ping (answered with 255) |
| 5 | `i16 x, i16 y` | steering target (when it moved > 0.1) |
| 17 | `u16 w, u16 h` | window size on resize |
| 19 | `str` | chat |
| 24 | `u8 index` | pick an upgrade option |
| 52 | `u8 0` | 1v1 invite |
| 53 | `u8 reply, u8 reqID` | 1v1 answer |
| 56 | `u8` | (button action) |
| 62 | `str` | periodic 5 s payload |
| 71 | `u8 loggedIn [, str, str]` | re-send credentials |
| 20, 21, 26–30 | small ability packets | not yet decoded |
| spawn | `u8 op, u16 w, u16 h, u8 flags, … str nickname` | built by a control-flow-flattened function; not yet decoded |

## Not decoded yet
Op 4 internals (`BitGroup` fields per object type, the new object-type list), op 3's map helper, the spawn packet, the ability packets,
and the per-animal / per-biome tables embedded in the client.

## Consequences
- The existing "2018 client + patches" cannot be turned into the real 2020 client by patches alone: server and client must agree on the new
  op 1/2/3/4/14/18/23/24 formats.
- With this file the real client can itself be served (it is unmodified-runnable apart from its server list), so the cleanest route is to make the
  servers speak the 2020 protocol and drop the 2018-based patching. That is a large change; it is not done yet.
