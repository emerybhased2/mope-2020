# 2020 client wire protocol (client version 250)

Decoded from the owner-supplied 2020 `client.js` (`original/untouched-2020-snapshot/client.js`, deobfuscated into
`reference/2020-client-decoded/client.readable.js` by `tools/decode-2020-client.cjs` → `inline-proxies.cjs` → `fold-dead-branches.cjs` → `deflatten-2020-client.cjs`).
This is a reconstruction from the client's behaviour; no proprietary server code was recovered. Items marked **[verified]** were exercised by the real client
against `server/src/p2020` (`tests/client-2020-firstlight.mjs`); the rest are read from the client source and not yet exercised.

## Transport and primitives
- WebSocket, binary, **big-endian**. The page connects to `ws://<server host>:80` (`wss://…:443` from https). Hosts come from a hard-coded list of `*-gameserver.mope.io` names (client line ~3335).
- Server pings: client opens a throw-away socket per region and sends `[255]` four times; the server must echo `[255]` **[verified]**.
- `u8/u16/u32`, `i16`. **Strings**: client→server `u16 n, n bytes` (UTF-8, no terminator); server→client `u16 n+1, n bytes, 0x00` (the reader drops the last counted byte) **[verified]**.
- **BitGroup** (flags): bytes whose bit 0 = "another byte follows"; payload bits are bits 1..7, LSB-first, then continue in the next byte's bit 1. Reading past the supplied bytes yields `false`. `getIntWithXBits(n)` reads n bits LSB-first **[verified]**.
- Fixed point: positions `u16 = px*4`, radius `u32 = r*4` (new object) / `u32 = r*10` (update), zoom `u16 = z*1000`, angle `u8 = deg/2`.

## Domain lock (the real client refuses to run elsewhere)
`addCustomClassType` hides a check: the page's `document.domain`/`location.hostname` must end in one of `.mope.io`, `.m0pe.io`, `.learninganimals.club`, `.tailbite.me`, `.animalfun.club`, `.zooeducation.space`, otherwise it evaluates an undeclared identifier (`ReferenceError: data is not defined`) and the page never starts.
The test harness does not touch the client: it serves the untouched snapshot as `http://local.mope.io/` using Chromium's `--host-resolver-rules` (and maps every `*-gameserver.mope.io` to the local game server).
Console output is neutered by the client's anti-tamper, so verify behaviour from the server side.

## Handshake sequence [verified]
1. C→S `1`: `u8 1, u32 clientId, u32 86544311, u8 hasSession [str], u8 loggedIn [str, str]`.
2. S→C `1`: `str sessionId, u8 gameMode, u8 state, u16 players, u16 version(250), u8 seasonId` (client reloads if version > 250). Then S→C `65` (empty): only this reveals the Play button (after a 5.5 s timer).
3. C→S `2` (spectator join): `u8 2, u8 spectate(1), str name, u16 screenW, u16 screenH, u8 flag`; C→S `17`: `u16 w, u16 h` on every resize.
4. S→C `3` (spectating=1) puts the client in spectator view and re-opens the menu. **Do not send `2` (ok) here**: its handler hides the start menu.
5. Play: C→S `2` with `spectate=0` and the nick. S→C **`3` (spectating=0), `6`, `18`, then `2`** (ok last, because `2` hides the menu and `3` shows it).

