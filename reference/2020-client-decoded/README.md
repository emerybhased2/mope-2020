# 2020 client.js, decoded (analysis copy)

`original/untouched-2020-snapshot/client.js` is the 2020 game client as supplied by the repository owner (3,890,513 bytes, one line,
javascript-obfuscator string-array encoding). It is kept byte-for-byte untouched.

`client.readable.js` is a DERIVED, readable copy for analysis only (not used by the build). Pipeline (all scripts in `tools/`):
1. `webcrack` (npm) formats the file (`npx webcrack client.js -o out`).
2. `decode-2020-client.cjs` rotates the string table (399 steps, as in the file's own rotation IIFE), runs the file's own base64 decoder with its
   anti-tamper self-check removed (that check loops forever on formatted code) and substitutes all 43,412 string lookups.
3. `inline-proxies.cjs` (run twice) inlines the control-flow "proxy objects" (`o.abcDe(a,b)` -> `a+b`, `o.xYz` -> literal).
4. `fold-dead-branches.cjs` folds opaque predicates (`if ("IDxwo" === "tdwRE")`) and annotates numeric `case` labels with their constant names.
Variable names stay obfuscated. `opcode-signatures-20{18,20}.json` come from `tools/opcode-signatures.cjs` (read-call sequence per incoming opcode).

Era evidence: 65 of the 89 element ids in the Dec-2020 `index.html` are referenced by this client (the rest are ad/YouTube containers);
it has the Xsolla store, Halloween skins, `/assets/s/` skin paths, `v3.2`, and the `*-gameserver.mope.io` server list.
