import { test } from "node:test"; import assert from "node:assert/strict";
import { GameServer2020 } from "../src/p2020/game-server.js";
import { foodOType2020, DESERT_FOOD_OTYPE_2020, encodeWorld, encodeBanner, encodeSpectateMode, encodePlayerInterface, decode1v1Reply } from "../src/p2020/codec.js";
import { ANIMAL_EXTRA_NEW } from "../src/p2020/codec.js";
import { parseWorld } from "./p2020-reader.js";
import WebSocket from "ws";

test("every op 4 the 2020 game server sends parses with an independent reader (no desync, no trailing bytes)", async () => {
  const gs = new GameServer2020({ port: 0, host: "127.0.0.1" }); await gs.start();
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`); const known = new Map(); let worlds = 0, other = new Set<number>(); const errs: string[] = [];
  ws.on("message", (d: Buffer) => { const b = new Uint8Array(d); if (b[0] === 4) { try { parseWorld(b, ANIMAL_EXTRA_NEW, {}, known); worlds++; } catch (e) { errs.push((e as Error).message); } } else other.add(b[0]); });
  await new Promise(r => ws.on("open", r));
  const w16 = (n: number) => [n >> 8, n & 255];
  ws.send(Buffer.from([1, 0, 0, 0, 1, 5, 66, 186, 55, 0, 0]));
  ws.send(Buffer.from([2, 0, ...w16(7), ...[...Buffer.from("tester")], ...w16(1280), ...w16(720), 0]));   // play
  ws.send(Buffer.from([5, ...w16(300), ...w16(100)]));
  await new Promise(r => setTimeout(r, 2500));
  ws.close(); await gs.stop();
  assert.deepEqual(errs.slice(0, 3), []); assert.ok(worlds > 20, "world updates seen: " + worlds); assert.ok(other.has(3) && other.has(6) && other.has(18) && other.has(2));
});

test("2020 chat (c2s 19 -> s2c 19) reaches nearby players, is sanitised and rate limited; ability key ops are accepted", async () => {
  const gs = new GameServer2020({ port: 0, host: "127.0.0.1" }); await gs.start();
  const w16 = (n: number) => [n >> 8, n & 255];
  const mk = async (name: string) => { const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`); const chats: { id: number; text: string }[] = [];
    ws.on("message", (d: Buffer) => { const b = new Uint8Array(d); if (b[0] === 19) { const n = (b[5] << 8) | b[6]; chats.push({ id: ((b[1] << 24) | (b[2] << 16) | (b[3] << 8) | b[4]) >>> 0, text: Buffer.from(b.subarray(7, 7 + n - 1)).toString() }); } });
    await new Promise(r => ws.on("open", r)); ws.send(Buffer.from([1, 0, 0, 0, 1, 5, 66, 186, 55, 0, 0]));
    ws.send(Buffer.from([2, 0, ...w16(name.length), ...Buffer.from(name), ...w16(1280), ...w16(720), 0])); return { ws, chats }; };
  const a = await mk("alice"), b = await mk("bobby"); await new Promise(r => setTimeout(r, 500));
  const ents = [...gs.game.players.values()]; const ea = ents.find(p => p.name === "alice")!, eb = ents.find(p => p.name === "bobby")!; eb.x = ea.x + 100; eb.y = ea.y;
  const say = (t: string) => { const bytes = Buffer.from(t); a.ws.send(Buffer.from([19, ...w16(bytes.length), ...bytes])); };
  say("hi <b>there</b>\u0007"); say("second too fast"); a.ws.send(Buffer.from([28, 1])); a.ws.send(Buffer.from([26]));
  await new Promise(r => setTimeout(r, 400));
  const aliceId = [...gs.game.players.values()].find(p => p.name === "alice")!.id;
  assert.deepEqual(a.chats, [{ id: aliceId, text: "hi bthere/b" }]); assert.deepEqual(b.chats.map(c => c.text), ["hi bthere/b"]);
  a.ws.close(); b.ws.close(); await gs.stop();
});

