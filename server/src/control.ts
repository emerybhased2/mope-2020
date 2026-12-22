/** Authenticated HTTP control port of a sandbox game server (env CONTROL_PORT + SANDBOX_SECRET). Never exposed on normal servers. */
import http from "node:http"; import { timingSafeEqual } from "node:crypto";
import { Sandbox, SandboxError } from "./sandbox.js"; import type { GameServer } from "./net.js";
const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function createControl(srv: GameServer, secret: string, dataDir?: string): http.Server {
  const sb = new Sandbox(srv, dataDir); sb.restoreSettings();     // throws unless the server runs in sandbox mode
  return http.createServer(async (req, res) => {
    const send = (st: number, o: unknown) => { res.writeHead(st, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); };
    try {
      const u = new URL(req.url ?? "/", "http://x"), tok = (req.headers.authorization ?? "").replace(/^Bearer /i, "");
      if (!secret || !tok || !eq(tok, secret)) return send(401, { error: "unauthorized" });
      let b: any = {}; if (req.method === "POST") { let s = ""; for await (const c of req) { s += c; if (s.length > 65536) return send(413, { error: "too_large" }); } if (s) b = JSON.parse(s); }
      const key = `${req.method} ${u.pathname}`;
      if (key === "GET /status") return send(200, sb.status());
      if (key === "POST /rules") return send(200, { rules: sb.setRules(b) });
      if (key === "POST /rules/reset") return send(200, { rules: sb.resetRules() });
      if (key === "POST /pause") return send(200, { rules: sb.setRules({ paused: true }) });
      if (key === "POST /resume") return send(200, { rules: sb.setRules({ paused: false }) });
      if (key === "POST /reset") return send(200, sb.resetWorld(b.seed));
      if (key === "GET /animals") return send(200, { animals: sb.animals() });
      if (key === "POST /spawn") return send(201, sb.spawn(b));
      if (key === "POST /despawn") return send(200, sb.despawn(b));
      if (key === "POST /animal/select") return send(200, sb.select(b.id, b.animal));
      if (key === "POST /animal/evolve") return send(200, sb.evolve(b.id, b.animal, b.force === true));
      if (key === "POST /player/upgrade") return send(200, sb.upgrade(b.id, b));
      if (key === "POST /player/apex") return send(200, sb.apex(b.id, b));
      if (key === "GET /player/choices") return send(200, sb.choices(Number(u.searchParams.get("id"))));
      if (key === "POST /player/choose") return send(200, sb.choose(b.id, b.pick));
      if (key === "GET /ai/types") return send(200, { types: sb.aiTypes() });
      if (key === "POST /ai/spawn") return send(201, sb.spawnAi(b));
      if (key === "POST /animal/devolve") return send(200, sb.devolve(b.id));
      if (key === "POST /animal-config") return send(200, sb.setAnimalConfig(b.animal, b));
      if (key === "POST /animal-config/reset") return send(200, sb.resetAnimalConfig(b.animal));
      if (key === "GET /world") return send(200, sb.worldInfo());
      if (key === "POST /world/generate") return send(200, sb.generate(b));
      if (key === "POST /environment") return send(200, { environment: sb.setEnvironment(b) });
      if (key === "POST /environment/reset") return send(200, { environment: sb.resetEnvironment() });
      if (key === "POST /biome/food") return send(200, sb.setBiomeFood(b.biome, b.multiplier));
      if (key === "POST /food/spawn") return send(201, sb.spawnFood(b));
      if (key === "POST /food/clear") return send(200, sb.clearFood(b));
      if (key === "POST /food/rescatter") return send(200, sb.rescatterFood());
      if (key === "POST /ai/population") return send(200, sb.setAiPopulation(b.perBiome));
      if (key === "GET /audit") return send(200, { audit: sb.audit });
      if (key === "POST /command") return send(200, { result: sb.command(b.line) });
      if (key === "GET /player") return send(200, sb.playerInfo(Number(u.searchParams.get("id"))));
      if (key === "POST /player/xp") return send(200, sb.setXp(b.id, b));
      if (key === "POST /player/health") return send(200, sb.setHealth(b.id, b.hp));
      if (key === "POST /player/heal") return send(200, sb.heal(b.id));
      if (key === "POST /player/kill") return send(200, sb.kill(b.id));
      if (key === "POST /player/revive") return send(200, sb.revive(b.id));
      if (key === "POST /player/god") return send(200, sb.setGod(b.id, b.on));
      if (key === "POST /player/freeze") return send(200, sb.setFrozen(b.id, b.on));
      if (key === "POST /player/teleport") return send(200, sb.teleport(b.id, b));
      if (key === "POST /player/kick") return send(200, sb.kick(b.id));
      if (key === "GET /settings") return send(200, sb.getSettings());
      if (key === "POST /settings") return send(200, { settings: sb.applySettings(b) });
      if (key === "POST /settings/reset") return send(200, { settings: sb.resetSettings() });
      if (key === "GET /settings/presets") return send(200, sb.listPresets());
      if (key === "POST /settings/presets/save") return send(201, sb.savePreset(b.name));
      if (key === "POST /settings/presets/load") return send(200, { settings: sb.loadPreset(b.name) });
      if (key === "POST /settings/presets/delete") return send(200, sb.deletePreset(b.name));
      send(404, { error: "not_found" });
    } catch (e) { if (e instanceof SandboxError) return send(e.status, { error: e.message }); if (e instanceof SyntaxError) return send(400, { error: "bad_json" }); console.error(e); send(500, { error: "internal" }); }
  });
}
