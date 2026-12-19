# Modern mope.io wire protocol (protocol 2.2.1, 2026 client) — decoded

Source: the archived bundle `reference/modern-live-20261219/` (the 2026 live client; **not** the 2020 game). Everything below was
read from that client's code and **verified by execution**: `modern-protocol/test/roundtrip.test.ts` (`cd modern-protocol && npm test`,
50 tests) encodes random values with our codec and decodes them with the client's own generated decoders (and the reverse for
client packets), and `tests/client-modern.mjs` drives the real client through join → spawn → HUD → pointer against our server.
Field names are the client's minified names (kept because they are what the code uses); meanings come from how handlers use them.
Not recovered: server-side rules (this is a wire spec, not the game logic).

## Transport & handshake
1. `GET {directory}/lobbies` → `{maintenance, regions:[{id, displayName, lobbies:[{lobbyId, mode, wsUrl, players, capacity}]}]}`; `GET /best-region`.
2. `POST {directory}/join {lobbyId, clientVersion}` → `{ok, ticket, wsUrl}` (real directory may demand a Turnstile challenge; our mock never does).
   `clientVersion = sha256(sha256(protocolVersion) + "mope-prod-…salt")[0:16]` (client constant).
3. WebSocket `wsUrl?ticket=…&ab=1&pf=web_desktop`, binary frames. The client sends opcode 116 (viewport) first, then `0x60` (96) pings (1 byte, no body).
4. Server sends **129** `{Wr: protocolVersion, nm}`; the client closes with `version_mismatch` if `Wr` ≠ its own (`2.2.1`).
5. Play: client `98 join {Hs: name, Uz?: string}` → server `41 spawnChoices {Av:[item ids], cn:[subspecies], Mq:[species ids]}` → client `30 spawn {slot}` →
   server sends the entity create/position batch **then** `40 spawned {zz: entityId}` (order matters; see below).
6. `0x60` ping → server replies `0x2F` (47, empty). Server `184 {jk}` → client replies `148 {Oi: jk}`.
7. Security notes: server packet **205** carries a JS string the client `eval`s (`Function("Game", code)`); a server must never send it. Anti-tamper XOR constants are per field (see tables).

## Bit-packed struct encoding (all schema'd packets)
Little-endian. A cursor `r` (next free byte) plus one partially filled "bit byte". `uint`/`bool`/optional-presence fields take bits LSB-first,
opening a fresh byte at `r` whenever the current bit byte is full; `string` = u16 byte length + UTF-8; `f32` = 4 bytes; `list` = u16 count + items;
`opt` = presence bit + value; `if(flag)` = value present iff an earlier bool field is true. Every uint is stored as `value ^ constant`.
Implementation: `modern-protocol/src/codec.ts`; schemas extracted mechanically by `modern-protocol/tools/extract-schema.mjs` → `schemas.json`.

## Update batch (server opcode 63)
`[63][u32 serverTimeMs] { u16 recordId, u16 count, count × { u8 length (255 ⇒ u16 length follows), payload } }*`.
Schema'd records are listed below; four are hand-parsed by the client: **213 create entity, 25 position update, 204 leaderboard, 236 minimap**.

* **213 create** (animal): `u8 entityType(Es: animal0 food1 ability2 tree3 hill4 rock5 hole6 puddle7 mud8 lake9 river10 …)`, `u8 species (Y enum, mouse=0 …)`,
  `u16 id`, `u8 biome`, [dynamic-created/static: `u16 x, u16 y` (v/65535·worldMax), `u8 angle` if the class has one], `u16 size` (`u8` for small things),
  then animal extras: `u8 subspecies, u8 tier, u16 hole, string name, string equippedItem, u8 flags(1=?,2=has name colour,4=?) [u32 colour]`.
  For own-animal handling the client defers creation of any animal whose id ≠ its own id until `40` arrives, so send the batch before `40`.
* **25 position**: `bits14 id`, then bool xChanged, bool yChanged, [u16 x][u16 y] (v/65535·worldMax), bool tumbling; animal part: bool angle, bool health, bool size, bool hole,
  [bool arena if tier ≥ 15], bool statusBlock, [status bools…], [bits14 hole id], [u8 angle (v/255·2π)], [u8 health], [u16 size (v/65535·kingDragonMax)].
* **214 camera** `{Ge: zoom = v/255·15, bo: x, Jc: y}` — the camera follows the server value; send every tick (Ge=51 ⇒ zoom 3).
* **204 leaderboard**: 10 × `{u16 entityId, u32 xp}`; id 0 = empty slot.
* World: 8500 × 7500 units = union of the client's built-in biome rectangles (arctic y 0–1350, desert y 6150–7500, oceans x 0–1600 / 6900–8500, land between).
* Pointer `114 {Jb, zd}` = `32768 + (mouse − player) offset` per axis, u16.

## Packet tables (generated from `schemas.json`)
### Server -> client packets (`[opcode][body]`)

