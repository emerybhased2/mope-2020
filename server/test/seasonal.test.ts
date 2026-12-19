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
