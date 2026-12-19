# Task 22 — Sandbox player administration

Status: **Done** (commands + engine hooks; UI is the Task 24 dashboard). Same control API/auth as Tasks 19-21. Every action works on real players and bots (kick: real players only).

## Commands
| Route | Body | Effect |
|---|---|---|
| `GET /player?id=` | – | Full state: animal, tier, XP and threshold, pending upgrade choices, hp, god, frozen, kills, position, connected |
| `POST /player/xp` | `id` + (`xp` set 0-10M **or** `delta` ±10M) | Changes XP exactly (the sandbox XP multiplier does not apply). Crossing the evolve threshold opens the normal upgrade menu; lowering XP never devolves |
| `POST /player/health` / `heal` | `id, hp 0-100` | Health is a **display percentage** (sent as `hpPct` in updates when < 100). The original damage model was never recovered and nothing lowers it in normal play. `hp 0` kills |
| `POST /player/kill` / `revive` | `id` | Kill (the death packet is sent with the next tick) / bring back using the normal respawn rule (half XP kept) |
| `POST /player/god` | `id, on` | Cannot be eaten; shown with the client's "invincible" flag |
| `POST /player/freeze` | `id, on` | Cannot move |
| `POST /player/teleport` | `id` + (`x,y` in world bounds or `to` = other entity) | Moves instantly and resets the movement target so the animal does not glide back |
| `POST /player/kick` | `id` | Closes the connection |
| `POST /command` | `{line}` | Text front-end: `players`, `info 5`, `xp 5 +100\|-20\|=2000`, `tp 5 100 200`, `tp 5 @7`, `hp 5 50`, `heal 5`, `kill 5`, `revive 5`, `god 5 on`, `freeze 5 off`, `kick 5`, `evolve 5 [animal]`, `animal 5 Fox` |
| `GET /audit` | – | Last 200 admin actions (time, action, args, result or error) |

## Engine changes
`Entity.hp/god/frozen` (defaults leave normal play unchanged), `Game.killEntity` + a pending-event queue (so out-of-band deaths are delivered), `Game.award(…, raw)`, `GameServer.kickPlayer/isConnected`, `hpPct` and god flag in replication.

## Verification
server 41 tests (6 new in `player-admin.test.ts`: xp, xp-vs-multiplier, health/kill/revive with death rule, god/freeze, teleport incl. client replica, kick/command parser/audit cap); `tests/sandbox-integration.mjs` extended with a live WebSocket player (xp via text command, teleport stays, god, kill → death packet 14 on the wire, revive, audit, bad command, kick); real-client E2E passes.

## Not done
Bans/IP blocking and account-level admin roles (Task 24 + account server), chat/broadcast messages (not in the 2018 protocol), a real HP model.
