/** Sandbox command layer (Task 19). It does NOT contain a second game: every command mutates the same `Game` engine instance
 *  that normal servers run, through `game.rules` and the public Game API. Tasks 20-23 add spawning/world/player/config commands here. */
import { Game, DEFAULT_RULES, type Rules } from "./game.js";
import type { GameServer } from "./net.js";

export class SandboxError extends Error { constructor(public status: number, m: string) { super(m); } }
const RULE_KEYS: Record<keyof Rules, "boolean" | "number"> = { paused: "boolean", peaceful: "boolean", xpMultiplier: "number", invulnerable: "boolean" };

export class Sandbox {
  constructor(private srv: GameServer) { if (srv.game.mode !== "sandbox") throw new SandboxError(403, "not_a_sandbox_server"); }
  private get game(): Game { return this.srv.game; }
  status() {
    const g = this.game;
    return { mode: g.mode, tick: g.tick, seed: g.world.config.seed, world: { width: g.world.config.width, height: g.world.config.height }, rules: { ...g.rules },
      players: [...g.players.values()].map(p => ({ id: p.id, name: p.name, alive: p.alive, animal: p.prog.name, tier: p.prog.tier, xp: Math.floor(p.prog.xp), x: Math.round(p.x), y: Math.round(p.y) })),
      food: g.food.size, ai: g.ai.length, connections: this.srv.connectionCount };
  }
  setRules(patch: Record<string, unknown>) {
    const next: Rules = { ...this.game.rules };
    for (const [k, v] of Object.entries(patch)) {
      const t = RULE_KEYS[k as keyof Rules]; if (!t) throw new SandboxError(400, `unknown_rule:${k}`);
      if (typeof v !== t || (t === "number" && !(Number.isFinite(v as number) && (v as number) >= 0 && (v as number) <= 1000))) throw new SandboxError(400, `bad_value:${k}`);
      (next as any)[k] = v;
    }
    this.game.rules = next; return next;
  }
  resetRules() { this.game.rules = { ...DEFAULT_RULES }; return this.game.rules; }
  /** New world (optionally new seed). Connected clients are disconnected and reconnect into the fresh world. */
  resetWorld(seed?: number) {
    if (seed !== undefined && !Number.isInteger(seed)) throw new SandboxError(400, "bad_seed");
    const s = seed ?? this.game.world.config.seed, rules = this.game.rules;
    this.srv.kickAll(); this.srv.game = new Game({ seed: s }, "sandbox"); this.srv.game.rules = rules; return { seed: s };
  }
}
