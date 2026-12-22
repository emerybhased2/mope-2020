import { SKIN_ANIMAL, type AbilityMilestone, ABILITY_MILESTONES, ABILITY_MILESTONE_XP, DRAGON_MILESTONES, WINDOWS, ROSTER, byName, progOf, canon, type RosterAnimal } from "./data.js";

export type Relation = "prey" | "predator" | "neutral";
/** How `a` (tier) sees `b` (tier). Prey = a may bite/eat b; predator = b may eat a; otherwise neutral (can't hurt each other). */
export function relation(a: number, b: number): Relation {
  if (a === b) return "neutral";
  const w = WINDOWS[String(a)], p = w.prey, q = w.predators;
  if (p && b >= p[0] && b <= p[1]) return "prey";
  if (q && b >= q[0] && b <= q[1]) return "predator";
  return "neutral";
}
/** Reconstructed constants. SOURCED: tailBite XP 2%, tail-bite cooldown ~4 s, min respawn XP 15 (Mouse). Everything else is a labelled guess. */
export const RULES = {
  tailBiteXpLoss: 0.02, tailBiteCooldownMs: 4000, minRespawnXp: 15,
  killXpShare: 0.8,            // wiki: eating prey rewards "most of their XP" — 0.8 is a guess
  respawnXpKeep: 0.5,          // wiki gives no death XP rule — GUESS (tier is re-derived from kept XP)
  upgradeInvincibilityMs: 3000 // wiki: "a couple seconds" — guess
} as const;

export interface Player { name: string; tier: number; xp: number; pendingChoices: string[] | null }
/** XP thresholds: xpToEnter(tier) is the XP at which an animal of that tier was entered; evolving happens at its xpToEvolve. */
export const xpToEvolve = (animal: string): number | null => progOf.get(canon(animal))?.xpToEvolve ?? null;
export function choicesFor(animal: string): RosterAnimal[] {
  const into = progOf.get(canon(animal))?.evolvesInto ?? [];
  return into.map(n => byName.get(canon(n))).filter((x): x is RosterAnimal => !!x && canon(x.name) !== "king dragon");   // only animals in the 2020 roster; King Dragon is earned by the Black Dragon APEX KILLS wheel, never offered
}
export const spawnAnimal = (name: string): Player => ({ name, tier: byName.get(canon(name))!.tier!, xp: Math.max(RULES.minRespawnXp, progOf.get(canon(name))?.xpToEnter ?? 0), pendingChoices: null });

/** Add XP; when the evolve threshold is crossed, open the upgrade menu (choices come from the explicit wiki edges, roster-filtered). */
export function gainXp(p: Player, amount: number): Player {
  p.xp += amount;
  const t = xpToEvolve(p.name);
  if (t !== null && p.xp >= t && !p.pendingChoices) { const c = choicesFor(p.name); if (c.length) p.pendingChoices = c.map(a => a.name); }
  return p;
}
export function chooseUpgrade(p: Player, name: string): Player {
  if (!p.pendingChoices?.map(canon).includes(canon(name))) throw new Error(`${name} is not an offered upgrade`);
  const a = byName.get(canon(name))!; p.name = a.name; p.tier = a.tier!; p.pendingChoices = null;
  p.xp = Math.max(p.xp, progOf.get(canon(name))?.xpToEnter ?? 0); return p;
}
/** Result of `hunter` biting `victim`. Returns damage ratio inputs, not HP (HP unknown). */
export function bite(hunter: Player, victim: Player, nowMs: number, lastTailBiteMs = -Infinity): { kind: "none" | "bite" | "tailbite"; xpLostByVictim: number } {
  const rel = relation(hunter.tier, victim.tier);
  if (rel === "prey") return { kind: "bite", xpLostByVictim: 0 };
  if (rel === "predator") return nowMs - lastTailBiteMs >= RULES.tailBiteCooldownMs ? { kind: "tailbite", xpLostByVictim: 0 } : { kind: "none", xpLostByVictim: 0 };
  return { kind: "none", xpLostByVictim: 0 };
}
/** Killing prey transfers a share of its XP. A tail-bite on a predator costs the *predator* 2% of its XP and awards the same to the biter. */
export function killReward(victim: Player): number { return Math.floor(victim.xp * RULES.killXpShare); }
export function tailBiteXp(predator: Player): number { return Math.floor(predator.xp * RULES.tailBiteXpLoss); }
/** After death: respawn at the best animal whose entry XP <= kept XP (never below tier 1, min 15 XP). */
export function respawn(dead: Player, starterName = "Mouse"): Player { return respawnWithXp(Math.floor(dead.xp * RULES.respawnXpKeep), starterName); }
export function respawnWithXp(keptXp: number, starterName = "Mouse", allow: (name: string) => boolean = () => true): Player {
  const kept = Math.max(RULES.minRespawnXp, keptXp);
  let best = byName.get(canon(starterName))!;
  for (const a of ROSTER) { if (a.aiCreature || a.tier === null || !allow(a.name)) continue; const e = progOf.get(canon(a.name))?.xpToEnter; if (e !== null && e !== undefined && e <= kept && a.tier > best.tier!) best = a; }
  return { name: best.name, tier: best.tier!, xp: kept, pendingChoices: null };
}

/** Black Dragon / King Dragon fire buffs by XP milestone: `level` is the 0-based milestone reached, `value` the fireball count (Black) or fire-set count (King), `next` the XP of the next buff. */
export function dragonBuff(animal: string, xp: number): { stat: "fireballs" | "fireSets"; level: number; value: number; label?: string; next: number | null } | null {
  const m = DRAGON_MILESTONES[canon(animal)]; if (!m) return null;
  let level = 0; for (let i = 0; i < m.levels.length; i++) if (xp >= m.levels[i].xp) level = i;
  return { stat: m.stat, level, value: m.levels[level].value, label: m.levels[level].label, next: m.levels[level + 1]?.xp ?? null };
}

/** Tier 15 (3.5M XP) / tier 16 (7.5M XP) ability buffs: `active` once the animal has the XP. Skins never change the animal, so they inherit this (see `skinBuff`). */
export function abilityBuff(animal: string, xp: number): (AbilityMilestone & { active: boolean; xp: number }) | null {
  const m = ABILITY_MILESTONES[canon(animal)]; if (!m) return null; const need = ABILITY_MILESTONE_XP[String(m.tier)];
  return { ...m, xp: need, active: xp >= need };
}
/** Milestone buff of the animal a shop skin belongs to (identical to the plain animal's by construction). */
export const skinBuff = (skinId: string, xp: number) => SKIN_ANIMAL[skinId] ? abilityBuff(SKIN_ANIMAL[skinId], xp) : null;