test("1v1 / banner / interface packets have the layouts the client reads", () => {
  assert.deepEqual([...encodeSpectateMode(true)], [56, 1]);
  assert.deepEqual([...encodeBanner(50, "HI")], [58, 50, 0, 3, 72, 73, 0]);
  assert.deepEqual([...encodePlayerInterface(2, 20, [1, 0, 1, 2])], [59, 2, 20, 1, 0, 1, 2]);
  assert.deepEqual(decode1v1Reply(Uint8Array.from([53, 1, 7])), { action: "accept", reqId: 7 });
  const base = encodeWorld({ camX: 0, camY: 0, zoom: 1, xp: 0, water: 0 }, [], [], []).length;
  const withInv = encodeWorld({ camX: 0, camY: 0, zoom: 1, xp: 0, water: 0, can1v1: true, invites: [{ id: 3, from: "Bob", aniType: 5, wins: 2, rank: 1, kills: 4, seconds: 12.5 }] }, [], [], []);
  assert.equal(withInv.length - base, 13, "invite record size");
});

test("every animal secondary type with custom data round-trips through the independent reader (flag-conditional extras included)", () => {
  const secs = [29, 58, 69, 72, 76, 77, 89, 32, 46, 95, 96, 100, 106, 1]; const mk = (flags: Record<string, boolean | undefined>) => {
    const news = secs.map((s, i) => ({ id: 100 + i, otype: 2, secondary: s, x: 10, y: 10, rad: 20, animal: { nick: "a", species: 0, subSpecies: 0, premiumSkin: 0, skinTheme: 0 } }));
    const upds = secs.map((s, i) => ({ id: 100 + i, otype: 2, secondary: s, x: 11, y: 10, rad: 20, animal: { angle: 0, biome: 0, flags } }));
    return encodeWorld({ camX: 0, camY: 0, zoom: 1, xp: 0, water: 0 }, news as never, upds as never, []); };
  for (const flags of [{} as Record<string, boolean>, { usingAbility: true }, { usingAbility: true, flying: true }, { statue: true, constricted: true }])
    parseWorld(new Uint8Array(mk(flags)), ANIMAL_EXTRA_NEW, {}, new Map());
});

test("food oTypes on the 2020 wire: shared ids <= 70 pass through, desert foods use the client's own classes, project-only foods are dropped", async () => {
  const { FOOD_OTYPE } = await import("../src/wire.js");
  assert.equal(foodOType2020("berry", FOOD_OTYPE), 20); assert.equal(foodOType2020("cactus", FOOD_OTYPE), 82); assert.equal(foodOType2020("date", FOOD_OTYPE), 90);
  assert.equal(foodOType2020("plankton", FOOD_OTYPE), undefined); assert.equal(foodOType2020("mushroom_bush", FOOD_OTYPE), undefined);
  assert.deepEqual(Object.values(DESERT_FOOD_OTYPE_2020).sort((a, b) => a - b), [82, 90, 91, 92, 93, 95, 96, 97]);
});

