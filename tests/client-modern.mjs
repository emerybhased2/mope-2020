// Boots the archived modern bundle (client-modern/public) against the mock directory; asserts it lists our lobby,
// POSTs /join, and opens the game WebSocket with a ticket. Gameplay is NOT covered (no modern protocol server).
import assert from "node:assert/strict"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url); const { chromium } = require("playwright");
const { server, frames } = await import("../client-modern/server.mjs");   // SITE=./public-2020 runs it inside the 2020 index.html
await new Promise(r => server.listen(0, r));
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
pg.on("pageerror", e => errs.push(e.message));
await pg.route(u => new URL(u).hostname !== "localhost", r => r.abort());
await pg.goto(`http://localhost:${server.address().port}/`);
await pg.waitForSelector("text=Local", { timeout: 15000 });
await pg.fill("input[placeholder*=name]", "tester"); await pg.click("text=Play"); await pg.waitForTimeout(3000);
const join = frames.find(f => f.join), open = frames.find(f => f.wsOpen), hello = frames.find(f => f.bin);
assert.ok(join && JSON.parse(join.join).lobbyId === "local-1", "join POSTed");
assert.match(open.wsOpen, /ticket=local-ticket/); assert.equal(hello.len, 5, "5-byte hello");
assert.deepEqual(errs, []); console.log("client-modern OK (connects; hello", hello.hex + ")");
await b.close(); server.close(); process.exit(0);
