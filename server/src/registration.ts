// Optional registration with the master server (Task 16): env MASTER_URL enables it.
//   MASTER_URL=http://master:7510 MASTER_SECRET=… SERVER_ID=us-east-1 SERVER_NAME="USA-East 1" SERVER_REGION=USA-East PUBLIC_HOST=play.example.com
export interface RegistrationOpts { url: string; secret: string; id: string; name: string; region: string; host: string; port: number; wssPort: number; capacity: number; mode?: string; intervalMs?: number }
export function startRegistration(o: RegistrationOpts, playerCount: () => number, log: (m: string) => void = console.log) {
  const hdr = { "content-type": "application/json", authorization: `Bearer ${o.secret}` };
  const post = (p: string, b: unknown) => fetch(o.url + p, { method: "POST", headers: hdr, body: JSON.stringify(b), signal: AbortSignal.timeout(4000) });
  const reg = async () => { const r = await post("/register", { id: o.id, name: o.name, region: o.region, host: o.host, port: o.port, wssPort: o.wssPort, capacity: o.capacity, mode: o.mode }); if (!r.ok) throw new Error(`register ${r.status}`); log(`registered with master as ${o.id}`); };
  let registered = false;
  const beat = async () => {
    try {
      if (!registered) { await reg(); registered = true; }
      const r = await post("/heartbeat", { id: o.id, players: playerCount() });
      if (r.status === 404) registered = false;        // master restarted / purged us: register again next beat
    } catch (e) { registered = false; log(`master unreachable: ${(e as Error).message}`); }
  };
  void beat(); const t = setInterval(beat, o.intervalMs ?? 5000); t.unref();
  return { stop: async () => { clearInterval(t); try { await post("/deregister", { id: o.id }); } catch {} } };
}