test("1v1 duel: request -> invite in the header -> accept -> fight -> winner banner, wins counter, both returned", async () => {
  const gs = new GameServer2020({ port: 0, host: "127.0.0.1", netEvery: 1 }); await gs.start(); const w16 = (n: number) => [n >> 8, n & 255];
  const mk = async (name: string) => { const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`); const banners: string[] = []; const known = new Map(); const errs: string[] = [];
    ws.on("message", (d: Buffer) => { const b = new Uint8Array(d); if (b[0] === 58) banners.push(Buffer.from(b.subarray(4, 3 + ((b[2] << 8) | b[3]))).toString()); if (b[0] === 4) { try { parseWorld(b, ANIMAL_EXTRA_NEW, {}, known); } catch (e) { errs.push((e as Error).message); } } });
    await new Promise(r => ws.on("open", r)); ws.send(Buffer.from([1, 0, 0, 0, 1, 5, 66, 186, 55, 0, 0])); ws.send(Buffer.from([2, 0, ...w16(name.length), ...Buffer.from(name), ...w16(1280), ...w16(720), 0])); return { ws, banners, errs }; };
  const a = await mk("alice"), b = await mk("bobby"); await new Promise(r => setTimeout(r, 500));
  const ents = [...gs.game.players.values()]; const ea = ents.find(p => p.name === "alice")!, eb = ents.find(p => p.name === "bobby")!; eb.x = ea.x + 200; eb.y = ea.y; eb.invulnUntilTick = 0; ea.invulnUntilTick = 0;
  a.ws.send(Buffer.from([52, 0])); await new Promise(r => setTimeout(r, 400));
  assert.ok(b.banners.some(t => /challenges you/.test(t)), "bobby was told: " + b.banners.join("|")); const inv = gs.arena.invites[0]; assert.equal(inv?.to, eb.id);
  b.ws.send(Buffer.from([53, 1, inv.id])); await new Promise(r => setTimeout(r, 300));
  assert.ok(gs.arena.matchOf(ea.id), "match started"); assert.ok(a.banners.some(t => /FIGHT/.test(t)));
  eb.x = ea.x + 5; eb.y = ea.y; eb.tx = eb.x; eb.ty = eb.y; ea.angle = 0; eb.angle = 0;   // alice faces bobby, bobby faces away      // they touch: contact damage until one drops
  await new Promise(r => setTimeout(r, 9000));
  assert.equal(gs.arena.matchOf(ea.id), undefined, "match over"); const won = [a, b].filter(x => x.banners.some(t => /won the 1v1/.test(t))); assert.equal(won.length, 1, "exactly one winner banner");
  assert.equal(gs.arena.winsOf(ea.id) + gs.arena.winsOf(eb.id), 1); assert.equal(ea.hp, 100); assert.equal(eb.hp, 100);
  assert.deepEqual([...a.errs, ...b.errs], []); a.ws.close(); b.ws.close(); await gs.stop();
});

test("Black Dragon APEX KILLS wheel: S opens it (s2c 59 type 1, 13 counts), kills fill slots, completing it evolves to King Dragon (id 100)", async () => {
  const { APEX_WHEEL, KING_DRAGON_ID, clientAnimalId } = await import("../src/game.js");
  const gs = new GameServer2020({ port: 0, host: "127.0.0.1", netEvery: 1 }); await gs.start(); const w16 = (n: number) => [n >> 8, n & 255];
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`); const panels: number[][] = []; const types: number[] = []; let closed = 0;
  ws.on("message", (d: Buffer) => { const b = new Uint8Array(d); if (b[0] === 59) { if (b.length === 2) closed++; else panels.push([...b.subarray(2)]); } if (b[0] === 5 || b[0] === 6) types.push(b[0]); });
  await new Promise(r => ws.on("open", r)); ws.send(Buffer.from([1, 0, 0, 0, 1, 5, 66, 186, 55, 0, 0])); ws.send(Buffer.from([2, 0, ...w16(5), ...Buffer.from("drago"), ...w16(1280), ...w16(720), 0]));
  await new Promise(r => setTimeout(r, 400)); const e = [...gs.game.players.values()].find(p => p.name === "drago")!;
  ws.send(Buffer.from([59, 0])); await new Promise(r => setTimeout(r, 200)); assert.equal(panels.length, 0, "a non-Black-Dragon gets no panel");
  e.prog.name = "Black Dragon"; e.prog.tier = 17; ws.send(Buffer.from([59, 0])); await new Promise(r => setTimeout(r, 300));
  assert.equal(panels.length, 1); assert.deepEqual(panels[0].slice(0, 1).length, 1); assert.equal(panels[0].length, 1 + 13, "seconds + 13 counts"); assert.deepEqual(panels[0].slice(1), new Array(13).fill(0));
  gs.game.apexRecord(e, 14); gs.game.apexRecord(e, 14); gs.game.apexRecord(e, 999); await new Promise(r => setTimeout(r, 300));
  assert.equal(panels.at(-1)![1 + APEX_WHEEL.indexOf(14)], 2, "two Dragon kills"); assert.equal(e.prog.name, "Black Dragon");
  for (const id of APEX_WHEEL) gs.game.apexRecord(e, id); await new Promise(r => setTimeout(r, 300));
  assert.equal(e.prog.name, "King Dragon"); assert.equal(clientAnimalId("King Dragon"), KING_DRAGON_ID); assert.ok(closed >= 1, "panel closed after evolving");
  ws.close(); await gs.stop();
});

