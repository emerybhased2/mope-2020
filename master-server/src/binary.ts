// The 2018 client's master protocol (big-endian) plus one reconstructed extension for hostname-addressed servers.
//   client -> master : [200]
//   master -> client : [100][u32 total players][u16 n]{ [u32 ipv4][u16 count] }*n        (2018 format; 60000 = unknown)
//                      [101][u16 n]{ [u8 hostLen][host bytes][u16 count] }*n               (extension: servers with no IPv4 key)
// The 2018 client only matches servers whose list entry `ip` equals the dotted IPv4 of a packet-100 row, so servers
// configured by hostname would never show counts. Packet 101 (delta #28) carries the hostname-keyed rows.
import { Registry, UNKNOWN_COUNT, GameServer } from "./registry.js";
const count = (r: Registry, s: GameServer) => (s.status === "offline" ? UNKNOWN_COUNT : Math.min(s.players, 59999));

export function encodeMasterReply(r: Registry): Uint8Array[] {
  const list = r.list(), withIp = list.filter(s => s.ipv4);
  const a = Buffer.alloc(1 + 4 + 2 + withIp.length * 6); let o = 0;
  a[o++] = 100; a.writeUInt32BE(r.totalPlayers(), o); o += 4; a.writeUInt16BE(withIp.length, o); o += 2;
  for (const s of withIp) { for (const p of s.ipv4!.split(".")) a[o++] = Number(p); a.writeUInt16BE(count(r, s), o); o += 2; }
  const out: Uint8Array[] = [a];
  // hostnames are matched by the client against the `host` in its server list, so send every named server (and IPv4 ones by name too)
  const named = list.filter(s => !net_isIPv4(s.host));
  if (named.length) {
    const parts: Buffer[] = [Buffer.from([101, named.length >> 8, named.length & 255])];
    for (const s of named) { const h = Buffer.from(s.host, "ascii"); const c = Buffer.alloc(2); c.writeUInt16BE(count(r, s)); parts.push(Buffer.from([h.length]), h, c); }
    out.push(Buffer.concat(parts));
  }
  return out;
}
const net_isIPv4 = (h: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h);