## Server→client opcodes
| op | layout |
|---|---|
| 1 | see handshake |
| 2 | `u8 ok, str msg, u8 flag` — ok=0 shows `msg`; ok=1 hides the menu (flag=1 then adds `u16,str` = a message with an id) |
| 3 | `u8 spectating, u16 mapW, u16 mapH, u8 gameMode, u16 camX*4, u16 camY*4, u16 zoom*1000`, then minimap block |
| 4 | world update (below) |
| 6 | empty — "you are alive" |
| 8 | leaderboard `u16 myRank, u8 n, n×{u16 rank, str name, u32 score}` |
| 10 | `u16 players` (+ `u32×3` infected/recovered/deaths in mode 6) |
| 14 | death `u8 cause, u32 score, str killer` (+ recap, see 64) |
| 18 | animal change `u8 animalType, u8 species, u8 kind(0 downgrade,1 new,2 silent), u32 myObjectId, u32 ?, 4×{u8 n, n×u8 1-based ids}` (the four lists: unlocked/available evolutions and similar) |
| 24 | upgrade menu `u8 t; t∈{0,1}: …` (helper `a0_0x11ab98`, not yet decoded in detail) |
| 19 | chat bubble: `u32 objectId, str text` **[verified]** (shown above that object for 4 s, max 5 lines) |
| 62 / 63 / 67 | 62/67 toast `str`; **63 is NOT chat**: `u32 n, str js` is an anti-bot challenge the client `eval()`s and answers with c2s 62 `str(result "|" n)`. A server must never send it. |
| 64 / 65 | empty |
| 69 | `str` JSON player list (dev) |
| 102 | `u8,u8` server full |
Gameplay opcodes not listed (11,16,19,23,25,56,58,59 …) are tabulated in `docs/2020-client-protocol-findings.md`.

### Minimap block (op 3, after the camera)
`8×u16`: oceanW, oceanH, snowW, snowH, desertW, desertH, landW, landH; then 12 groups, each `u16 count` + entries:
1 lake rects `4×u16`; 2 `{u8 r/5, u16 x, u16 y}`; 3–7 `{u8 x, u8 y, u8 r/5}` (x,y in 1/200 of the map); 8–9 `{u8 x, u8 y}`; 10–11 `{u8,u8,u8}`; 12 river/forest rects `4×u16`. Empty groups are valid [verified]. Group meanings/colours from the client: 1 water rects (`u16 w,h,cx,cy` world units), 2 orange circles `u8 r/5,u16 x,u16 y`, 3 blue (lakes), 4 brown #907A33 (mud), 5 ice #7BB7BB, 6 green, 7 sand #A89937, 8 red dots r=40, 9 blue dots r=50, 10 olive, 11 teal, 12 dark-green rects. Both servers fill 1 (rivers), 3 (lakes), 4 (mud), 5 (lakes inside the arctic) and 11 (lakes inside the desert = oases) from the world [verified in a screenshot]; the rest stay empty.

### World update (op 4)
Header: `u16 camX*4, u16 camY*4, u16 zoom*1000`; BitGroup `{admin overlay, [2 more bits if set], hasKingOfArena}` (+ `u32 id, u16 x*4, u16 y*4`); `u8 n` × `{u16 x*4, u16 y*4, u8 inHole}`; `u8 flags`
(bit0 = nothing else follows; bit1 ability available, bit2 dive available, bit3 swap buttons, bits4/5/6 = usable/recharging/active, bit7);
if ability: `u8 abilityType`; if dive: `u8 {usable,recharging,active}`; BitGroup of 7 `{1v1 a,b,c, disable1v1Button, hasHealthStat, spectatingDead, infected}`; spectatingDead → `u32 spectatedId`, else `[u16/10 health] u8 ? , u8 n × {u8 id, str name, u8 aniType, u8 wins, u8 rank, u8 kills, u16/100 duration}`;
`u8 water%, u8 ?, u32 xp, u8 ?, u8 hasTreeList [u8 count, count×u32]`, (mode 6: `u8`), `u32 timer, str status` ("PAUSED" is special). Then
`u16 n` new objects, `u16 n` × `{u32 id, update}`, `u16 n` × `{u32 id, u8 hasKiller [u32 killer]}`, then the game-mode tail (mode 0: empty; mode 5: `u16 humans, u16 zombies, zombies×{u16/4 x,u16/4 y,u16/10 r}, 3×u32 safe-zone`) **[header, mouse new/update objects verified]**.