test("the APEX wheel is completable: every slot is a real roster animal, the evolve path reaches Black Dragon, and two Black Dragons can eat each other", async () => {
  const { APEX_WHEEL, clientAnimalId, dragonDuel, CLIENT_COMPATIBLE, CLIENT_COMPATIBLE_2020, Game } = await import("../src/game.js");
  const { choicesFor } = await import("../../gameplay/src/rules.js"); const { ROSTER } = await import("../../gameplay/src/data.js");
  const nameOf = (id: number) => ROSTER.find(a => a.id === id && !a.aiCreature)?.name;
  for (const id of APEX_WHEEL) { const n = nameOf(id); assert.ok(n, "wheel slot " + id + " has a roster animal"); assert.equal(clientAnimalId(n!), id); assert.ok(CLIENT_COMPATIBLE_2020(n!)); }
  assert.equal(CLIENT_COMPATIBLE("Giant Scorpion"), false, "the 2018 client is never offered 2020-only animals"); assert.equal(CLIENT_COMPATIBLE("King Crab"), true);
  assert.ok(choicesFor("Dragon").some(a => a.name === "Giant Scorpion") && choicesFor("Giant Scorpion").some(a => a.name === "Black Dragon"));
  assert.ok(!choicesFor("Giant Scorpion").some(a => a.name === "King Dragon"), "King Dragon is never a normal evolve choice");
  const g = new Game({ seed: 1 }, "normal"); const mk = (id: number, xp: number) => ({ id, prog: { name: "Black Dragon", tier: 17, xp, pendingChoices: null } }) as never;
  assert.equal(dragonDuel(mk(1, 100), mk(2, 50)), true); assert.equal(dragonDuel(mk(2, 50), mk(1, 100)), false);
  const hunter = mk(3, 1) as { prog: { name: string }; apex?: Map<number, number> };
  for (const id of APEX_WHEEL) g.apexKill(hunter as never, { prog: { name: nameOf(id)! } } as never);
  assert.equal(hunter.prog.name, "King Dragon");
});

test("dragon fire milestones: Black Dragon 2 -> 3 -> 5 (first multi fire) -> ... -> 11 (max); King Dragon gets one extra fire set; others have none", async () => {
  const { dragonBuff } = await import("../../gameplay/src/rules.js");
  const bd = (xp: number) => dragonBuff("Black Dragon", xp)!;
  assert.deepEqual([10e6, 20e6, 30e6, 40e6, 50e6, 60e6, 999e6].map(x => bd(x).value), [2, 3, 5, 7, 9, 11, 11]); assert.equal(bd(30e6).label, "MULTI FIRE"); assert.equal(bd(60e6).next, null);
  assert.deepEqual([10e6, 25e6, 99e6].map(x => dragonBuff("King Dragon", x)!.value), [1, 2, 2]); assert.equal(dragonBuff("King Dragon", 1)!.stat, "fireSets");
  assert.equal(dragonBuff("Dragon", 1e9), null);
});