| id | meaning | fields (wire order) |
|---|---|---|
| 7 | serverMessage (chat/info toast) | translateParams: opt<string>, translate: bool, message: string |
| 25 | broadcast banner | zi: u8 ^0x49, Rz: u24 ^0x31b30c, Ra: string |
| 33 | observe-target info (admin spectate) | cB: u16 ^0xb983, fq: f32, hv: u16 ^0xef8f, Rx: list<f32>, Vl: bool, Mk: string, Ps: u8 ^0xba, mg: u16 ^0x5723, qq: f32, nz: string, pg: list<f32>, Ry: f32, Yn: string |
| 35 | death report | Ya: u32 ^0x83a23bde, uf: string, tc: u8 ^0x1c, oz: u16 ^0xec3d, lk: string, Zb: u16 ^0x5e13, Kq: u32 ^0x26f2da, tk: u8 ^0xc3, Vk: u32 ^0x1b3a788c, Xj: u8 ^0x8, Jh: u32 ^0x94bea9b2, Uq: u32 ^0xd7819846, Qk: string, Fj: u8 ^0x2f |
| 40 | spawned (own entity id) | zz: u16 ^0xd7c2 |
| 41 | spawn choices | Av: list<string>, cn: list<u8 ^0xad>, Mq: list<u8 ^0xae> |
| 48 | death-report result | Fw: u8 ^0x5c |
| 112 | lobby state (log) | _k: string |
| 114 | ban notice | jB: string, Ct: bool, Rl: string, Gu: string |
| 129 | hello / protocol version | Wr: string, nm: string |
| 184 | ping (client answers with 148) | jk: u16 ^0xedf5 |
| 201 | resume grant | Pb: u16 ^0xa522, FB: string, Iv: string |
| 221 | admin player list | Xy: list<u16 ^0x8d1a>, Si: list<string>, Ae: list<string>, Ma: list<u16 ^0x2431>, oo: list<u8 ^0xf9>, _h: list<u32 ^0xc8180d56>, gj: list<u16 ^0x54ec>, Ov: list<u16 ^0x1b08>, np: list<u32 ^0x7ca116a9>, Ce: list<u16 ^0x540>, ei: list<string>, wz: list<u8 ^0x87>, Ch: list<f32>, sz: list<string>, Xv: list<string>, Bz: list<f32> |

### Update records (inside a `63` batch; id is in the group header, body has no opcode)

| id | meaning | fields (wire order) |
|---|---|---|
| 20 | resource bar | Zc: u8 ^0xa |
| 21 | xp + rank | Kz: u16 ^0xe2c8, Cr: u32 ^0x9ec968e2 |
| 24 | coins | WA: u32 ^0x773393ba |
| 29 | chat message | Hn: u16 ^0x9217, Zm: u16 ^0xbaca, fd: string, sr: bool |
| 36 | animal name change | Le: u16 ^0x3e18, xn: string |
| 53 | oxygen | Ef: u8 ^0xb3 |
| 68 | (unused by client) | xw: u16 ^0x198f, rj: u16 ^0xf2c1 |
| 94 | destroy entity | Rr: bool, OB: if(Rr) u16 ^0x86e0, Hx: u15 ^0x51f7 |
| 125 | ability usable flag | Sm: bool, nw: u2 ^0x3 |
| 138 | gems | Wi: u32 ^0x2b07ebea |
| 148 | cooldown | Wa: u2 ^0x3, sA: bool, Cl: f32 |
| 163 | toast/server message | translateParams: opt<string>, translate: bool, message: string |
| 166 | quest counters (JSON) | $g: string, Kj: bool |
| 175 | become static | qm: u16 ^0x9465 |
| 200 | become dynamic | Ea: u16 ^0x91f1 |
| 209 | 1v1 request | dg: u16 ^0x475e, Cc: u32 ^0xcde69e23 |
| 214 | camera | Ge: u8 ^0x3e, bo: u16 ^0xaca5, Jc: u16 ^0x2224 |
| 235 | apexes | Gb: list<bool> |

### Client -> server packets (`[opcode][body]`)

| id | meaning | fields (wire order) |
|---|---|---|
| 0 | admin: minutes | minutes: u16 ^0x4073 |
| 15 | observe flag | Yy: u16 ^0xd451 |
| 30 | SPAWN (slot, optional skin/name colour) | nameColor: opt<u32 ^0x165c6b50>, slot: u8 ^0x5b, skinOverride: opt<string> |
| 34 | admin: duration | reason: string, accountId: string, durationMinutes: u16 ^0xc662 |
| 50 | report death | reason: u8 ^0x8d |
| 60 | 1v1 answer | yn: bool |
| 61 | admin message | Qj: u16 ^0xb622, $i: u16 ^0x4142, Pu: u16 ^0x6632 |
| 74 | camera mode | Ix: u8 ^0xc0 |
| 77 | admin: mode/id | mode: u8 ^0x7c, id: u16 ^0xfb0 |
| 78 | admin: text | Zj: string |
| 88 | attack/target id | Gj: u16 ^0x475e |
| 98 | JOIN (name) | Uz: opt<string>, Hs: string |
| 99 | account id | accountId: opt<string> |
| 114 | POINTER | Jb: u16 ^0x1fb2, zd: u16 ^0x4522 |
| 116 | VIEWPORT size | Oj: u16 ^0x4c7d, xB: u16 ^0x75a4 |
| 138 | (client) | jd: u16 ^0x3594 |
| 148 | ping reply | Oi: u16 ^0x9816 |
| 218 | (optional floats) | Jw: opt<f32>, hw: opt<f32>, rm: opt<f32> |
| 230 | flag | $b: bool |

## Implementation status (`modern-protocol/src/game.ts`)
Working against the real 2026 client (also inside the 2020 `index.html`, `client-modern/public-2020`): handshake, join, spawn picker, spawn, camera, XP HUD, pointer movement, entity create/position/destroy.
Not implemented: food/scenery entities, abilities (`217/152/238/141/192/…` no-body packets), chat, eating/damage/death (35), leaderboard (204), minimap (236), status block, accounts/shop.
Open questions: exact flag-bit meanings in 213, `smallSize`/`hasAngle`/`dynamicallyCreated` per species (needed to create foods/scenery), 236 layout.
This server is **modern-game** infrastructure; it does not change the 2020 reconstruction, which still uses the 2018 client + `server/`.
