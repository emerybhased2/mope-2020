// Extracts the wire schemas of the archived modern mope.io client (reference/modern-live-*/site/c/SM_-3EyS.js).
// That module is generated codec code: every packet is a bit-packed struct whose decoder is regular enough to
// be read back mechanically. We parse the (prettier-formatted) source with acorn and emit schemas.json:
//   tables: decoders "outer" (server->client packets), "update" (entity-update records), encoders (client->server)
//   field kinds: uint{bits,xor} | bool | string | f32 | list{of} | opt{of}   (all fields in wire order)
// usage: node tools/extract-schema.mjs [--ref ../reference/modern-live-20261219] [--out schemas.json]
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url); const acorn = require("acorn"); const prettier = require("prettier");
const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const ref = path.resolve(here, arg("--ref", "../../reference/modern-live-20261219")); const outFile = path.resolve(here, arg("--out", "../schemas.json"));
const proto = fs.readdirSync(path.join(ref, "site/c")).map(f => path.join(ref, "site/c", f)).find(f => /new Uint8Array\(new Uint16Array\(\[1\]\)/.test(fs.readFileSync(f, "utf8").slice(0, 200)));
const src = await prettier.format(fs.readFileSync(proto, "utf8"), { parser: "babel" });
const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module" });
const T = (n) => src.slice(n.start, n.end);

// exports: { a:y, i:b, n:S, o:x, r:_, t:v }  -> i = outer decoders, n = encoders, o = update decoders
const exp = ast.body.find(n => n.type === "ExportNamedDeclaration" && !n.declaration);
const alias = Object.fromEntries(exp.specifiers.map(s => [s.exported.name, s.local.name]));
const tableOf = name => { for (const d of ast.body.filter(n => n.type === "VariableDeclaration").flatMap(n => n.declarations)) if (d.id.name === name && d.init?.type === "ObjectExpression") return d.init; };

const isBitLoop = s => s.type === "BlockStatement" && /for \(let \w+ = 0; \w+ < \d+;\)/.test(T(s));
const bitsOf = s => Number(T(s).match(/for \(let \w+ = 0; \w+ < (\d+);\)/)[1]);

const BOOL = /\(\w+\[\w+\+\+\] & 1\) == 1/;
function walk(stmts, out) {
  for (let k = 0; k < stmts.length; k++) {
    const s = stmts[k], t = T(s);
    if (s.type === "VariableDeclaration") {
      if (!/<< 8\)/.test(t) || /\bu\(/.test(t)) continue;
      // list header: `let p, m = r[o+0] | (r[o+1] << 8)`; the array is filled by the next ForStatement
      let f = k + 1, g = k + 1;
      while (g < stmts.length && !/\bu\(/.test(T(stmts[g])) && stmts[g].type !== "ForStatement") g++;
      if (g < stmts.length && stmts[g].type !== "ForStatement") { out.push({ k: "string", v: T(stmts[g]).match(/\((\w+) = u\(/)[1] }); k = g; continue; }   // un-braced string read
      while (f < stmts.length && stmts[f].type !== "ForStatement") f++;
      const loop = stmts[f], lt = T(loop);
      const v = (stmts[f + 1] ? T(stmts[f + 1]) : "").match(/^(\w+) = \w+;?$/)?.[1];
      if (/getFloat32/.test(lt)) out.push({ k: "list", of: { k: "f32" }, v });
      else { const inner = []; walk(loop.body.type === "BlockStatement" ? loop.body.body : [loop.body], inner); out.push({ k: "list", of: inner.length === 1 ? inner[0] : { k: "struct", fields: inner }, v }); }
      k = f + 1; continue;
    }
    if (s.type === "BlockStatement") {
      if (isBitLoop(s)) { out.push({ k: "uint", bits: bitsOf(s), xor: 0, v: t.match(/(\w+) = \w+ >>> 0;/)[1] }); continue; }
      if (/\bu\(/.test(t)) { out.push({ k: "string", v: t.match(/\((\w+) = u\(/)[1] }); continue; }
      continue;
    }
    if (s.type === "ExpressionStatement") {
      const m = t.match(/(\w+) = \(\1 \^ (\d+)\) >>> 0/);
      if (m) { const last = out[out.length - 1]; if (last?.k === "uint" && last.v === m[1]) last.xor = Number(m[2]); }
      if (/\[0\] = \w+\[\w+ \+ 0\]/.test(t) && /\[3\]/.test(t)) { out.push({ k: "f32", v: t.match(/\((\w+) = \w+\[0\]\)/)[1] }); continue; }
      if (BOOL.test(t)) { out.push({ k: "bool", v: t.match(/\((\w+) = \(\w+\[\w+\+\+\] & 1\) == 1/)[1] }); continue; }
      continue;
    }
    if (s.type === "IfStatement" && /= !1\)/.test(T(s.test)) || s.type === "IfStatement" && BOOL.test(T(s.test))) {
      const tt = T(s.test), inner = []; walk(s.consequent.body, inner);
      const of = inner.length === 1 ? inner[0] : { k: "struct", fields: inner };
      if (BOOL.test(tt)) out.push({ k: "opt", of, v: of.v });                         // own presence bit, then the value
      else out.push({ k: "when", flag: (tt.match(/(\w+) \|\| \(/) ?? (console.error("TEST:", tt), []))[1], of, v: of.v });    // present iff an earlier bool field is true
      continue;
    }
  }
}

function schemaOf(fn) {
  const body = fn.body.body; const fields = []; walk(body, fields);
  const obj = body.filter(s => s.type === "VariableDeclaration").flatMap(s => s.declarations).find(d => d.init?.type === "ObjectExpression");
  const byVar = Object.fromEntries(obj.init.properties.map(p => [p.value.name, p.key.name ?? p.key.value]));
  for (const m of T(fn).matchAll(/\w+\.(\w+) = (\w+)\)/g)) if (!(m[2] in byVar)) byVar[m[2]] = m[1];   // late-assigned optionals: `d.translateParams = o`
  const named = [];
  for (const f of fields) { const n = byVar[f.v]; if (n) named.push({ name: n, ...f }); else if (f.k !== "when") named.push({ ...f }); }
  const resolve = (f) => { delete f.v; if (f.of) resolve(f.of); if (f.fields) f.fields.forEach(resolve); };
  const nameOfVar = Object.fromEntries(fields.map(f => [f.v, byVar[f.v]]));
  for (const f of named) { if (f.k === "when") f.flag = nameOfVar[f.flag] ?? f.flag; }
  named.forEach(resolve);
  return { names: Object.values(byVar), fields: named };
}
function schemaOfEncoder(fn) {   // client->server: opcode byte first, then the same bit layout; fields in WRITE order
  const P = fn.params[0].name; let t = T(fn).replace(new RegExp(`\\b${P}\\.(\\$?\\w+)`, "g"), "e.$1"); const op = t.search(/\[\w+\+\+\] = \d+;/); t = t.slice(op).replace(/let (\w+) = l\(e\.(\$?\w+)/g, 'let $1x = e.$2;let $1 = l('); const fields = [];
  const parts = t.split(/(?=let \w+ = e\.\$?\w+(?: \?\? void 0 \?\? [^;,]+)?[;,])/).slice(1);
  for (const seg of parts) {
    const name = seg.match(/^let \w+ = e\.(\$?\w+)/)[1], opt = /!== void 0/.test(seg.slice(0, 90));
    let f;
    if (/for \(let \w+ = \d+; \w+ > 0;\)/.test(seg)) f = { name, k: "uint", bits: Number(seg.match(/for \(let \w+ = (\d+); \w+ > 0;\)/)[1]), xor: Number(seg.match(/\^ (\d+)\) >>> 0/)?.[1] ?? 0) };
    else if (/\bl\(/.test(seg)) f = { name, k: "string" };
    else if (/\? 1 : 0/.test(seg)) f = { name, k: "bool" };
    else if (/\[0\] = \w+ \?\? void 0 \?\? 0/.test(seg)) f = { name, k: "f32" };
    else f = { name, k: "unknown" };
    fields.push(opt ? { name, k: "opt", of: { ...f, name: undefined } } : f);
  }
  return { names: fields.map(f => f.name), fields };
}
const out = { source: path.relative(path.resolve(here, "../.."), proto), tables: {} };
for (const [label, ex] of [["outer", "i"], ["update", "o"], ["clientEncode", "n"]]) {
  const tab = tableOf(alias[ex]); out.tables[label] = {};
  for (const p of tab.properties) {
    const id = Number(p.key.value ?? p.key.name); const call = p.value.properties[0].value;     // decode: h(function..) | encode: m(function..)
    const fn = call.arguments[0];
    out.tables[label][id] = label === "clientEncode" ? schemaOfEncoder(fn) : schemaOf(fn);
  }
}
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
for (const [l, t] of Object.entries(out.tables)) console.log(l, Object.keys(t).length, "packets");