New object: `u8 oType [, u8 secondary if oType ∈ {2,14,117,128}]`, `u32 id, u32 rad*4, u16 x*4, u16 y*4, u8 biome, u8 species`, BitGroup `{hasParent, isRect, hasAngle}`, `[u32 parent]`, `[u16 w, u16 h]`, `[u8 angle/2]`, `u8 seasonId`, then per-type data: oTypes 40/52/53/54/56 `u8 specType`; oType 71 `u8 species`; oTypes 5/9/13 `u16 innerRad*4`; **animals (oType 2)**: `str nick, u8 species, u8 subSpecies, u8 premiumSkin, u8 skinTheme [, u8 team in mode 3]` **[verified]**.

Update: `u16 x*4, u16 y*4, u32 rad*10, u8 specType`, (non-animals, non-14: `u8 specType2, u8 flying`), BitGroup `{hasHp, hurt}`, `[u8 hp%]`, `[u8 angle/2]` (only if the object was announced with an angle), then per-type data: clouds (110, 105) `u8 opacity%`; 5/9/13 `u16 innerRad*4`; **animals**: `u8 specType, u8 specType2, u8 angle/2 (+90°), u32 clientId`, BitGroup `{3-bit biome, 52 flags in the order of ANIMAL_FLAGS_2020}` (`isHideDevPrint` bit follows only if isDevMode), `[u8 dev]`, `u8 wins1v1, u8 playerNum`, conditional `u8`s for statue/constricted/webStuck/dirty/virus, `u32 hidingHoleId, u16 hidingHoleRad*4`, `[u8 zombie infection]` **[verified]**.

## Client→server opcodes
`1` hello, `2` spawn, `5` steer `i16 x, i16 y` (every 20 ms when the pointer moved) **[verified]**, `17` resize, `19` chat `str` **[verified]**, `24` upgrade pick `u8`, `52`/`53`/`56` 1v1 (below), `62` `str` (every 5 s), `71` login state, `20/21/26–30` ability keys (below), `255` ping.

## Object type ids
`1` land, `2` animal, `3` …, numeric constants `1…125` are listed at the top of the readable client (`a0_0x… = n`); the names were stripped by the obfuscator, so a name is only assigned here when its behaviour or sprite makes it certain.

## Findings from the live run (GameServer2020 + real client)
- Object-type ids are shared with the 2018 client for the basic world (1 land, 3 hill, 7 mud, 10 lake, 12 ocean, 16 arctic, 20–39 food, 33 beach, 40 river, 70 desert), but several types need custom data the 2018 client did not read: **10 lake** `u8 isDeathLake [u16]`, **40 river** `u8 specType, u16 streamHeight` (rect w/h in the base block), **70** `u8 speciesType`. Ids 71–132 are real 2020 types (71 species byte, 74 carcass, 80 crystal fire, 129 …) – this project's invented 2018-era desert foods (71–80) collide with them and are not sent to the 2020 client.
- Animal ids are the 2018 numbering (1 Mouse … 45 Snail, 50 Cobra …) extended: 77 Flamingo, 80 Woodpecker, 81 Peacock, 83 Desert Chipmunk, 86 Armadillo, 87 Fennec Fox, 90 Hyena, 92 Vulture, 97 Gobi Bear, 99 Bullet Ant, 101 Snowman, 108 Raven, 109 Kakapo.
- Some animal classes append fields after the shared animal data (written as zeros today): new `{69:u32, 58:u8, 77:u8, 89:u8, 32:u8, 46:u8, 100:u8,u8,u16}`, update `{29:u8,u16; 58:u8; 72:u8,u16,u16; 76:u16,u8; 77/89/32:u8; 101:u8,u8,u16; 106:u8,u8,u8}`.
- Op 24 (upgrade menu): `u8 type(0|1), u8 seasonId, u8 seconds, u8 n, n×{u8 animal, u8 biomeNum, u8 species, u8 subSpecies, u8 premiumSkin, u8 skinTheme}`; type 5 closes it (client pick: C→S `24, u8 index`).
- `server/test/p2020-reader.ts` is an independent op 4 reader written from the client's reader functions; `p2020-codec.test.ts` checks every packet the game server emits against it.

## Chat and ability keys [verified with the real client, tests/client-2020-chat.mjs]

