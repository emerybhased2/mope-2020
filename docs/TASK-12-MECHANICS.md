# Task 12 — Core gameplay mechanics

**Data:** `shared/data/progression-2020.json` (`python3 -I shared/tools/build_progression.py`) — from the Fandom animal pages
(93 pages saved in `docs/evidence/fandom-animals/`, mechanics pages in `docs/evidence/fandom-mechanics/`; CC BY-SA, facts only).
Per animal: XP to enter, XP to evolve, **explicit upgrade edges** (72/73 parsed), prey/predator tier windows (54/61 parsed directly; per-tier
`tierWindows` fills the rest). This supersedes the "upgrade rule only" limitation noted in Task 8: edges are now sourced
(roster-filtered at use, since pages list post-2018 animals such as Pigeon or Deer).

**Code:** `gameplay/` (TypeScript): `relation(tierA, tierB)` → prey/predator/neutral, `gainXp` → upgrade menu, `chooseUpgrade`, `bite`,
`killReward`, `tailBiteXp`, `respawn`. `cd gameplay && npm test` (7 tests: window symmetry, thresholds, reachability of every playable animal, play-through, bites, respawn).

## Sourced rules
- Prey = tiers inside the per-tier window below it; predators the window above; outside = neutral (cannot hurt each other). Windows are symmetric (tested).
- Evolving happens at `xpToEvolve`; upgrade menu offers the next tier's animals (explicit edges); if XP jumps past the next tier, the menu shows the highest tier whose range was met (wiki, not yet implemented — Task 14).
- Tail bite: prey bite a predator's tail; victim loses **2% XP**, cooldown ≈ **4 s**; predators touching a tail is a normal bite.
- Mouse never respawns below **15 XP**. A King Dragon that dies respawns at tier 1 / 0 XP (not modelled; King Dragon is out of the roster).

## Reconstructed / unknown
- **HP and damage numbers** (wiki: "3 bites kill tier ≤?", "10 bites in a 1v1" fragments only): not modelled yet.
- Kill XP share (0.8, wiki says "most"), death XP retention (0.5; **no source**), upgrade invincibility (3 s) are guesses in `RULES`.
- Tier 17 windows assumed. The wiki is the modern game: thresholds may have changed since Dec 2020 (pages themselves record that the Lion/Croc/Dragon requirements were changed over time).
- Water/oxygen, diving, mud/hill movement, abilities' effects: not in this task's code (Task 9 data + Task 14 server).
