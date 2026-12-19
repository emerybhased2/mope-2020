/** Shop skins (delta #38): equipped skin of the CURRENT animal travels account server -> game server -> other clients as s2c 26. */
import test from "node:test"; import assert from "node:assert/strict"; import { WebSocket } from "ws";
import { GameServer } from "../src/net.js"; import { AccountLink, cleanSkins } from "../src/accounts-link.js";

const until = async (f: () => boolean, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timeout"); await new Promise(r => setTimeout(r, 20)); } };
const play = (name = "") => Buffer.concat([Buffer.from([2, 0, name.length]), Buffer.from(name), Buffer.from([5, 0, 2, 208, 0])]);
const auth = (t: string) => { const b = Buffer.from(t); return Buffer.concat([Buffer.from([250, b.length >> 8, b.length & 255]), b]); };
const link = (skins: unknown) => new AccountLink({ url: "http://acc", secret: "S", fetch: (async () => new Response(JSON.stringify({ account: { id: "a", nickname: "Skinny", skins } }))) as any });

test("cleanSkins drops anything that is not a plain item id", () => {
  assert.deepEqual(cleanSkins({ Mouse: "mouse_gold", Bad: "../../x", Worse: "a b", N: 5 }), { Mouse: "mouse_gold" }); assert.deepEqual(cleanSkins(null), {});
});

test("other players in view are told the equipped skin; no skin for a different animal; cleared on change", async () => {
  const s = new GameServer({ port: 0, host: "127.0.0.1", seed: 3, accounts: link({ Mouse: "mouse_classic", Dragon: "dragon_gold" }) }); await s.start();
  try {
    const skinned = new WebSocket(`ws://127.0.0.1:${s.port}`), seen = new WebSocket(`ws://127.0.0.1:${s.port}`), got: { id: number; item: string }[] = [];
    seen.on("message", d => { const b = Buffer.from(d as Buffer); if (b[0] === 26) got.push({ id: b.readUInt32BE(1), item: b.subarray(7, 7 + b.readUInt16BE(5)).toString().replace(/\0/g, "") }); });
    await Promise.all([skinned, seen].map(w => new Promise(r => w.on("open", r)))); skinned.send(auth("t")); await new Promise(r => setTimeout(r, 100));
    skinned.send(play("Skinny")); seen.send(play("Watcher")); await until(() => [...s.game.players.values()].filter(p => p.alive).length === 2);
    const me = [...s.game.players.values()].find(p => p.name === "Skinny")!; const other = [...s.game.players.values()].find(p => p.name === "Watcher")!; me.x = other.x + 50; me.y = other.y; me.tx = me.x; me.ty = me.y;
    await until(() => got.some(g => g.id === me.id && g.item === "mouse_classic")); assert.ok(!got.some(g => g.id === other.id), "the plain player has no skin packet");
    me.prog.name = "Rabbit"; await until(() => got.some(g => g.id === me.id && g.item === "")); // no Rabbit skin equipped -> cleared
    skinned.close(); seen.close();
  } finally { await s.stop(); }
});