* **c2s 19** `str text` (`u16 n`, n bytes, no NUL). Sent when the player presses Enter in `#chatinput`; the client drops lines its own filter rejects and
  `maxLength` is 100 on touch devices. Server policy (same as the 2018 server): alive players only, 1 line/second, control characters and `<>` stripped,
  trimmed, 80 characters, delivered to the speaker and every non-spectating connection within `gameplay.viewRadius`.
* **s2c 19** `u32 objectId, str text` → `object.gotChat(text)`; ignored if the id is not currently known to the client (so the speaker must be in the op 4 object set).
* **Ability / key packets**, all `u8 op [u8 down]` and sent on key transitions only (client function `a0_0x415889(key, down)`):

| op | key | body | server handling |
|---|---|---|---|
| 21 | Space (also the touch "HOLD TO RUN") | `u8 down` | `abilityInput(slot 0)` (run / first ability) |
| 20 | W (touch ability button) | `u8 down` | `abilityInput(slot 1)` |
| 26 | admin overlay only (dev camera) | none | state only |
| 27 | admin overlay only (touch "DOWN↓") | none | state only |
| 28 | S | `u8 down` | state only |
| 29 | E | `u8 down` | state only |
| 30 | D | `u8 down` | state only |

  **What 26–30 are (decoded):** 26/27 are sent only while the *admin overlay* header bit is set (`a0_0x2a9772`; dev camera up/down, touch label "DOWN↓"), which our servers never enable, so no real player sends them.
  28/29/30 are the held-key state of S/E/D. The only gameplay hook found in the client is Black Dragon (animal 46): pressing S also sends c2s 59 (`u8 59, u8 0`), which toggles that animal's
  "APEX KILLS" panel (s2c 59 type 1: `u8 seconds` + 13 kill counts read in the order 46, 71, 73, 70, 72, 95, 68, 14, 53, 24, 61, 32, 96; the wheel draws them as a ring, lit when > 0).
  **Implemented (both servers):** a Black Dragon records kills of those animals (`Game.apexRecord`); S opens the panel (the client sends c2s 59 on key down AND key up and toggles the panel itself on every s2c 59, so the server opens only when closed and refreshes with close + re-open); once all 13 slots
  have a kill the player becomes a **King Dragon** (client animal 100, tier 17, never offered by the normal evolve menu). Caveat: the wheel includes Land/Sea/Ice/Dino Monster (71/70/72/73),
  Phoenix (68) and animals 95/96, which are not in our roster, so on the real servers those slots cannot be filled yet and Black Dragon itself is only reachable through the
  (non-client-compatible) Giant Scorpion; the mechanic is covered by unit tests (TS `p2020-codec.test.ts`, Java `ApexKillsTest`). The HUD side (what is usable/recharging) is already in the op 4 header ability bytes.

## 1v1, spectate, banner and custom-interface packets [layouts decoded from the client; server side is wire-only]

* **Invites arrive in the op 4 header**, not in their own packet: BitGroup bit 2 = `can1v1` (shows the 1v1 button), then `u8 ?`, `u8 n` × `{u8 id, str requestee, u8 aniType, u8 wins, u8 rank, u8 kills, u16 seconds*100}`. The client draws a "1v1 REQUEST" panel with Accept/Reject/Ignore.
* **c2s 52** `u8 0` = ask for a 1v1 (ignored if `disable1v1Button`). **c2s 53** `u8 action (1 accept, 0 reject, 2 ignore), u8 requestId`. **c2s 56** (no body) = BACK button of spectate mode.
* **s2c 56** `u8 on` toggles spectate mode (banner "SPECTATE MODE" + BACK button). **s2c 58** `u8 fontSize, str text` = banner for 3.5 s. **s2c 59** `u8 type` opens a custom player interface; a second 59 while one is open closes it. Type 1 "APEX KILLS": `u8 seconds, 13 × u8 animalId`; types 2/3 "CHOOSE MAIN/PASSIVE ABILITY": `u8 seconds, u8 selected, 3 × u8`.
* **Gameplay (both servers, `server/src/arena1v1.ts` / `Arena1v1.java`, verified with the real client)**: c2s 52 challenges the nearest free player within view radius -> that player gets an invite in the op 4 header
  (15 s, panel "1v1 REQUEST" with Accept/Reject/Ignore) plus an s2c 58 banner -> accept (c2s 53 `1, id`) moves both to the middle of the land biome, 250 px apart, with full HP and untouchable by others;
  contact damage each tick (0.5 x tier ratio x facing 0.3..1.3, so aiming matters) until one is at 0 HP or 60 s pass (more HP wins, tie = draw) -> both are put back where they were with full HP and 3 s of protection;
  the winner's win counter rises (animal update `wins`, shown by the client) and animals in a match carry the `isInArena` flag. Reject/ignore/expiry just drop the invite; leaving or dying ends a match.

