import { test } from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path";
import { AI_CLIENT_ID, clientAnimalId } from "../src/game.js";
// The ids our servers use for AI creatures and player animals must be the ones the decoded 2020 client uses for the same animal names.
const src = fs.readFileSync(path.resolve(import.meta.dirname, "../../../../reference/2020-client-decoded/client.readable.js"), "utf8");
const consts = new Map<string, number>(); for (const m of src.matchAll(/^var (a0_0x[0-9a-f]+) = (\d+);/gm)) consts.set(m[1], Number(m[2]));
const idByName = new Map<string, number>(); for (const m of src.matchAll(/case (a0_0x[0-9a-f]+):\n\s+_0x[0-9a-f]+\.aniName = "([^"]+)";/g)) { const v = consts.get(m[1]); if (v !== undefined && !idByName.has(m[2])) idByName.set(m[2], v); }
// second source: classes registered for object type 2 (`setCustomClassForGameObjType(cls, 2, animalId)`), named by `window.<Name> = cls`
const winName = new Map<string, string>(); for (const m of src.matchAll(/^window\.(\w+) = (a0_0x[0-9a-f]+);/gm)) winName.set(m[2], m[1]);
for (const m of src.matchAll(/setCustomClassForGameObjType\((a0_0x[0-9a-f]+), a0_0x2ec1c6, (a0_0x[0-9a-f]+)\)/g)) { const n = winName.get(m[1]), v = consts.get(m[2]); if (n && v !== undefined && !idByName.has(n)) idByName.set(n, v); }
test("AI creature ids equal the 2020 client's animal ids", () => {
  const want: Record<string, string> = { snail: "Snail", lemming: "Lemming", chipmunk_ai: "Chipmunk", duck: "Duck", duckling: "Duckling" };
  for (const [key, name] of Object.entries(want)) assert.equal(AI_CLIENT_ID[key], idByName.get(name), `${key} -> ${name}`);
});
test("player animal ids equal the 2020 client's for every animal the client names", () => {
  let checked = 0; for (const [name, id] of idByName) { const mine = clientAnimalId(name); if (mine !== undefined && mine !== null) { assert.equal(mine, id, name); checked++; } }
  assert.ok(checked > 40, "compared " + checked);
});
