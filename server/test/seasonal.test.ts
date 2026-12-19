/** Dec-2020 changelog content (delta #41): rare Giraffe forms, kill coin rewards, 1/8 fruit trees. */
import test from "node:test"; import assert from "node:assert/strict";
import { rollForm, formCoins, formSkin, SEASONAL } from "../src/seasonal.js"; import { Rng } from "../../world-generation/src/rng.js";
import { DENSITY } from "../../food/src/food.js";

test("rollForm: only Giraffe rolls; frequencies match the changelog odds (50/500, 10/500, 20/700, 5/700)", () => {
  const r = new Rng(7); assert.equal(rollForm("Mouse", () => r.next()), null);
  const n = 200000, c: Record<string, number> = {}; for (let i = 0; i < n; i++) { const f = rollForm("Giraffe", () => r.next()) ?? "none"; c[f] = (c[f] ?? 0) + 1; }
  const near = (k: string, p: number) => assert.ok(Math.abs(c[k] / n - p) < 0.004, `${k}: ${c[k] / n} vs ${p}`);
  near("momaffie", 50 / 500); near("girabie", 10 / 500); near("whitegiraffe", 20 / 700); near("whitegiraffefamily", 5 / 700);
});
test("coin rewards (Dec 1): White Giraffe 200, Momaffie 50, Girabie 75; art ids resolve to bundled 2020 files", () => {
  assert.deepEqual(["whitegiraffe", "momaffie", "girabie", "nope"].map(formCoins), [200, 50, 75, 0]);
  assert.equal(formSkin("whitegiraffe"), "y2020_whitegiraffe"); assert.equal(formSkin("momaffie"), "frame_momaffie"); assert.equal(formSkin("girabie"), "frame_girabie");
  for (const s of SEASONAL.subspecies) if (s.art) assert.ok(/^[a-z0-9_]{1,64}$/.test(formSkin(s.form)!));
});
test("land fruit trees are 1/8 of the old density (Dec 1)", () => { assert.equal(DENSITY.banana, 4 / 8); assert.equal(DENSITY.coconut, 6 / 8); assert.deepEqual(SEASONAL.treeFruitChance, [1, 8]); });

/** Regression (client-vs-server flake, ~13% of runs): the 2018 client clears its whole object table on ANY spawn result, so the server
 *  must forget what it already sent on a spectate request too, or later updates reference objects the client no longer has. */
import { GameServer } from "../src/net.js"; import { WebSocket } from "ws";
test("a spectate spawn request after world updates makes the next world update re-add everything", async () => {
  const s = new GameServer({ port: 0, host: "127.0.0.1", seed: 3 }); await s.start();
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}`), got: Buffer[] = []; ws.on("message", d => got.push(Buffer.from(d as Buffer))); await new Promise(r => ws.on("open", r));
    const until = async (f: () => boolean) => { const t = Date.now(); while (!f()) { if (Date.now() - t > 4000) throw new Error("timeout"); await new Promise(r => setTimeout(r, 20)); } };
    ws.send(Buffer.from([2, 0, 0, 5, 0, 2, 208, 1])); await until(() => got.filter(b => b[0] === 4).length >= 2);   // join as spectator, receive world updates
    got.length = 0; ws.send(Buffer.from([2, 0, 0, 5, 0, 2, 208, 1])); await until(() => got.some(b => b[0] === 2));   // a second spectate request -> spawn result
    const after = got.slice(got.findIndex(b => b[0] === 2)); await until(() => got.slice(got.findIndex(b => b[0] === 2)).some(b => b[0] === 4));
    const wu = got.slice(got.findIndex(b => b[0] === 2)).find(b => b[0] === 4)!; void after;
    assert.ok(wu.length > 2000, "full re-add of the visible world (" + wu.length + " bytes)");
    ws.close();
  } finally { await s.stop(); }
});

import { menuBiome } from "../src/session.js";
test("upgrade menu: the variant byte is the button colour (0 land / 1 ocean / 2 arctic), decoded from the client", () => {
  assert.deepEqual(["Zebra", "Shark", "Polar Bear", "Blue Whale"].map(menuBiome), [0, 1, 2, 1]);
});