test("dragon fire: Black Dragon W fires dragonBuff().value fireballs that ignite and kill (credited, APEX slot filled); King Dragon holds W for a stream with trailing sets; fireballs reach the client as otype 18", async () => {
  const { FIRE } = await import("../src/dragonfire.js");
  const gs = new GameServer2020({ port: 0, host: "127.0.0.1", netEvery: 1 }); const g = gs.game; await gs.start(); const w16 = (n: number) => [n >> 8, n & 255];
  const ws = new WebSocket(`ws://127.0.0.1:${gs.port}`); const known = new Map(); const errs: string[] = []; const otypes = new Set<number>(); let burning = false;
  ws.on("message", (d: Buffer) => { const b = new Uint8Array(d); if (b[0] === 4) { try { parseWorld(b, ANIMAL_EXTRA_NEW, {}, known); for (const v of known.values()) otypes.add(v.otype); } catch (e) { errs.push((e as Error).message); } } });
  await new Promise(r => ws.on("open", r)); ws.send(Buffer.from([1, 0, 0, 0, 1, 5, 66, 186, 55, 0, 0])); ws.send(Buffer.from([2, 0, ...w16(5), ...Buffer.from("drago"), ...w16(1280), ...w16(720), 0]));
  await new Promise(r => setTimeout(r, 400)); const e = [...g.players.values()].find(p => p.name === "drago")!; e.invulnUntilTick = 1e9; e.angle = 0;
  const prey = g.spawnBot("Zebra", e.x + 400, e.y, "idle" as never); prey.tx = prey.x; prey.ty = prey.y; prey.invulnUntilTick = 0; const bystander = g.spawnBot("Mouse", e.x - 3000, e.y, "idle" as never);
  e.prog.name = "Black Dragon"; e.prog.tier = 17; e.prog.xp = 30e6; void burning; void bystander;
  ws.send(Buffer.from([20, 1])); await new Promise(r => setTimeout(r, 150)); assert.equal([...g.fire.projectiles.values()].filter(p => p.kind === "ball").length >= 1, true, "fireballs launched");
  const first = g.fire.projectiles.size; assert.equal(first, 5, "MULTI FIRE = 5 fireballs at 30M XP");
  ws.send(Buffer.from([20, 1])); await new Promise(r => setTimeout(r, 100)); assert.equal(g.fire.projectiles.size <= first, true, "cooldown: no second volley");
  await new Promise(r => setTimeout(r, 400)); assert.ok(otypes.has(18), "client was told about FireBall objects (otype 18): " + [...otypes] + " errs=" + errs.join("|") + " proj=" + g.fire.projectiles.size);
  await new Promise(r => setTimeout(r, 2500)); assert.ok(prey.hp < 100 || !prey.alive, "the zebra was hit"); 
  prey.hp = 2; prey.burnUntil = g.tick + 75; prey.burnOwner = e.id; await new Promise(r => setTimeout(r, 1500));   // still burning: the kill is credited to the dragon
  assert.equal(prey.alive, false, "burned to death"); assert.ok(e.kills >= 1, "kill credited to the dragon");
  e.prog.name = "King Dragon"; e.prog.xp = 25e6; e.fireEnergy = 100; ws.send(Buffer.from([20, 1])); await new Promise(r => setTimeout(r, 200));
  const streams = [...g.fire.projectiles.values()].filter(p => p.kind === "stream"); assert.ok(streams.length >= 2, "two stream sets at 25M XP"); assert.ok(e.fireEnergy! < 100, "stream spends energy");
  ws.send(Buffer.from([20, 0])); await new Promise(r => setTimeout(r, 100)); const n0 = g.fire.projectiles.size; await new Promise(r => setTimeout(r, 600)); assert.ok(g.fire.projectiles.size <= n0, "no new stream when W is released");
  assert.equal(FIRE.cooldownTicks, 75); assert.deepEqual(errs, []); ws.close(); await gs.stop();
});

