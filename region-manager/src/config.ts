// Region/instance configuration (JSON). Secrets are never in the file: MASTER_SECRET / ADMIN_SECRET come from the environment.
export interface InstanceCfg { id: string; name?: string; port: number; wssPort?: number; seed?: number; capacity?: number; mode?: "normal" | "sandbox"; controlPort?: number; env?: Record<string, string> }
export interface RegionCfg { id: string; instances: InstanceCfg[] }
export interface ManagerCfg {
  masterUrl?: string;                 // e.g. http://127.0.0.1:7510 ; without it instances run unregistered
  publicHost: string;                 // host browsers use to reach the instances
  serverEntry: string;                // path of the game server's main.js
  nodeBin?: string;
  sandboxDataDir?: string;           // per-instance settings/presets are stored in <dir>/<instanceId> (default ./sandbox-data)
  regions: RegionCfg[];
  restart: { maxPerWindow: number; windowMs: number; backoffMs: number[] };
  drainTimeoutMs: number; killTimeoutMs: number;
}
export const DEFAULTS = { restart: { maxPerWindow: 5, windowMs: 60_000, backoffMs: [500, 1000, 2000, 5000] }, drainTimeoutMs: 30_000, killTimeoutMs: 5_000 };
export class ConfigError extends Error {}

export function parseConfig(raw: any): ManagerCfg {
  const bad = (m: string): never => { throw new ConfigError(m); };
  if (!raw || typeof raw !== "object") bad("config must be an object");
  if (typeof raw.serverEntry !== "string" || !raw.serverEntry) bad("serverEntry required");
  if (typeof raw.publicHost !== "string" || !/^[\w.-]+$/.test(raw.publicHost)) bad("publicHost required (hostname or IP)");
  if (!Array.isArray(raw.regions) || !raw.regions.length) bad("regions must be a non-empty array");
  const ids = new Set<string>(), ports = new Set<number>();
  const regions: RegionCfg[] = raw.regions.map((r: any) => {
    if (typeof r?.id !== "string" || !/^[\w .\/-]{1,32}$/.test(r.id)) bad("region id invalid");
    if (!Array.isArray(r.instances) || !r.instances.length) bad(`region ${r.id}: instances required`);
    return { id: r.id, instances: r.instances.map((i: any) => checkInstance(i, ids, ports)) };
  });
  const restart = { ...DEFAULTS.restart, ...(raw.restart ?? {}) };
  if (!(restart.maxPerWindow >= 0) || !(restart.windowMs > 0) || !Array.isArray(restart.backoffMs) || !restart.backoffMs.length) bad("restart policy invalid");
  return { masterUrl: raw.masterUrl, publicHost: raw.publicHost, serverEntry: raw.serverEntry, nodeBin: raw.nodeBin, sandboxDataDir: raw.sandboxDataDir, regions, restart,
    drainTimeoutMs: raw.drainTimeoutMs ?? DEFAULTS.drainTimeoutMs, killTimeoutMs: raw.killTimeoutMs ?? DEFAULTS.killTimeoutMs };
}
export function checkInstance(i: any, ids: Set<string>, ports: Set<number>): InstanceCfg {
  const bad = (m: string): never => { throw new ConfigError(m); };
  if (typeof i?.id !== "string" || !/^[\w.-]{1,48}$/.test(i.id)) bad("instance id invalid");
  if (ids.has(i.id)) bad(`duplicate instance id ${i.id}`);
  const port = Number(i.port), wss = Number(i.wssPort ?? 0);
  if (!Number.isInteger(port) || port < 1 || port > 65535) bad(`${i.id}: bad port`);
  if (ports.has(port)) bad(`${i.id}: port ${port} already used`);
  if (wss && (!Number.isInteger(wss) || wss < 1 || wss > 65535 || ports.has(wss) || wss === port)) bad(`${i.id}: bad wssPort`);
  const cap = Number(i.capacity ?? 50); if (!Number.isInteger(cap) || cap < 1 || cap > 1000) bad(`${i.id}: capacity 1-1000`);
  const seed = Number(i.seed ?? 1); if (!Number.isInteger(seed)) bad(`${i.id}: seed must be an integer`);
  ids.add(i.id); ports.add(port); if (wss) ports.add(wss);
  if (i.mode !== undefined && i.mode !== "normal" && i.mode !== "sandbox") bad(`${i.id}: mode must be normal|sandbox`);
  const cp = Number(i.controlPort ?? 0); if (cp) { if (i.mode !== "sandbox") bad(`${i.id}: controlPort only for sandbox`); if (!Number.isInteger(cp) || cp < 1 || cp > 65535 || ports.has(cp) || cp === port || cp === wss) bad(`${i.id}: bad controlPort`); ports.add(cp); }
  return { id: i.id, name: i.name, port, wssPort: wss || undefined, seed, capacity: cap, mode: i.mode ?? "normal", controlPort: cp || undefined, env: i.env };
}
