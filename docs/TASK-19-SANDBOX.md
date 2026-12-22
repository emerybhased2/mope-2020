# Task 19 — Sandbox mode on the same engine

Status: **Done** (foundation). Spawning/evolution controls = Task 20, world admin = 21, player admin = 22, settings = 23, dashboard = 24.

## Principle: one engine
There is no second game. A sandbox server is the normal `server/` process started with `MODE=sandbox`; `Game(cfg, mode)` is the identical engine. The only engine change is a small `Rules` object (`paused`, `peaceful`, `xpMultiplier`, `invulnerable`) read in `step()`/`award()`. In normal mode the rules are fixed at defaults, and a test proves a sandbox `Game` with default rules is tick-for-tick identical to a normal one (positions, XP, food count after 100 ticks).

## Pieces
- `server/src/sandbox.ts` — `Sandbox` command layer (refuses to attach unless `game.mode === "sandbox"`): `status()`, `setRules(patch)` with strict validation, `resetRules()`, `resetWorld(seed?)` (new world, rules kept, clients disconnected and reconnect).
- `server/src/control.ts` — HTTP control API, only started for sandbox servers: env `CONTROL_PORT` (default game port + 100), `CONTROL_BIND` (default 127.0.0.1), bearer `SANDBOX_SECRET` (all requests rejected if unset). Routes: `GET /status`, `POST /rules`, `/rules/reset`, `/pause`, `/resume`, `/reset {seed?}`.
- Master: servers register a `mode`; `/matchmake` returns only `normal` servers unless `?mode=sandbox`; `/servers` shows `mode`.
- Region manager: instance config `mode: "sandbox"`, `controlPort`; env `MODE`, `CONTROL_PORT`, `SANDBOX_SECRET` passed to the child (only for sandbox instances).

## Security notes
Control API binds to loopback by default, needs a secret, never exists on normal servers. The browser client has no way to reach it; the later dashboard (Task 24) proxies to it server-side.

## Verification
server 23 tests (5 new in `sandbox.test.ts`), master 6, region-manager 10 — all pass. `node tests/sandbox-integration.mjs`: manager launches normal + sandbox instance, master separates them, control API auth, a live WebSocket player freezes on `/pause`, resumes, and `/reset` kicks the client into a new seed. Earlier integration tests (region, master) still pass.

## Not done
No client-facing sandbox UI yet (Task 24), no persistence of sandbox rules across restarts (Task 23 settings).

## Sandbox upgrading
Control routes (also whitelisted on the dashboard proxy) and text commands, TS and Java:
- `POST /player/upgrade {id, level?}` / `upgrade <id> [level]`: jump to the next milestone of the player's animal (Black/King Dragon fire levels 20M..60M XP, or the tier 15 / 16 ability buff at 3.5M / 7.5M XP). `playerInfo` now returns `buff` (current + next step) and, for a Black Dragon, the `apex` wheel counts. The XP cap is 100M so every fire level is reachable.
- `POST /player/apex {id, action: fill|clear|counts, counts?}` / `apex <id> fill|clear`: fill or clear the Black Dragon APEX wheel (filling makes a King Dragon).
- `GET /player/choices?id=` / `choices <id>` and `POST /player/choose {id, pick}` / `choose <id> <n|animal>`: the in-game upgrade menu (index or name); without an open menu it is a normal evolution.
- `GET /ai/types`, `POST /ai/spawn {type, count, near|x,y}` / `ai <type> [count] [nearId]`: every AI creature the 2020 client knows, including the 9 added by `tools/add_ai_animals.rb`.
- `GET /world` reports `forestCorner` (bottom-right for seed 1); `/animals` lists the new roster animals (King Dragon, Phoenix, the monsters, ...).
