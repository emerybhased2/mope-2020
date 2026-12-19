# Task 16 — Master server

**Status: Done (design reconstructed; original master not recoverable).** `master-server/` (Node 22 + TS, dependency: `ws`).

## Interfaces
| Who | Interface | Notes |
|---|---|---|
| 2018 client | WS `:7500` (`PORT_WS`; TLS 7501 via proxy). Send `[200]` → `[100][u32 total][u16 n]{[u32 ipv4][u16 count]}`; extension `[101][u16 n]{[u8 len][host][u16 count]}` | 60000 = unknown/offline. Verified by decoding with the client's own algorithm in tests |
| Game servers | HTTP `:7510` (`PORT_HTTP`), `Authorization: Bearer MASTER_SECRET`: `POST /register {id,name,region,host,port,wssPort,capacity}`, `POST /heartbeat {id,players}` (every 5 s), `POST /deregister` | Unknown id on heartbeat → 404 → server re-registers (master restart safe) |
| Operators | `POST /admin/drain {id,on}` with `ADMIN_SECRET` (separate secret) | draining servers stay up but get no new players |
| Web/discovery | `GET /servers`, `GET /matchmake?region=&exclude=`, `GET /config.js` (generates `window.MOPE_CONFIG` from the live registry), `GET /health` | CORS via `ALLOWED_ORIGINS` |

## Behaviour
- **Availability:** online → (15 s without heartbeat) offline (clients see "unknown count") → (10 min) purged. Heartbeat revives. Offline servers excluded from totals and matchmaking; full (`players ≥ capacity`) and draining servers are not joinable.
- **Matchmaking policy (our design):** requested region first (else any); among joinable servers pick the busiest below 80% capacity, otherwise the emptiest.
- **IPv4 vs hostname:** hostnames are resolved (`dns.lookup`, IPv4) so IP rows exist, and hostname rows (packet 101) are sent for every named server; the client patch C6 consumes them. Delta #28.
- **Game server side:** `server/src/registration.ts`, enabled by `MASTER_URL`, `MASTER_SECRET`, `SERVER_ID`, `SERVER_NAME`, `SERVER_REGION`, `PUBLIC_HOST`, `WSS_PORT`, `MAX_PLAYERS`.

## Tests
`cd master-server && npm test` (5: validation/DNS, TTL/revival/purge, matchmaking, packet formats decoded the way the 2018 client does, HTTP auth + ws). `node tests/master-integration.mjs`: master + real game server + real client — registration, heartbeat counts, `/config.js`, hostname row appears in the client's server list, drain blocks matchmaking.

## Not done
Client-side use of `/matchmake` (the 2018 client picks by its own ping test; the endpoint is for the page/launcher), multi-master replication, persistence of the registry (in-memory by design), per-region latency data. Server lifecycle/instances = Task 17.
