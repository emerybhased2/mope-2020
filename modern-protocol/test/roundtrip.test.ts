// Verifies our codec against the ORIGINAL generated decoders from the archived modern client:
// random values -> our encoder -> the client's own decoder must return the same values (and vice versa).
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { createRequire } from "node:module"; import { fileURLToPath, pathToFileURL } from "node:url";
import { encodeBody, decodeBody, Field, Schema, V } from "../src/codec.js";
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, "../..");
const schemas = JSON.parse(fs.readFileSync(path.join(root, "schemas.json"), "utf8"));
const refDir = path.resolve(root, "../reference/modern-live-20261219/site/c");
const protoFile = fs.readdirSync(refDir).find(f => fs.readFileSync(path.join(refDir, f), "utf8").startsWith("new Uint8Array(new Uint16Array([1])"))!;
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "proto-")), "proto.mjs"); fs.copyFileSync(path.join(refDir, protoFile), tmp);
const real: any = await import(pathToFileURL(tmp).href);       // exports: i = outer decoders, o = update decoders
const clientDecode = (table: "outer" | "update", id: number, bytes: Uint8Array) =>
  real[table === "outer" ? "i" : "o"][id].decode({ buffer: bytes, offset: 0, bitOffset: 0, bitIndex: 0, endianness: true });

let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
function gen(f: Field, ctx: Record<string, V>): V {
  switch (f.k) {
    case "uint": return Math.floor(rnd() * 2 ** f.bits);
    case "bool": return rnd() < 0.5;
    case "string": return ["", "a", "héllo wörld", "x".repeat(40)][Math.floor(rnd() * 4)];
    case "f32": return Math.fround((rnd() - 0.5) * 2000);
    case "list": return Array.from({ length: Math.floor(rnd() * 5) }, () => gen(f.of, ctx));
    case "opt": return rnd() < 0.5 ? undefined : gen(f.of, ctx);
    case "when": return ctx[f.flag] ? gen(f.of, ctx) : undefined;
    case "struct": { const o: Record<string, V> = {}; for (const g of f.fields) o[g.name!] = gen(g, o); return o; }
  }
}
const strip = (o: any): any => Array.isArray(o) ? o.map(strip) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, strip(v)])) : o;

for (const table of ["outer", "update"] as const) for (const [id, s] of Object.entries<Schema>(schemas.tables[table])) {
  test(`${table} ${id}: our encoder -> client decoder`, () => {
    for (let n = 0; n < 200; n++) {
      const obj: Record<string, V> = {}; for (const f of s.fields) obj[f.name!] = gen(f, obj);
      const bytes = encodeBody(s, obj);
      const got = clientDecode(table, Number(id), bytes);
      // the generated decoders fill defaults for missing optionals (0 / "" / false); compare only present fields
      for (const k of Object.keys(got)) if (obj[k] === undefined) delete got[k];     // decoder default-fills absent optionals (e.g. when(flag) -> 0)
      assert.deepEqual(strip(got), strip(obj), `packet ${id} #${n}`);
      assert.deepEqual(strip(decodeBody(s, bytes)), strip(obj), "our decoder agrees");
    }
  });
}

// client -> server: the client's own encoders produce [opcode, body...]; our decoder must read them back.
for (const [id, s] of Object.entries<Schema>(schemas.tables.clientEncode)) {
  test(`clientEncode ${id}: client encoder -> our decoder`, () => {
    for (let n = 0; n < 100; n++) {
      const obj: Record<string, V> = {}; for (const f of s.fields) obj[f.name!] = gen(f, obj);
      const bytes: Uint8Array = real.n[id].encode(strip(obj));
      assert.equal(bytes[0], Number(id), "opcode byte");
      assert.deepEqual(strip(decodeBody(s, bytes.subarray(1))), strip(obj), `c2s ${id} #${n}`);
      assert.deepEqual(encodeBody(s, obj), bytes.subarray(1), "our encoder is byte-identical");
    }
  });
}