## Per-animal extras (secondary types) [decoded from each class's readCustomData_*; verified for desync with an independent reader]

Appended after the shared animal data. New-object extras: 69 (ostrich baby) `u32 mommyId`; 58 (duck) `u8 isAttacking`; 77/89/32 `u8` (lava/charge level); 46 Black Dragon `u8 lava`; 100 King Dragon `u8 lava, u8 canUseTailslap, u16 tailState*100`.
Update extras (after the zombie byte): 58 `u8`; 77/89/32 `u8`; 46 Black Dragon `u8 lava`; 100 King Dragon `u8 lava, u8 canUseTailslap, u16 tailState*100` (we send lava 100, slap ready, tail 0); 106 `u8 showHand, u8 showSpear, u8 canCreateFire`; **conditional/variable ones**
(a fixed zero-fill here desyncs the stream, which the first implementation did): 29 `if usingAbility: u8 isAnimal, u16 objType`; 72 `u8 n, n x {i16 x*100, i16 y*100, u16 rad*100, u16 angle*100}`;
76 `if usingAbility && !flying: u16 animalType, u8 species`. Values are still zeros (no engine state behind them), but the shapes are now exact; `writeAnimalExtraUpd` (TS) / `extraUpd` (Java).

## Desert food object ids [verified: tests/client-2020-desert.mjs]

The client registers these food classes (none has custom data): Cactus **82**, Mango 89, DateFruit **90**, Melon **91**, MelonSlice **92**, CactusPear **93**, Orange **95**, AloeveraPlant **96**, AloeveraLeaf **97**.
The 2018-era numbering we invented (71-80) collided with other real 2020 types (72 SinkHole, 74 AnimalCarcass, 75 Chilli, 76 SafeArea, 80 IceCrystal), so both 2020 servers map foods with
`foodOType2020` / `Codec2020.foodOType`: ids <= 70 pass through, desert foods use the ids above, `plankton` and `mushroom_bush` (no 2020 class) are not sent.
The snapshot ships no `img/**` game art, so these foods drew nothing. `tools/make_desert_food_art.py` now draws ORIGINAL placeholder sprites (our own flat designs, not copies) into `client/original-art/img/desert/food/<folder>/<name>.png` plus the white `_e` edible outline variants; `tools/integrate_assets_2020.rb` links them into `build/client-2020` (also under the `assets/s/1/` season prefix the client requests) and `tests/lib/overlay.mjs` serves them. Verified with `CLIENT_ROOT=build/client-2020 node tests/client-2020-desert.mjs --screenshot out.png`.

## AI creature ids [verified: server/test/p2020-ai-ids.test.ts]

Snail 45, Chipmunk 33, Lemming 60, Duck 58, Duckling 59 are the client's own animal ids (read from its animal-info and class-registration tables); so are the ids of every player animal we map.
AI creatures that look like plain circles in the real client are a missing-art effect: the snapshot ships none of `skins/**` (e.g. `skins/arctic/lemming`, `skins/ocean/snail/*`), so the client falls back to a coloured circle.

