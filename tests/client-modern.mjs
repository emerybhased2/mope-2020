// Boots the archived modern bundle (client-modern/public or public-2020) against the mock directory and our decoded-protocol
// game server (modern-protocol/): join -> spawn picker -> spawn -> HUD, then checks the pointer moves the animal.
// usage: node tests/client-modern.mjs   (SITE=./public-2020 runs it inside the 2020 index.html)
import assert from "node:assert/strict"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const { server, frames } = await import("../client-modern/server.mjs");
await new Promise(r => server.listen(0, r));
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [], warns = [];
pg.on("pageerror", e => errs.push(e.message));
pg.on("console", m => { const t = m.text().replace(/\x1b\[[0-9;]*m/g, ""); if (/Skipped a \d+-byte update|unknown entity|Protocol mismatch/.test(t)) warns.push(t); });
await pg.route(u => new URL(u).hostname !== "localhost", r => r.abort());
await pg.goto(`http://localhost:${server.address().port}/`);
await pg.waitForSelector("text=Local", { timeout: 15000 });
await pg.fill("input[placeholder*=name]", "tester"); await pg.waitForTimeout(500); await pg.click('button:has-text("Play")');
await pg.waitForSelector("text=Choose which animal to spawn as", { timeout: 10000 });
await pg.click("text=Mouse");
await pg.waitForSelector("text=/0 XP \\/ 100 XP/", { timeout: 10000 });
const mark = frames.length; await pg.mouse.move(640, 100); await pg.waitForTimeout(1500);
assert.ok(frames.slice(mark).some(f => f.bin && f.hex.startsWith("72")), "client streams pointer packets (opcode 114)");
assert.deepEqual(warns, [], "client reported unreadable/unknown updates: " + warns.join(" | "));
assert.deepEqual(errs, []); console.log("client-modern OK (join, spawn picker, spawn, HUD, pointer)");
await b.close(); server.close(); process.exit(0);
