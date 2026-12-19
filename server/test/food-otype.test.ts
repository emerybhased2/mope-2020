import test from "node:test"; import assert from "node:assert/strict";
import { FOOD } from "../../food/src/data.js"; import { SPAWNABLE_FOOD } from "../../food/src/food.js"; import { FOOD_OTYPE } from "../src/wire.js";
test("every spawnable food has a client object type, and types are unique", () => {
  for (const f of FOOD) if (SPAWNABLE_FOOD(f.key)) assert.ok(FOOD_OTYPE[f.key] !== undefined, `no object type for ${f.key}`);
  const t = Object.values(FOOD_OTYPE); assert.equal(new Set(t).size, t.length);
});
