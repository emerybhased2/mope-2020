// Server registry: regional game servers register, heartbeat, drain and expire here.
import net from "node:net";
import dns from "node:dns/promises";

export type Status = "online" | "draining" | "offline";
export interface GameServer {
  id: string; name: string; region: string; mode: "normal" | "sandbox";
  host: string;          // hostname or IP the browser connects to (the client appends the game port)
  ipv4: string | null;   // dotted IPv4 (literal, or resolved by the master) - the key of the 2018 master packet
  port: number; wssPort: number; capacity: number; players: number;
  status: Status; registeredAt: number; lastSeen: number;
}
export class RegistryError extends Error { constructor(public status: number, public code: string) { super(code); } }
export const TTL_MS = 15_000;          // no heartbeat for this long => offline (clients see "unknown count")
export const PURGE_MS = 10 * 60_000;   // offline this long => forgotten
export const UNKNOWN_COUNT = 60000;    // 2018 client treats 60000 as "no count" (-1)

const str = (v: unknown, max: number, code: string) => { if (typeof v !== "string" || !v.length || v.length > max || /[\u0000-\u001f<>]/.test(v)) throw new RegistryError(400, code); return v; };
const num = (v: unknown, lo: number, hi: number, code: string) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new RegistryError(400, code); return n; };

export class Registry {
  servers = new Map<string, GameServer>();
  constructor(private now: () => number = Date.now, private resolve4: (h: string) => Promise<string | null> = defaultResolve4) {}

  async register(b: any): Promise<GameServer> {
    const id = str(b.id, 48, "bad_id"); if (!/^[\w.-]+$/.test(id)) throw new RegistryError(400, "bad_id");
    const host = str(b.host, 253, "bad_host");
    const prev = this.servers.get(id), t = this.now();
    const s: GameServer = {
      id, name: str(b.name ?? id, 32, "bad_name"), region: str(b.region, 32, "bad_region"), mode: b.mode === "sandbox" ? "sandbox" : "normal", host,
      ipv4: net.isIPv4(host) ? host : await this.resolve4(host),
      port: num(b.port ?? 7020, 1, 65535, "bad_port"), wssPort: num(b.wssPort ?? 7021, 1, 65535, "bad_port"),
      capacity: num(b.capacity ?? 100, 1, 10000, "bad_capacity"), players: 0,
      status: prev?.status === "draining" ? "draining" : "online", registeredAt: prev?.registeredAt ?? t, lastSeen: t,
    };
    this.servers.set(id, s); return s;
  }
  heartbeat(id: string, players: unknown): GameServer {
    const s = this.servers.get(id); if (!s) throw new RegistryError(404, "unknown_server");   // game server must re-register
    s.players = num(players, 0, 100000, "bad_players"); s.lastSeen = this.now(); if (s.status === "offline") s.status = "online";
    return s;
  }
  deregister(id: string) { return this.servers.delete(id); }
  setDraining(id: string, on: boolean) { const s = this.servers.get(id); if (!s) throw new RegistryError(404, "unknown_server"); s.status = on ? "draining" : "online"; return s; }
  sweep() {
    const t = this.now();
    for (const [id, s] of this.servers) {
      if (t - s.lastSeen > PURGE_MS) this.servers.delete(id);
      else if (t - s.lastSeen > TTL_MS && s.status !== "offline") s.status = "offline";
    }
  }
  list(): GameServer[] { return [...this.servers.values()]; }
  full(s: GameServer) { return s.players >= s.capacity; }
  /** joinable = online, not full, not draining */
  joinable(s: GameServer) { return s.status === "online" && !this.full(s); }
  totalPlayers() { return this.list().filter(s => s.status !== "offline").reduce((a, s) => a + s.players, 0); }

  /**
   * Matchmaking (reconstructed policy, not recovered from the original):
   * only joinable servers; prefer the requested region, else any region; within the pool fill the busiest server that is
   * below 80% capacity (keeps servers lively), and when all are above 80% take the emptiest.
   */
  matchmake(region?: string, exclude: string[] = [], mode: "normal" | "sandbox" = "normal"): GameServer | null {
    const ok = this.list().filter(s => this.joinable(s) && !exclude.includes(s.id) && s.mode === mode);   // sandbox servers are only matched on request
    const pool = (region && ok.filter(s => s.region === region).length) ? ok.filter(s => s.region === region) : ok;
    if (!pool.length) return null;
    const warm = pool.filter(s => s.players < s.capacity * 0.8).sort((a, b) => b.players - a.players || a.id.localeCompare(b.id));
    return warm[0] ?? pool.sort((a, b) => a.players - b.players || a.id.localeCompare(b.id))[0];
  }
}
async function defaultResolve4(host: string): Promise<string | null> {
  try { return (await dns.lookup(host, { family: 4 })).address; } catch { return null; }
}
