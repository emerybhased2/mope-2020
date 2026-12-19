# Server regions (decoded)

**Request:** "decode all 2020 server regions". **Finding:** the 2020 regions cannot be decoded, because the 2020 server list was never archived. The 2020 snapshot (`original/untouched-2020-snapshot/`) has only an empty `<select id="serverSelect">` and the text "Finding Server..."; the list is built by the 2020 `client.js`, which no archive holds (docs/TASK-01). `tests/test_server_regions.py::test_2020_snapshot_has_no_server_list` asserts that no server IP or region name appears anywhere in the 2020 snapshot.

**What was decoded instead** — the only archived list, in the 2018-04-21 `client.js` (protocol 209), by `shared/tools/extract_server_regions.py` → `shared/data/server-regions.json` (source sha256 recorded, deterministic):

| Region id (as used by the client) | Servers |
|---|---|
| USA-East | 12 (USA 1–12) |
| USA-West | 6 (USA W 1–6) |
| Brazil/ USA-South | 5 (USA S 1–5) |
| Europe | 23 |
| Asia/Australia | 3 |

49 servers in total, each `{name, ip}`; the IPs are historical and are **never contacted** by any tool here. Connection logic from the same code: WebSocket on `7020` (`ws://`) or `7021` (`wss://` on https pages); each server is pinged with 3× opcode `255` round trips and the lowest average wins; the initial region is random among the first four (Asia/Australia is never the initial pick). Whether 2020 kept these regions, added the desert-era data centres, or changed counts is unknown (reconstruction, delta #40).

**Use in this repo:** region ids and ports/ping rule match our master/region-manager model (`region-manager/regions.example.json` now lists the five region ids, one instance each). The live Sevalla deployment runs one instance in `USA-East`. The modern 2026 directory uses different regions (australia-1, brazil-1, france-1, germany-1, russia-1, singapore-1, united-states-1..3 — hostnames in the modern bundle); those are not 2020 data and were not merged.

## Arquivo.pt sweep for a 2020 `client.js` (2026-12-19)

CDX sweep of `mope.io/*` on arquivo.pt, 2019-01-01 → 2022-12-31 (quarterly windows, 537 non-root URLs; query needs full 14-digit `from`/`to`). Result: **no capture of `/client.js` (or any game client) exists after 2018-04-21.** JavaScript captures in that range are only `adblockdet/ads.js`, `jquery_3_3_1.js`, `dfp.js` (ads), a Cloudflare script, Cloudflare challenge scripts (2022) and `ui_build/ui_bundle.js` (2021-06, a React UI bundle with no server list or game protocol; inspected, not archived into the repo). The 2020 server list therefore remains unrecoverable; the 2018 list stays the closest evidence.