## King Dragon / Black Dragon (decoded from the 2020 client)
- **Black Dragon (46)**: extras `u8 lava` (new object and update). The wings are drawn faded when `lava < 50` (the animal "drinks lava instead of water"); the APEX KILLS wheel is its S-key panel.
- **King Dragon (100)** (`window.KingDragon`): ability name **"Firestream & Tail slap"**; upgrade text "You got firestream that burns your victim alive! Watch your tail and slap them hard."; name colour black.
  Extras `u8 lava, u8 canUseTailslap, u16 tailState*100` (new object and update). `lava` scales the nostril-glow alpha (0..100); `canUseTailslap` 0 draws the bone/tail pieces by `tailState`
  (<3 wind-up, 5..11 swing/fade), 1 draws the ready tail. Species 0..6 = King Dragon, Golden King Dragon, King Ripper, King Stan, King Shah, Queen Scarlet, Queen Celeste; the ability icon is `img/fire/<n>/0.png`
  with n = {0:1, 1:2, 2:4, 3:5, 4:6, 5:9, 6:8}[species]. We send lava 100, tail slap ready, tailState 0 (the firestream/tail-slap damage mechanics are not simulated).
- Earlier notes listed these extras under id 101; 101 is actually a tree object (`u16 foodType, u8 canopy`), corrected in both codecs.

## Completing the dragon line (roster, ids, milestones)
- **Real client ids for the late game** (decoded): 68 Phoenix, 70 Sea Monster, 71 Lava Monster (client name "Land Monster"), 72 Ice Monster, 73 Dino Monster, 95 Giant Scorpion, 96 Pterodactyl, 46 Black Dragon, 100 King Dragon. Giant Scorpion/Pterodactyl previously had provisional desert ids 1017/1016; they now use 95/96.
  The new tier-16 monsters and Phoenix use assumed XP numbers (same as their tier neighbours). Evolve path: Elephant/Mammoth/... -> Dragon/Pterodactyl/Phoenix (15) -> Giant Scorpion/monsters (16) -> Black Dragon (17) -> (APEX wheel) King Dragon.
