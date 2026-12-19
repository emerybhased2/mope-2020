// Persistent account store: a single JSON file written atomically (tmp + rename).
// Chosen for zero native dependencies and trivial Docker volume mounting; the
// Store interface lets a database backend replace it later (Tasks 26-29).
import { promises as fs } from "node:fs";
import path from "node:path";

export interface Account {
  id: string;
  username: string;          // display name as registered
  usernameKey: string;       // lowercase unique key
  passwordHash: string;      // scrypt$N$salt$hash (base64)
  createdAt: number;
  lastLoginAt: number | null;
  failedLogins: number;
  lockedUntil: number;
  profile: Profile;
  banned?: { reason: string; at: number };
}
export interface Profile {
  nickname: string;
  coins: number;
  bestXp: number;
  totalXp: number;
  kills: number;
  deaths: number;
  gamesPlayed: number;
  highestTier: number;
  skin: string;              // selected skin id ("default" until shop exists)
  unlockedSkins: string[];
  gems?: number;             // GEMS wallet (MOPECOINS is `coins`)
  inventory?: string[];      // owned shop item ids
  loadout?: Record<string, string>;   // live animal id -> equipped item id
}
export interface SessionRec { tokenHash: string; accountId: string; createdAt: number; expiresAt: number; }
interface Data { version: 1; accounts: Record<string, Account>; sessions: Record<string, SessionRec>; }

export class Store {
  private data: Data = { version: 1, accounts: {}, sessions: {} };
  private writing: Promise<void> = Promise.resolve();
  constructor(private file: string | null) {}

  async load(): Promise<void> {
    if (!this.file) return;
    try {
      this.data = JSON.parse(await fs.readFile(this.file, "utf8"));
    } catch (e: any) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  private persist(): Promise<void> {
    if (!this.file) return Promise.resolve();
    const file = this.file;
    this.writing = this.writing.then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(this.data), { mode: 0o600 });
      await fs.rename(tmp, file);
    });
    return this.writing;
  }
  byId(id: string) { return this.data.accounts[id]; }
  byKey(key: string) { return Object.values(this.data.accounts).find((a) => a.usernameKey === key); }
  count() { return Object.keys(this.data.accounts).length; }
  async putAccount(a: Account) { this.data.accounts[a.id] = a; await this.persist(); }
  session(tokenHash: string) { return this.data.sessions[tokenHash]; }
  async putSession(s: SessionRec) { this.data.sessions[s.tokenHash] = s; await this.persist(); }
  async delSession(tokenHash: string) { delete this.data.sessions[tokenHash]; await this.persist(); }
  async purgeExpired(now: number) {
    let n = 0;
    for (const [k, s] of Object.entries(this.data.sessions)) if (s.expiresAt <= now) { delete this.data.sessions[k]; n++; }
    if (n) await this.persist();
    return n;
  }
  async delSessionsFor(accountId: string) {
    for (const [k, s] of Object.entries(this.data.sessions)) if (s.accountId === accountId) delete this.data.sessions[k];
    await this.persist();
  }
  async deleteAccount(id: string) { delete this.data.accounts[id]; await this.persist(); }
  all() { return Object.values(this.data.accounts); }
  async flush() { await this.persist(); }
}
