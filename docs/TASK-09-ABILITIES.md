# Task 9 — Animal abilities

**Deliverable:** `shared/data/abilities-2020.json` (76 animals), generated reproducibly by
`python3 -I shared/tools/build_abilities.py` from the Fandom tier wikitext (`docs/evidence/fandom-tiers/`) and the
2018 client's upgrade hints. Also embeds the 37 client ability-icon ids from `abilities/abilities-2018.json`.

Per animal: activation key(s) (`W`/`S`/hold), cooldown (where stated), effect tags (stun, dig, hide, charge, poison, fly, area, knockback…),
the condensed wiki description, the 2018 upgrade hint, sources. 68/76 have a trigger key; 8 are passive (e.g. Mouse, Shrimp,
Chipmunk, Desert Rat, Snail, Duck, Lemming, Snow Leopard); Meerkat/Fennec Fox keys are *inferred* (`triggerInferred: true`).

## What is NOT known (honest gaps)
- **Numbers:** damage, duration, range, stun time, speed multipliers → `values: null` for every animal. No archive or wiki page we have gives them.
  Only 2 cooldowns were stated (Cheetah 8 s — matches the 2018 client hint; Dragon 3 s). Task 14 must use reconstructed defaults, labelled as such.
- **Era:** wiki text describes the modern game; some behaviours (e.g. tier 16 abilities not interrupted by damage, Sept 2020 anti-teaming) may postdate or predate Dec 2020.
- Snail/Duck/Lemming have no wiki text; Lemming has no 2018 hint either.
- Tag extraction is keyword-based and approximate (spot-checked, not hand-verified for all 76; e.g. a stray `dive` tag on Mole).
- Lava/volcano-only mechanics are out of scope (no Volcano animals in the roster).

## Verification
`python3 -m unittest tests/test_abilities.py` (4 tests): one entry per roster animal, spot-checked abilities, no invented numbers, sources present.
