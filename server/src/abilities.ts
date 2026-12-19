/** Ability state machine driven by the DECODED modern-bundle table (shared/data/animals-modern.json: ability1/2 Cooldown, Duration,
 *  InputMode, CancelCooldown per species). RECONSTRUCTED semantics (the bundle holds numbers, not server rules):
 *   - ready = not active and past its cooldown;  `hold`: active while the key is held, `toggle`: a press toggles;
 *   - `Duration` missing => a short pulse (PULSE_MS);  Infinity => runs until cancelled;  otherwise ends by itself after Duration;
 *   - ending (natural end or cancel) starts the cooldown; a cancel uses `CancelCooldown` when present (Infinity => the ability cannot be cancelled early).
 *  The ONLY gameplay effect is the `usingAbility` animal flag + HUD state; per-ability effects (dash, roar, bite ...) live in the unrecovered server. */
import fs from "node:fs";
import { canon } from "../../gameplay/src/data.js";

export interface AbilityDef { cooldownMs: number; durationMs: number | null; mode: "hold" | "toggle"; cancelCooldownMs: number | null }
export interface AbState { active: boolean; endsAt: number; cdEnd: number; cdTotal: number }
export const PULSE_MS = 400;

// 2020 roster name -> modern species key (names that differ). Everything else matches by normalising the name.
const ALIAS: Record<string, string> = { croc: "crocodile", hippo: "hippopotamus", "the kraken": "kraken", "killer whale": "orca", stringray: "stingray", "t-rex": "trex", "the yeti!": "yeti", rhino: "rhinoceros",
  "blackwidow spider": "black_widow", rattlesnake: "rattle_snake", "boa constrictor": "boa", "sea-horse": "sea_horse", "snow leopard": "snow_leopard" };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
export const modernKey = (name: string) => ALIAS[name.toLowerCase()] ?? norm(name);

interface Raw { ability1Cooldown?: number | string; ability1Duration?: number | string; ability1InputMode?: string; ability1CancelCooldown?: number | string; hasAbility2?: boolean;
  ability2Cooldown?: number | string; ability2Duration?: number | string; ability2InputMode?: string; ability2CancelCooldown?: number | string }
const num = (v: unknown): number | null => v === "inf" ? Infinity : typeof v === "number" ? v : null;
export function loadAbilityTable(file = new URL("../../../../shared/data/animals-modern.json", import.meta.url)): Map<string, [AbilityDef | null, AbilityDef | null]> {
  const raw = JSON.parse(fs.readFileSync(file, "utf8")).animals as Record<string, Raw>, out = new Map<string, [AbilityDef | null, AbilityDef | null]>();
  for (const [k, r] of Object.entries(raw)) {
    const mk = (n: 1 | 2): AbilityDef | null => {
      const mode = (r as any)[`ability${n}InputMode`]; if (!mode) return null;
      return { cooldownMs: num((r as any)[`ability${n}Cooldown`]) ?? 0, durationMs: num((r as any)[`ability${n}Duration`]), mode: mode === "toggle" ? "toggle" : "hold", cancelCooldownMs: num((r as any)[`ability${n}CancelCooldown`]) };
    };
    out.set(k, [mk(1), r.hasAbility2 ? mk(2) : null]);
  }
  return out;
}

export type Terrain = "land" | "water" | "mud";
/** explicit per-species speed multipliers by terrain from the decoded table (`terrainSpeedComfort`); missing = no override */
export function loadTerrainComfort(file = new URL("../../../../shared/data/animals-modern.json", import.meta.url)): Map<string, Partial<Record<Terrain, number>>> {
  const raw = JSON.parse(fs.readFileSync(file, "utf8")).animals as Record<string, { terrainSpeedComfort?: Partial<Record<Terrain, number>> }>, out = new Map<string, Partial<Record<Terrain, number>>>();
  for (const [k, r] of Object.entries(raw)) if (r.terrainSpeedComfort) out.set(k, r.terrainSpeedComfort); return out;
}
export class Abilities {
  private table = loadAbilityTable(); private comfort = loadTerrainComfort();
  terrainMul(animalName: string, t: Terrain): number | undefined { return this.comfort.get(modernKey(animalName))?.[t]; }
  defs(animalName: string): [AbilityDef | null, AbilityDef | null] { return this.table.get(modernKey(animalName)) ?? [null, null]; }
  fresh(): AbState[] { return [{ active: false, endsAt: 0, cdEnd: 0, cdTotal: 0 }, { active: false, endsAt: 0, cdEnd: 0, cdTotal: 0 }]; }
  ready(s: AbState, now: number) { return !s.active && now >= s.cdEnd; }
  private begin(def: AbilityDef, s: AbState, now: number) { s.active = true; s.endsAt = def.durationMs === null ? now + PULSE_MS : def.durationMs === Infinity ? Infinity : now + def.durationMs; }
  /** returns the cooldown (ms) that just started, if any (for s2c 25) */
  private finish(def: AbilityDef, s: AbState, now: number, cancelled: boolean): number | null {
    s.active = false; const cd = cancelled && def.cancelCooldownMs !== null ? def.cancelCooldownMs : def.cooldownMs;
    s.cdTotal = Number.isFinite(cd) ? cd : 0; s.cdEnd = now + s.cdTotal; return s.cdTotal > 0 ? s.cdTotal : null;
  }
  /** key press / release for a slot. Returns a started cooldown in ms, or null. */
  input(def: AbilityDef, s: AbState, pressed: boolean, now: number): number | null {
    if (def.mode === "hold") {
      if (pressed) { if (this.ready(s, now)) this.begin(def, s, now); return null; }
      if (s.active && def.durationMs !== null && !(def.cancelCooldownMs === Infinity && def.durationMs !== Infinity)) return this.finish(def, s, now, true);
      return null;
    }
    if (!pressed) return null;                                          // toggle: act on key-down only
    if (s.active) return def.cancelCooldownMs === Infinity && def.durationMs !== Infinity ? null : this.finish(def, s, now, true);
    if (this.ready(s, now)) this.begin(def, s, now); return null;
  }
  /** natural expiry; returns a started cooldown in ms, or null */
  tick(def: AbilityDef, s: AbState, now: number): number | null { return s.active && now >= s.endsAt ? this.finish(def, s, now, false) : null; }
}