- **Extras on the wire:** 95 `u8 poison`, 96 `u8 isGliding` (new + update), 72 `u8 nCrystals` on new objects (update already `u8 n + records`).
- The 2018 client's roster ends at id 61: `Game.compat` is `CLIENT_COMPATIBLE` (ids <= 61) for the 2018 server and `CLIENT_COMPATIBLE_2020` for the 2020 server, so 2018 players are never offered 2020-only animals.
- Two Black Dragons are the same tier, so the APEX wheel's Black Dragon slot would be unfillable; invented rule: the one with more XP (ties: lower id) can eat the other.
- **Fire milestones** (`shared/data/dragon-milestones.json`, thresholds ASSUMED except the wiki's 20M): Black Dragon "Multi Fireballs" 2 -> 3 (20M) -> 5 "MULTI FIRE" (30M) -> 7 -> 9 -> 11 "MAX FIRE" (60M); King Dragon "Firestream" 1 -> 2 sets "DOUBLE FIRE" (25M).
  `dragonBuff(animal, xp)` (TS `gameplay/src/rules.ts`, Java `Rules.dragonBuff`) gives the level; the 2020 servers announce each new buff with a banner (s2c 58). The servers do not simulate fire projectiles yet, so the counts are data + announcement only.

## Fire attacks, object updates, milestones (decoded / built)
- **FireBall = otype 18**, new-object custom data `u8 speciesType`, drawn from `img/fireball/<speciesType>/<0..4>.png` (5-frame flicker, sprite points up, so we send heading+90); it needs the angle byte (objGetsAngleUpdate). Fire patches are otype 70 (`u8 speciesType`).
- **Every update of a non-animal object** (not 2, not 14) carries `u8 specType2, u8 flying` after the first `u8 specType` (client `worldUpd_readMsgUpdate`). The encoder omitted them until fire objects were the first non-animal objects to be updated (fixed in both codecs).
- **Evolving changes the client class** (each animal class reads its own extras), so an animal whose type changed is announced again as a new object instead of an update.
- **Fire attacks** (`server/src/dragonfire.ts`, Java `DragonFire`; numbers reconstructed): W (c2s 20). Black Dragon = `dragonBuff().value` fireballs in a fan (3 s cooldown); Dragon = 1 fireball (+2 sprayed beside it at 3.5M XP); King Dragon = hold W for a firestream, `fireSets` streams trailing behind each other, spending an energy bar. Hits ignite (3 s burn, `onFire` flag), kills are credited to the dragon (XP, kills, APEX wheel). Dragons are fire-proof.
- **Ability milestones** (`shared/data/ability-milestones-2020.json`): tier 15 at 3.5M XP, tier 16 at 7.5M XP; Dragon (+2 sprayed fireballs, implemented), Phoenix (+1 tornado, +damage, +3 fire), T-Rex (longer bite, release damage, bleed-tick stun), Lava Monster (bigger sinkhole, 4-fireball square, 6-fire hexagon on collapse), Dino Monster (longer charge, 25% fall / 10% hit), Sea Monster (bigger whirlpool, 5-wave pentagon pushing inward), Giant Scorpion (longer shiver, +2% tick damage), Ice Monster (2 crystals in a V). Kraken/Yeti/King Crab/Pterodactyl are listed as `pendingSpec`.
  Only the Dragon's buff is simulated; the others are announced (banner) and exposed through `abilityBuff()` because their base abilities (tornado, jaw bite, sinkhole, charge, whirlpool, shiver, crystals) are not simulated by the servers yet. Shop skins dress the same animal (`store.json animal2020`), so `skinBuff()` is identical by construction (tested for every skin).

## AI creatures (all of them)
`tools/add_ai_animals.rb` reads the client's animal-info table and adds the AI-only animals missing from `food/ai-creatures-2020.json`: Deer 5, Frog 62, Ostrich 63, Pelican 64, Falcon 65, Snowy Owl 66, Baby Ostrich 69, Pigeon 74, Toucan 75 (with Snail 45, Lemming 60, Chipmunk 33, Duck 58, Duckling 59 that were there). The client ids are the client's own; biomes, XP, eater tiers and behaviour are ASSUMED (flagged `assumed` in the JSON). The 2020 servers announce them with `client2020AnimalId`; the 2018 server skips any type the 2018 client cannot draw (ids above 61). The script also draws original portrait + four walk frames per animal under `client/original-art/ai/<key>/`; no live sprite is copied or fetched.

## Upgrade-choice menu (s2c 24 / c2s 24) — decoded in full

Client handler `a0_0x11ab98` (menu build), draw loop (~line 4753 of `reference/2020-client-decoded/client.readable.js`), key handler (~29680), pick `a0_0x510c35`.

- **s2c 24** `u8 type`: `0` normal menu, `1` "Choose which animal to spawn as:" (1v1 style), `5` close (nothing follows). For 0/1: `u8 seasonId` (sprite season folder `assets/s/<id>`), `u8 seconds`, `u8 n`, then n × `u8 animal, u8 biome, u8 species, u8 subSpecies, u8 premiumSkin, u8 skinTheme`. The client builds a preview animal object per choice (so the button shows the right sprite/skin/biome backdrop) and labels it with the animal's name.
- **Layout (client side, nothing to send):** buttons are laid out in rows of 6; the first option is drawn 1.2x larger (it is the one Enter picks). Hotkeys per row: `1-7`, `Q E R T Y U I`, `A D F G H J K`, `Z X C V B N M`. Enter = first option. Tab is swallowed.
- **Countdown:** the title reads `Choose an upgrade: (auto in Ns)`; under 8 s it turns red and pulses. The client never picks for you: **the server must auto-pick when `seconds` runs out** — ours takes option 0 (`MENU_SECONDS = 15`, TS `p2020/game-server.ts`, Java `GameServer2020.java`).
- **c2s 24** `u8 index` into the list we sent (the client also closes its own menu on send). The server maps it onto the same compat-filtered list it announced.
- Tested with the real client: `tests/client-2020-upgrade-menu.mjs` (countdown drawn, auto-pick after 15 s, Enter picks first), plus `client-2020-evolve.mjs` (hotkey 1).
