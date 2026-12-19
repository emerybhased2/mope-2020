// Supervisor for independent game-server processes: one OS process per instance, restart policy, graceful drain/stop,
// rolling restarts. Process spawning, time and the master HTTP calls are injectable so the logic is unit-testable.
import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { ManagerCfg, InstanceCfg, RegionCfg, checkInstance, ConfigError } from "./config.js";

export type State = "stopped" | "starting" | "running" | "draining" | "stopping" | "crashed" | "failed";
export interface Instance {
  cfg: InstanceCfg; region: string; state: State; pid: number | null; startedAt: number | null; restarts: number;
  crashTimes: number[]; lastExit: { code: number | null; signal: string | null; at: number } | null; desired: "running" | "stopped";
}
export interface Deps {
  spawn: (cmd: string, args: string[], env: NodeJS.ProcessEnv) => ChildProcess;
  setTimeout: (f: () => void, ms: number) => NodeJS.Timeout; clearTimeout: (t: NodeJS.Timeout) => void; now: () => number;
  master: { drain(id: string, on: boolean): Promise<void>; players(id: string): Promise<number | null>; registered(id: string): Promise<boolean> } | null;
  log: (m: string) => void;
}
export const realDeps = (cfg: ManagerCfg, adminSecret: string, log = console.log): Deps => ({
  spawn: (cmd, args, env) => nodeSpawn(cmd, args, { env, stdio: ["ignore", "inherit", "inherit"] }),
  setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: t => clearTimeout(t), now: Date.now, log,
  master: cfg.masterUrl ? {
    drain: async (id, on) => { const r = await fetch(cfg.masterUrl + "/admin/drain", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${adminSecret}` }, body: JSON.stringify({ id, on }), signal: AbortSignal.timeout(4000) }); if (!r.ok && r.status !== 404) throw new Error(`drain ${r.status}`); },
    players: async id => { const r = await fetch(cfg.masterUrl + "/servers", { signal: AbortSignal.timeout(4000) }); const j: any = await r.json(); return j.servers.find((s: any) => s.id === id)?.players ?? null; },
    registered: async id => { const r = await fetch(cfg.masterUrl + "/servers", { signal: AbortSignal.timeout(4000) }); const j: any = await r.json(); return j.servers.some((s: any) => s.id === id && s.status === "online"); },
  } : null,
});

export class Manager {
  instances = new Map<string, Instance>(); private procs = new Map<string, ChildProcess>(); private timers = new Map<string, NodeJS.Timeout>();
  private ids = new Set<string>(); private ports = new Set<number>();
  constructor(public cfg: ManagerCfg, private d: Deps, private masterSecret = "", private sandboxSecret = "") {
    for (const r of cfg.regions) for (const i of r.instances) this.add(r.id, i);
  }
  add(region: string, raw: unknown): Instance {
    const cfg = checkInstance(raw, this.ids, this.ports);
    const inst: Instance = { cfg, region, state: "stopped", pid: null, startedAt: null, restarts: 0, crashTimes: [], lastExit: null, desired: "stopped" };
    this.instances.set(cfg.id, inst); return inst;
  }
  remove(id: string) {
    const i = this.get(id); if (i.state !== "stopped" && i.state !== "failed" && i.state !== "crashed") throw new ConfigError(`${id} is ${i.state}; stop it first`);
    this.instances.delete(id); this.ids.delete(id); this.ports.delete(i.cfg.port); if (i.cfg.wssPort) this.ports.delete(i.cfg.wssPort);
  }
  get(id: string): Instance { const i = this.instances.get(id); if (!i) throw new ConfigError(`unknown instance ${id}`); return i; }
  list() { return [...this.instances.values()].map(i => ({ id: i.cfg.id, region: i.region, state: i.state, pid: i.pid, port: i.cfg.port, name: i.cfg.name ?? i.cfg.id, mode: i.cfg.mode ?? "normal", controlPort: i.cfg.mode === "sandbox" ? (i.cfg.controlPort ?? i.cfg.port + 100) : null, capacity: i.cfg.capacity, seed: i.cfg.seed, restarts: i.restarts, startedAt: i.startedAt, lastExit: i.lastExit })); }

  private env(i: Instance): NodeJS.ProcessEnv {
    const c = i.cfg;
    return { ...process.env, ...(c.env ?? {}), PORT: String(c.port), WSS_PORT: String(c.wssPort ?? c.port + 1), SEED: String(c.seed), MAX_PLAYERS: String(c.capacity),
      SERVER_ID: c.id, MODE: c.mode ?? "normal", ...(c.mode === "sandbox" ? { CONTROL_PORT: String(c.controlPort ?? c.port + 100), SANDBOX_SECRET: this.sandboxSecret, SANDBOX_DATA: `${this.cfg.sandboxDataDir ?? "./sandbox-data"}/${c.id}` } : {}), SERVER_NAME: c.name ?? c.id, SERVER_REGION: i.region, PUBLIC_HOST: this.cfg.publicHost,
      ...(this.cfg.masterUrl ? { MASTER_URL: this.cfg.masterUrl, MASTER_SECRET: this.masterSecret } : {}) };
  }
  start(id: string): Instance {
    const i = this.get(id);
    if (["starting", "running", "draining"].includes(i.state)) return i;
    if (i.state === "stopping") throw new ConfigError(`${id} is stopping`);
    this.clearTimer(id); i.desired = "running"; i.state = "starting";
    const child = this.d.spawn(this.cfg.nodeBin ?? process.execPath, [this.cfg.serverEntry], this.env(i));
    this.procs.set(id, child); i.pid = child.pid ?? null; i.startedAt = this.d.now();
    child.once("spawn", () => { if (this.procs.get(id) === child && i.state === "starting") i.state = "running"; });
    child.once("error", e => this.d.log(`${id}: spawn error ${e.message}`));
    child.once("exit", (code, signal) => this.onExit(i, child, code, signal));
    this.d.log(`${id}: started (pid ${child.pid})`); return i;
  }
  private onExit(i: Instance, child: ChildProcess, code: number | null, signal: string | null) {
    if (this.procs.get(i.cfg.id) !== child) return;
    this.procs.delete(i.cfg.id); i.pid = null; i.lastExit = { code, signal, at: this.d.now() };
    if (i.desired === "stopped" || i.state === "stopping") { i.state = "stopped"; this.d.log(`${i.cfg.id}: stopped`); return; }
    // unexpected exit -> restart with backoff, give up when it crash-loops
    const t = this.d.now(), p = this.cfg.restart;
    i.crashTimes = i.crashTimes.filter(x => t - x < p.windowMs); i.crashTimes.push(t);
    if (i.crashTimes.length > p.maxPerWindow) { i.state = "failed"; this.d.log(`${i.cfg.id}: crash loop (${i.crashTimes.length} in ${p.windowMs}ms), giving up`); return; }
    i.state = "crashed"; const wait = p.backoffMs[Math.min(i.crashTimes.length - 1, p.backoffMs.length - 1)];
    this.d.log(`${i.cfg.id}: exited (code ${code}, signal ${signal}); restart in ${wait}ms`);
    this.timers.set(i.cfg.id, this.d.setTimeout(() => { this.timers.delete(i.cfg.id); if (i.desired === "running") { i.restarts++; this.start(i.cfg.id); } }, wait));
  }
  private clearTimer(id: string) { const t = this.timers.get(id); if (t) { this.d.clearTimeout(t); this.timers.delete(id); } }
  private sleep = (ms: number) => new Promise<void>(r => this.d.setTimeout(r, ms));

  /** Graceful stop: drain at the master (no new players), wait for players to leave (up to drainTimeoutMs), SIGTERM, SIGKILL after killTimeoutMs. */
  async stop(id: string, opts: { graceful?: boolean } = { graceful: true }): Promise<Instance> {
    const i = this.get(id); i.desired = "stopped"; this.clearTimer(id);
    const child = this.procs.get(id);
    if (!child) { i.state = i.state === "failed" ? "failed" : "stopped"; return i; }
    if (opts.graceful !== false && this.d.master && i.state === "running") {
      i.state = "draining";
      try {
        await this.d.master.drain(id, true);
        const until = this.d.now() + this.cfg.drainTimeoutMs;
        while (this.d.now() < until && this.procs.get(id) === child && (await this.d.master.players(id)) ) await this.sleep(1000);
      } catch (e) { this.d.log(`${id}: drain skipped (${(e as Error).message})`); }
    }
    if (this.procs.get(id) !== child) return i;           // exited by itself meanwhile
    i.state = "stopping"; this.d.log(`${id}: SIGTERM`); child.kill("SIGTERM");
    const killer = this.d.setTimeout(() => { if (this.procs.get(id) === child) { this.d.log(`${id}: SIGKILL`); child.kill("SIGKILL"); } }, this.cfg.killTimeoutMs);
    await new Promise<void>(r => child.once("exit", () => r())); this.d.clearTimeout(killer);
    return i;
  }
  async restart(id: string, opts?: { graceful?: boolean }) { await this.stop(id, opts); const i = this.get(id); i.state = "stopped"; return this.start(id); }
  /** Rolling restart of one region: one instance at a time; waits (up to waitMs) for it to re-register before moving on. */
  async rollingRestart(region: string, waitMs = 15_000) {
    for (const i of [...this.instances.values()].filter(x => x.region === region)) {
      await this.restart(i.cfg.id);
      if (this.d.master) { const until = this.d.now() + waitMs; while (this.d.now() < until && !(await this.d.master.registered(i.cfg.id).catch(() => false))) await this.sleep(500); }
    }
  }
  startAll() { for (const i of this.instances.values()) this.start(i.cfg.id); }
  async stopAll() { await Promise.all([...this.instances.keys()].map(id => this.stop(id, { graceful: false }))); }
}
export type { RegionCfg };