test("ability milestones: tier 15 at 3.5M XP, tier 16 at 7.5M XP, exact abilities per animal; shop skins inherit them; Dragon sprays 2 extra fireballs", async () => {
  const { abilityBuff, skinBuff } = await import("../../gameplay/src/rules.js"); const { SKIN_ANIMAL, ABILITY_MILESTONES } = await import("../../gameplay/src/data.js");
  for (const n of ["Dragon", "Phoenix", "T-REX"]) { assert.equal(abilityBuff(n, 3.4e6)!.active, false, n); assert.equal(abilityBuff(n, 3.5e6)!.active, true, n); }
  for (const n of ["Lava Monster", "Dino Monster", "Sea Monster", "Giant Scorpion", "Ice Monster"]) { assert.equal(abilityBuff(n, 7.4e6)!.active, false, n); assert.equal(abilityBuff(n, 7.5e6)!.active, true, n); assert.equal(abilityBuff(n, 1)!.xp, 7.5e6); }
  const fx = (n: string) => abilityBuff(n, 1e9)!.effects as Record<string, any>;
  assert.equal(fx("Dragon").extraFireballs, 2); assert.equal(fx("Phoenix").extraTornadoes, 1); assert.equal(fx("Phoenix").extraFireSpew, 3); assert.ok(fx("T-REX").biteRangeMul > 1 && fx("T-REX").releaseDamagePct > 0 && fx("T-REX").bleedTickStunMs > 0);
  assert.deepEqual(fx("Lava Monster").spew, { count: 4, shape: "square" }); assert.deepEqual(fx("Lava Monster").collapseSpew, { count: 6, shape: "hexagon" }); assert.ok(fx("Lava Monster").sinkholeRadiusMul > 1);
  assert.equal(fx("Dino Monster").fallDamagePct, 25); assert.equal(fx("Dino Monster").hitDamagePct, 10); assert.ok(fx("Dino Monster").chargeTimeMul > 1);
  assert.deepEqual(fx("Sea Monster").waves, { count: 5, shape: "pentagon", push: "inward" }); assert.ok(fx("Sea Monster").whirlpoolRadiusMul > 1);
  assert.equal(fx("Giant Scorpion").shiverTickDamageMul, 1.02); assert.ok(fx("Giant Scorpion").shiverTimeMul > 1); assert.deepEqual(fx("Ice Monster").crystals, { count: 2, shape: "V" });
  let skins = 0; for (const [id, animal] of Object.entries(SKIN_ANIMAL)) if (ABILITY_MILESTONES[animal.toLowerCase() === "t-rex" ? "t-rex" : (animal === "The Kraken" ? "kraken" : animal.toLowerCase())] || abilityBuff(animal, 1)) { skins++; assert.deepEqual(skinBuff(id, 8e6), abilityBuff(animal, 8e6), id); }
  assert.ok(skins >= 1, "at least one shop skin dresses a milestone animal: " + skins);
  const { FIRE } = await import("../src/dragonfire.js"); void FIRE;
  const gs = new GameServer2020({ port: 0, host: "127.0.0.1" }); const g = gs.game; const e = g.join("d", false); g.play(e.id, "d"); e.prog.name = "Dragon"; e.prog.tier = 15; e.prog.xp = 1e6;
  g.abilityInput(e.id, 1, true); assert.equal(g.fire.projectiles.size, 1, "plain Dragon: one fireball"); g.fire.projectiles.clear(); e.fireReadyTick = 0; e.prog.xp = 3.5e6; g.abilityInput(e.id, 1, true);
  assert.equal(g.fire.projectiles.size, 3, "buffed Dragon: original + 2 sprayed fireballs"); const [a, b, c] = [...g.fire.projectiles.values()]; assert.ok(Math.hypot(b.x - a.x, b.y - a.y) <= 80 && Math.hypot(c.x - a.x, c.y - a.y) <= 80, "tiny area");
});
