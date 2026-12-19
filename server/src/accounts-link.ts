/** Game server <-> account server link (Task 15). The reconstructed handshake: right after connecting, the client sends
 *  c2s opcode 250 `[250][u16 length][token utf8]` (no equivalent was recovered from 2020); the server verifies it with the
 *  account server's `/internal/verify` and, when a life ends, reports it with `/internal/record`. Anonymous play still works. */
export interface LinkOpts { url: string; secret: string; fetch?: typeof fetch; timeoutMs?: number }
export interface Verified { id: string; nickname: string; /** equipped shop skins by 2020 roster animal name (delta #38) */ skins: Record<string, string> }
export interface GameRecord { xp: number; kills: number; died: boolean; tier: number; bonusCoins?: number }
export class AccountLink {
  private f: typeof fetch;
  constructor(private o: LinkOpts) { this.f = o.fetch ?? fetch; }
  private async post(path: string, body: unknown): Promise<any | null> {
    try {
      const r = await this.f(this.o.url.replace(/\/$/, "") + path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${this.o.secret}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(this.o.timeoutMs ?? 4000) });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  }
  async verify(token: string): Promise<Verified | null> { if (!token || token.length > 200) return null; const j = await this.post("/internal/verify", { token }); return j?.account ? { id: String(j.account.id), nickname: String(j.account.nickname ?? ""), skins: cleanSkins(j.account.skins) } : null; }
  async record(accountId: string, r: GameRecord): Promise<boolean> { return (await this.post("/internal/record", { accountId, ...r })) !== null; }
}

/** item ids are [a-z0-9_]; anything else from the account server is dropped (they are sent to other clients and used as file names) */
export function cleanSkins(x: unknown): Record<string, string> {
  const out: Record<string, string> = {}; if (!x || typeof x !== "object") return out;
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) if (typeof v === "string" && /^[a-z0-9_]{1,64}$/.test(v) && k.length <= 40) out[k] = v;
  return out;
}
