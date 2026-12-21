# original/ — untouched 2020 snapshot
Source of truth: Arquivo.pt capture **20201203172055** of https://mope.io/ (raw `id_` replay, unmodified).
`untouched-2020-snapshot/MANIFEST.json` lists every file with capture timestamp, size and sha256.
Only captures from 2020-12-03 are included. Do not edit these files; reconstructed code lives elsewhere.

## Known gap: client.js
No 2020 capture of `client.js` exists in Arquivo.pt (loaded as `client.js?x=<Date.now()>`; replay falls back
to 2018-04-21 or 2025 copies, which are deliberately NOT stored here). Game logic is therefore reconstructed;
see docs/TASK-01-SNAPSHOT-SELECTION.md. Recovered by `asset-fetcher/recover_snapshot.py`.

## 2020 client.js
`untouched-2020-snapshot/client.js` was added from an owner-supplied upload (the Wayback capture of it was never found); its capture timestamp is
unknown (`ts: null` in MANIFEST.json). It is obfuscated; a readable derived copy lives in `reference/2020-client-decoded/` (not in this folder).
