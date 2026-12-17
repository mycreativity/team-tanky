// Placed buildings (story 09): src/sim/structures.js and its hooks in combat, sight, vision, stats and the protocol.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, cellIndex, forEachCellInCircle, relabelRegions, TANK_RADIUS } from '../src/world/navgrid.js';
import { baseDistance, isTreeKind } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { createTank } from '../src/sim/drive.js';
import { drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack, sightKey, sightKeyIds } from '../src/sim/combat.js';
import { orderRepair } from '../src/sim/repair.js';
import { reblockWrecks } from '../src/sim/salvage.js';
import { lineClear } from '../src/sim/sight.js';
import { STRUCTURES, STRUCTURE_ID, canPlace, footprint, missingUnlock, orderPlace, sightBoxes, startStructure, syncPlacementGrid } from '../src/sim/structures.js';
import { buildVisionGrid, createVisionGrid, eventVisibleTo } from '../src/sim/vision.js';
import { decodeFull, decodeSnap, encodeFull, encodeSnap, parseClientMessage } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveBuilding, giveHq, hqMatch, hqOf, stepRising } from './helpers/hq.js';

const TEST = { length: 8, width: 8, height: 4, cap: 2, needs: 'hq', vision: false };
const saved = {};
const REAL = { ...STRUCTURES }; // the game's own kinds (story 06: the workshop), put back after each test

beforeEach(() => {
  for (const k of Object.keys(STRUCTURES)) if (k !== 'hq') delete STRUCTURES[k]; // these tests bring their own kinds beside the HQ
  STRUCTURES.test = { ...TEST };
  saved.structure = RULES.structure; saved.build = { ...RULES.build }; saved.vision = { ...RULES.vision };
  RULES.structure = { hq: RULES.structure.hq, test: { hp: 400, cost: 100, buildTime: 10 } };
});
afterEach(() => {
  for (const k of Object.keys(STRUCTURES)) delete STRUCTURES[k];
  Object.assign(STRUCTURES, REAL);
  if (saved.structure === undefined) delete RULES.structure; else RULES.structure = saved.structure;
  Object.assign(RULES.build, saved.build);
  for (const k of Object.keys(RULES.vision)) if (!(k in saved.vision)) delete RULES.vision[k];
  Object.assign(RULES.vision, saved.vision);
});

/** A sandbox match on `level` with only the `specs` tanks ({side, kind, x, z}) and plenty of money. */
function matchWith(level, specs = []) {
  const m = hqMatch(level, buildNavGrid(level), { seed: 1, scrap: false, back: 30 });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, ...s }));
  m.money = [10000, 10000];
  return m;
}

/** The first building of the match that is no HQ. */
const placedIn = (m) => m.structures.find((s) => s.kind !== 'hq');
const run = (m, n) => { const ev = []; for (let i = 0; i < n; i++) { stepRising(m); ev.push(...drainEvents(m)); } return ev; };

// HQ 0 stands at about (60, 141) facing east; a free spot 50 m east of it, clear of its doors (the snapped centre of a TEST building).
const SPOT = { x: 112, z: 150 };

test('orderPlace refuses in order (ended, kind, cap, money, spot) and changes nothing on a refusal', () => {
  const m = matchWith(fixtureLevel());
  const before = () => JSON.stringify({ money: m.money, list: m.structures, speed: Array.from(m.nav.speed.slice(0, 0)), base: m.nav.baseSpeed.reduce((a, v) => a + v, 0) });
  m.result = { winner: 0, reason: 'test' };
  assert.deepEqual(orderPlace(m, 0, 'test', SPOT.x, SPOT.z), { ok: false, reason: 'ended' });
  m.result = null;
  const snap = before();
  assert.deepEqual(orderPlace(m, 0, 'nope', SPOT.x, SPOT.z), { ok: false, reason: 'kind' });
  assert.deepEqual(orderPlace(m, 0, 'toString', SPOT.x, SPOT.z), { ok: false, reason: 'kind' });
  m.money[0] = 50;
  assert.deepEqual(orderPlace(m, 0, 'test', SPOT.x, SPOT.z), { ok: false, reason: 'money' });
  m.money[0] = 10000;
  assert.deepEqual(orderPlace(m, 0, 'test', 2000, 2000), { ok: false, reason: 'edge' });
  assert.equal(before(), snap, 'nothing changed');
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z - 30).ok);
  m.money[0] = 0;
  assert.deepEqual(orderPlace(m, 0, 'test', SPOT.x, SPOT.z + 30), { ok: false, reason: 'cap' }, 'cap before money');
});

test('a placed structure snaps to the squares, faces where it is told, is paid and counted', () => {
  const m = matchWith(fixtureLevel());
  const r = orderPlace(m, 0, 'test', SPOT.x + 0.9, SPOT.z - 0.8, 1);
  assert.ok(r.ok);
  const s = placedIn(m), fp = footprint(m.level, 'test', SPOT.x + 0.9, SPOT.z - 0.8, 1);
  assert.equal(r.id, s.id);
  assert.deepEqual([s.x, s.z, s.dir, s.heading], [fp.x, fp.z, 1, Math.PI / 2]);
  assert.ok(Math.abs(s.x - SPOT.x) <= 2 && Math.abs(s.z - SPOT.z) <= 2, 'the nearest squares');
  assert.equal(m.money[0], 10000 - 100);
  assert.equal(s.hp, RULES.build.startShare * 400);
  assert.equal(s.built, 0);
  assert.deepEqual(s.seen, [true, false]);
  assert.equal(m.stats[0].builtBy.test, 1);
  assert.equal(m.stats[0].buildSpent, 100); assert.equal(m.stats[0].spent, 0, 'building money is its own stat');
  const e = drainEvents(m).find((k) => k.type === 'placed');
  assert.deepEqual(e, { type: 'placed', id: s.id, side: 0, kind: 'test', x: s.x, z: s.z, heading: s.heading });
});

test('canPlace refuses steep or wet ground, a tank or a wreck, another building and the ground in front of a door, each with its reason', () => {
  const level = fixtureLevel({ hills: [{ x: 120, z: 100, h: -1.7, r: 7 }], cliffs: [{ x0: 140, z0: 170, x1: 150, z1: 180 }] });
  const m = matchWith(level), c = footprint(level, 'test', SPOT.x, SPOT.z);
  const why = (x, z, side = 0) => canPlace(m, side, 'test', x, z).reason;
  assert.equal(why(SPOT.x, SPOT.z), null);
  assert.equal(why(SPOT.x, SPOT.z, 1), null, 'no distance rule: also far from the own HQ');
  assert.equal(why(145, 175), 'steep');
  assert.equal(why(120, 100), 'water');
  const hq = hqOf(m, 0);
  assert.equal(why(hq.x + 14, hq.z - 5), 'door', 'in front of the bay door');
  m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'light', x: c.x + 3, z: c.z }));
  assert.equal(why(SPOT.x, SPOT.z), null, 'an own unit steps aside (jobs.js)');
  m.tanks[0].side = 1;
  assert.equal(why(SPOT.x, SPOT.z), 'unit', 'an enemy tank stands there');
  m.tanks.length = 0;
  m.wrecks.push({ id: 99, side: 1, kind: 'light', x: c.x, z: c.z + 6, heading: 0, turret: 0 });
  assert.equal(why(SPOT.x, SPOT.z), 'unit', 'a wreck lies there');
  m.wrecks.length = 0;
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  assert.equal(why(SPOT.x, SPOT.z), 'blocked', 'taken');
  assert.equal(why(SPOT.x + 8, SPOT.z), 'blocked', 'too close to the other building');
});

/** Makes the test kind 4 m deep and as wide as the drivable gap at (x, z) across z; returns the gap's centre. */
function fillGap(m, x, z) {
  RULES.build.minGap = 0;
  const { nav } = m, col = Math.round((x - nav.minX) / nav.cell), row = Math.round((z - nav.minZ) / nav.cell), open = (j) => nav.speed[j * nav.nx + col] > 0;
  let lo = row, hi = row;
  while (open(lo - 1)) lo--;
  while (open(hi + 1)) hi++;
  assert.ok(hi - lo >= 3, `the gap drives (${hi - lo + 1} squares)`);
  STRUCTURES.test.width = (hi - lo + 1) * nav.cell;
  STRUCTURES.test.length = 4;
  return { x, z: nav.minZ + ((lo + hi) / 2) * nav.cell };
}

test('canPlace refuses a spot that would cut the only way between the bases', () => {
  const g = { x: 205, z: 141 }; // a wall of cliffs across the island with one gap here
  const m = matchWith(fixtureLevel({ cliffs: [{ x0: g.x - 5, z0: 0, x1: g.x + 5, z1: g.z - 9 }, { x0: g.x - 5, z0: g.z + 9, x1: g.x + 5, z1: 400 }] }));
  const p = fillGap(m, g.x, g.z);
  assert.equal(canPlace(m, 0, 'test', p.x, p.z, 0, { connect: false }).reason, null, 'fits the ground');
  assert.equal(canPlace(m, 0, 'test', p.x, p.z).reason, 'cut', 'but would close the gap');
  assert.deepEqual(orderPlace(m, 0, 'test', p.x, p.z), { ok: false, reason: 'cut' });
});

test('the grid: the cells under a structure are blocked in speed and baseSpeed, and stay blocked after a wreck is picked up', () => {
  const m = matchWith(fixtureLevel());
  const r = orderPlace(m, 0, 'test', SPOT.x, SPOT.z);
  const s = placedIn(m);
  let n = 0;
  forEachCellInCircle(m.nav, s.x, s.z, 8, (o) => {
    const x = m.nav.minX + (o % m.nav.nx) * m.nav.cell, z = m.nav.minZ + Math.floor(o / m.nav.nx) * m.nav.cell;
    if (baseDistance(s, x, z) <= TANK_RADIUS) { n++; assert.equal(m.nav.speed[o], 0); assert.equal(m.nav.baseSpeed[o], 0); }
    return true;
  });
  assert.ok(r.ok && n > 16);
  m.wrecks.push({ id: 77, side: 1, kind: 'light', x: 200, z: 141, heading: 0, turret: 0 });
  reblockWrecks(m);
  m.wrecks.length = 0;
  reblockWrecks(m);
  assert.equal(m.nav.speed[cellIndex(m.nav, s.x, s.z)], 0);
});

test('a tank routed through the spot plans round the building once it stands', () => {
  const c = SPOT;
  const m = matchWith(fixtureLevel(), [{ side: 0, kind: 'light', x: c.x - 25, z: c.z }]);
  const t = m.tanks[0];
  assert.ok(orderMove(m, 0, [t.id], c.x + 25, c.z).ok);
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  const s = placedIn(m);
  for (let i = 0; i < 300 && (t.path || t.speed); i++) {
    stepMatch(m);
    assert.ok(baseDistance(s, t.x, t.z) > 1, `never inside the building (${t.x}, ${t.z})`);
  }
  assert.ok(Math.hypot(t.x - (c.x + 25), t.z - c.z) < 4, 'arrived');
});

test('line of sight: a structure between two tanks blocks their shots, and its ruin keeps blocking', () => {
  const c = SPOT;
  const m = matchWith(fixtureLevel(), [{ side: 0, kind: 'light', x: c.x - 12, z: c.z }, { side: 1, kind: 'light', x: c.x + 12, z: c.z }]);
  const a = { x: c.x - 12, y: 3, z: c.z }, b = { x: c.x + 12, y: 2.8, z: c.z };
  assert.ok(lineClear(m.level, a, b, [], sightBoxes(m)));
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  assert.ok(!lineClear(m.level, a, b, [], sightBoxes(m)));
  assert.ok(!run(m, 60).some((e) => e.type === 'shot' && m.tanks.some((k) => k.id === e.target)), 'nobody fires at the hidden tank through it (the structure itself may be shot, auto-aim at buildings)');
  placedIn(m).ruin = true; placedIn(m).hp = 0;
  m.sight?.clear();
  assert.ok(!run(m, 30).some((e) => e.type === 'shot' && m.tanks.some((k) => k.id === e.target)), 'the ruin still blocks');
});

test('attack: an enemy structure is attacked only once seen, every shell hits, at 0 it is a ruin with soot and counted', () => {
  const c = SPOT;
  RULES.structure.test.hp = 60;
  const m = matchWith(fixtureLevel(), [{ side: 1, kind: 'light', x: c.x + 60, z: c.z }]);
  const t = m.tanks[0];
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  const s = placedIn(m);
  assert.deepEqual(orderAttack(m, 1, [t.id], s.id), { ok: false, reason: 'invalid' }, 'not seen yet');
  assert.deepEqual(orderAttack(m, 0, [t.id], s.id), { ok: false, reason: 'invalid' }, 'own');
  assert.equal(encodeFull(m, 1).structures.length, 1, 'not sent to the enemy: only its own HQ');
  run(m, 1);
  assert.ok(s.seen[1], 'seen within 70 m');
  assert.ok(encodeFull(m, 1).structures.some((k) => k[0] === s.id));
  assert.ok(orderAttack(m, 1, [t.id], s.id).ok);
  const ev = run(m, 900);
  const shots = ev.filter((e) => e.type === 'shot' && e.target === s.id), hits = ev.filter((e) => e.type === 'hit' && e.id === s.id);
  assert.ok(shots.length >= 2 && hits.length === shots.length, `every shell hits (${shots.length} shots, ${hits.length} hits)`);
  assert.ok(s.ruin && s.hp === 0);
  assert.ok(ev.some((e) => e.type === 'destroyed' && e.id === s.id && e.kind === 'test' && e.by === t.id));
  assert.ok(m.soot.some((k) => k.x === s.x && k.z === s.z && k.r === RULES.soot.structure));
  assert.equal(m.stats[0].structuresLost, 1);
  assert.equal(m.stats[1].structuresDestroyed, 1);
  assert.equal(m.stats[0].lost, 0, 'not a unit');
  assert.equal(t.target, null, 'the order ends with the building');
  assert.equal(m.nav.speed[cellIndex(m.nav, s.x, s.z)], 0, 'the ruin still blocks');
  assert.deepEqual(orderAttack(m, 1, [t.id], s.id), { ok: false, reason: 'invalid' }, 'a ruin is no target');
});

test('construction: hp grows from startShare, damage taken stays, finished at buildTime', () => {
  const m = matchWith(fixtureLevel());
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  const s = placedIn(m);
  drainEvents(m);
  let ev = run(m, 150); // 5 s of 10
  assert.ok(Math.abs(s.built - 0.5) < 1e-6);
  assert.ok(Math.abs(s.hp - (40 + 0.5 * 360)) < 1e-6);
  s.hp -= 100;
  ev = run(m, 151);
  assert.equal(s.built, 1);
  assert.ok(Math.abs(s.hp - 300) < 1e-6, `damage stays (${s.hp})`);
  assert.equal(ev.filter((e) => e.type === 'finished').length, 1);
});

test('no repair for buildings: no message, no order', () => {
  assert.equal(parseClientMessage(JSON.stringify({ type: 'repairStructure', id: STRUCTURE_ID })), null);
  const m = matchWith(fixtureLevel());
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  assert.equal(orderRepair(m, 0, [STRUCTURE_ID]).ok, false);
});

test('sightKey: no collisions for shooters below 2^20 and tank and building targets; ids decode', () => {
  const seen = new Set();
  const targets = [1, 2, 65535, 65536, 65537, 99999, 100000, STRUCTURE_ID, STRUCTURE_ID + 1, 2 ** 20 - 1];
  for (const t of [1, 2, 3, 65536, 2 ** 20 - 1]) for (const o of targets) {
    const k = sightKey({ id: t }, { id: o });
    assert.ok(!seen.has(k), `${t} ${o}`);
    seen.add(k);
    assert.deepEqual(sightKeyIds(k), [t, o]);
  }
});

test('determinism: the same seed and orders, places included, give the same match twice', () => {
  const once = () => {
    STRUCTURES.test = { ...TEST };
    const level = fixtureLevel();
    const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 5, scrap: false, back: 30 });
    m.money = [2000, 2000];
    m.tanks = [{ side: 0, kind: 'light', x: 150, z: 130 }, { side: 0, kind: 'heavy', x: 150, z: 150 }, { side: 1, kind: 'light', x: 330, z: 141 }, { side: 1, kind: 'light', x: 330, z: 150 }]
      .map((s) => createTank({ id: m.nextId++, ...s }));
    const log = [], orders = [];
    for (let i = 0; i < 1200; i++) {
      if (i === 5) orders.push(orderPlace(m, 0, 'test', SPOT.x, SPOT.z));
      if (i === 10) orders.push(orderPlace(m, 1, 'test', 370, 150));
      if (i === 20) orders.push(orderMove(m, 0, [1, 2], 300, 141));
      if (i === 30) orders.push(orderMove(m, 1, [3, 4], 160, 141));
      if (i === 400) orders.push(orderAttack(m, 0, [1, 2], m.structures.find((s) => s.side === 1 && s.kind === 'test')?.id));
      stepMatch(m);
      log.push(drainEvents(m));
    }
    assert.ok(orders[0].ok && orders[1].ok, JSON.stringify(orders));
    assert.ok(m.structures.some((s) => s.side === 1 && s.kind === 'test' && s.hp < 400), 'the attack hurt it');
    return JSON.stringify({ orders, log, tanks: m.tanks, structures: m.structures, stats: m.stats, wrecks: m.wrecks, next: m.nextId });
  };
  const a = once(), b = once();
  assert.ok(a.includes('"placed"'));
  assert.equal(a, b);
});

test('protocol: place parses, bad numbers and unknown kinds are null; the tuple carries level and upgrade; snaps follow the fog', () => {
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'place', kind: 'test', x: 1.5, z: -2, dir: 3, extra: 1 })), { type: 'place', kind: 'test', x: 1.5, z: -2, dir: 3 });
  const at = { kind: 'test', x: 0, z: 0, dir: 0 };
  for (const bad of [{ ...at, x: 'a' }, { ...at, z: undefined }, { ...at, kind: 'nope' }, { ...at, kind: 'constructor' }, { ...at, x: 1e9 }, { ...at, dir: undefined }, { ...at, dir: 4 }, { ...at, dir: 0.5 }]) {
    assert.equal(parseClientMessage(JSON.stringify({ type: 'place', ...bad })), null, JSON.stringify(bad));
  }
  const m = matchWith(fixtureLevel());
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  const s = placedIn(m);
  s.level = 2; s.upgrade = 0.25;
  const full = decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 0))));
  assert.deepEqual(full.structures.find((k) => k.id === s.id), { id: s.id, side: 0, kind: 'test', x: Math.round(s.x * 100) / 100, z: Math.round(s.z * 100) / 100, dir: 0, heading: 0, hp: 40, built: 0, ruin: false, level: 2, upgrade: 0.25 });
  const placed = drainEvents(m);
  assert.equal(decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, placed, 0, 1)))).structures.filter((k) => k.kind === 'test').length, 0, 'unseen: not in the enemy snap');
  assert.ok(!encodeSnap(m, placed, 0, 1).events.some((e) => e.type === 'placed'), 'nor its placed event');
  assert.ok(encodeSnap(m, placed, 0, 0).events.some((e) => e.type === 'placed'));
  assert.equal(encodeSnap(m, placed, 0, null).structures.length, 3, 'a spectator gets all');
  s.seen[1] = true;
  assert.equal(encodeSnap(m, [], 0, 1).structures.length, 2, 'once seen, always sent');
});

test('bot pickSite: a placeable site, behind the HQ or towards the enemy, that the server accepts', async () => {
  const { pickSite } = await import('../src/sim/bot_build.js');
  const m = matchWith(fixtureLevel());
  const behind = pickSite(m, 0, 'test', 'behind'), front = pickSite(m, 0, 'test', 'front');
  assert.equal(behind.type, 'place');
  const hq = hqOf(m, 0), enemy = hqOf(m, 1);
  assert.ok(Math.hypot(behind.x - enemy.x, behind.z - enemy.z) > Math.hypot(hq.x - enemy.x, hq.z - enemy.z), 'behind its own HQ');
  assert.ok(front.x > hq.x + 50, 'towards the enemy');
  assert.deepEqual(pickSite(m, 0, 'test', 'behind'), behind, 'deterministic');
  assert.ok(orderPlace(m, 0, 'test', front.x, front.z, front.dir).ok);
  assert.equal(pickSite(m, 0, 'nope'), null);
});

test('the page grid: syncPlacementGrid gives the server grid back', async () => {
  const { syncPlacementGrid } = await import('../src/sim/structures.js');
  const m = matchWith(fixtureLevel());
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  m.wrecks.push({ id: 5, side: 1, kind: 'light', x: 200, z: 141, heading: 0, turret: 0 });
  reblockWrecks(m);
  const nav = buildNavGrid(m.level), pristine = Float32Array.from(nav.baseSpeed);
  syncPlacementGrid(nav, pristine, m.structures, m.wrecks);
  assert.deepEqual(Array.from(nav.speed), Array.from(m.nav.speed));
  assert.deepEqual(Array.from(nav.baseSpeed), Array.from(m.nav.baseSpeed));
});

test('page helpers: the build card state, the hint, and the "under attack" line for an own building', async () => {
  const { cardStateInto, placeHint } = await import('../src/ui/build_mode.js');
  const { ownBuildingHit, createMoments } = await import('../src/ui/moments.js');
  const out = {};
  assert.deepEqual(cardStateInto('test', 100, 0, out), { state: 'ready', note: '' });
  assert.equal(cardStateInto('test', 99, 0, out).state, 'short');
  assert.deepEqual(cardStateInto('test', 1000, 2, out), { state: 'full', note: 'Max 2' });
  assert.equal(placeHint('test'), 'Tap the ground to place the test');
  const list = [{ id: STRUCTURE_ID, side: 0, kind: 'test' }, { id: STRUCTURE_ID + 1, side: 1, kind: 'test' }];
  assert.equal(ownBuildingHit([{ type: 'hit', id: STRUCTURE_ID, damage: 5 }], 0, list), 'test');
  assert.equal(ownBuildingHit([{ type: 'hit', id: STRUCTURE_ID + 1, damage: 5 }], 0, list), null, 'not ours');
  assert.equal(ownBuildingHit([{ type: 'hit', id: STRUCTURE_ID, damage: 0 }], 0, list), null, 'the ruin');
  const mo = createMoments();
  mo.update(20, 0, null);
  assert.equal(mo.update(21, 0, null, false, 'test').line, 'buildingHit');
  const seq = mo.state.seq;
  assert.equal(mo.update(25, 0, null, false, 'test').seq, seq, 'at most every 10 s');
  assert.equal(mo.update(31.5, 0, null, false, 'test').seq, seq + 1);
});

test('damage smoke: 2 or 3 roof points per damaged finished building; none while built, at full health or as a ruin', async () => {
  const { smokePoints } = await import('../src/ui/health_bars.js');
  const s = { id: 200000, kind: 'test', x: 0, z: 0, heading: 0, length: 8, width: 8, height: 4, hp: 100, built: 1, ruin: false };
  const max = () => 400;
  const pts = smokePoints([s], max);
  assert.equal(pts.length, 2);
  for (const p of pts) { assert.equal(p.lift, 4); assert.equal(p.maxHp, 400); assert.ok(Math.abs(p.x) <= 4 && Math.abs(p.z) <= 4, 'on the roof'); }
  assert.equal(smokePoints([{ ...s, length: 12, width: 10 }], max).length, 3, 'a big roof');
  assert.equal(smokePoints([{ ...s, built: 0.5 }], max).length, 0, 'being built');
  assert.equal(smokePoints([{ ...s, hp: 400 }], max).length, 0, 'unhurt');
  assert.equal(smokePoints([{ ...s, ruin: true }], max).length, 0, 'ruin');
});

test('a unit cut off only by wrecks still counts: a building may not seal its pocket for good', () => {
  const g = { x: 205, z: 141 }; // a walled box east of a gap here; its only way in is the gap
  const cliffs = [
    { x0: g.x - 5, z0: g.z - 25, x1: g.x + 5, z1: g.z - 9 }, { x0: g.x - 5, z0: g.z + 9, x1: g.x + 5, z1: g.z + 25 },
    { x0: g.x - 5, z0: g.z - 25, x1: g.x + 55, z1: g.z - 15 }, { x0: g.x - 5, z0: g.z + 15, x1: g.x + 55, z1: g.z + 25 },
    { x0: g.x + 45, z0: g.z - 25, x1: g.x + 55, z1: g.z + 25 },
  ];
  const level = fixtureLevel({ cliffs });
  const m = matchWith(level, [{ side: 0, kind: 'light', x: g.x + 32, z: g.z }]);
  const p = fillGap(m, g.x, g.z);
  assert.equal(canPlace(m, 0, 'test', p.x, p.z, 0, { connect: false }).reason, null, 'fits the ground');
  assert.equal(canPlace(m, 0, 'test', p.x, p.z).reason, 'cut', 'the unit in the box would be shut in');
  // Wrecks (speed only, not baseSpeed) cut the box across between the gap and the unit.
  for (let z = g.z - 16; z <= g.z + 16; z += 1) for (let dx = 0; dx <= 4; dx += 1) m.nav.speed[cellIndex(m.nav, g.x + 14 + dx, z)] = 0;
  relabelRegions(m.nav);
  assert.equal(canPlace(m, 0, 'test', p.x, p.z).reason, 'cut', 'still refused: the wrecks go, the building stays');
});

test('placing through the fog: an unseen enemy unit does not refuse the spot (it is nudged out); an unseen enemy building counts as free ground until work starts there', () => {
  RULES.vision.hq = 1; // the HQ sees nothing, side 0 has no units: everything of side 1 is hidden
  const m = matchWith(fixtureLevel(), [{ side: 1, kind: 'light', x: SPOT.x, z: SPOT.z }]);
  assert.equal(canPlace(m, 0, 'test', SPOT.x, SPOT.z).reason, null, 'the hidden unit gives nothing away');
  RULES.vision.hq = 80;
  assert.equal(canPlace(m, 0, 'test', SPOT.x, SPOT.z).reason, 'unit', 'a unit the side sees refuses it');
  RULES.vision.hq = 1;
  m.tanks = [];
  assert.ok(orderPlace(m, 1, 'test', SPOT.x, SPOT.z).ok);
  const foe = placedIn(m), money = m.money[0], count = m.structures.length;
  assert.equal(foe.seen[0], false);
  assert.deepEqual(canPlace(m, 0, 'test', SPOT.x, SPOT.z), { ok: true, reason: null, cells: [] }, 'nothing tells of it');
  assert.equal(canPlace(m, 1, 'test', SPOT.x, SPOT.z).reason, 'blocked', 'its own side knows');
  assert.deepEqual(orderPlace(m, 0, 'test', SPOT.x, SPOT.z), { ok: false, reason: 'blocked' }, 'the work cannot start');
  assert.deepEqual([m.money[0], m.structures.length], [money, count], 'nothing paid or built');
  assert.equal(foe.seen[0], true, 'found');
  assert.equal(canPlace(m, 0, 'test', SPOT.x, SPOT.z).reason, 'blocked', 'known from now on');
});

test('the owner always hears of hits on its building, even a scaffold that sees nothing; the enemy only where it sees', () => {
  RULES.vision.hq = 1;
  const m = matchWith(fixtureLevel());
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
  const s = placedIn(m), e = { type: 'hit', id: s.id, shell: 9, x: s.x, y: 1, z: s.z, damage: 10, hp: 30 };
  assert.equal(eventVisibleTo(m, 0, e), true, 'the owner');
  assert.equal(eventVisibleTo(m, 1, e), false, 'the enemy cannot see it');
  assert.equal(eventVisibleTo(m, 0, { ...e, id: 5 }), false, 'a hit on something else stays fogged');
});

test('page fog: a finished building of a kind with vision lights its circle, as visibleTo; a scaffold or a blind kind does not', () => {
  STRUCTURES.test.vision = true; RULES.vision.test = 40; RULES.vision.hq = 1;
  const level = fixtureLevel(), grid = createVisionGrid(level);
  const s = { id: STRUCTURE_ID, side: 0, kind: 'test', x: SPOT.x, z: SPOT.z, built: 1, ruin: false };
  const lit = (structures) => { buildVisionGrid({ level, tanks: [], structures }, 0, grid); return grid.data[Math.floor((s.z - grid.minZ) / grid.cell) * grid.nx + Math.floor((s.x - grid.minX) / grid.cell)] > 0; };
  assert.equal(lit([s]), true);
  assert.equal(lit([{ ...s, built: 0.5 }]), false);
  assert.equal(lit([{ ...s, side: 1 }]), false);
  STRUCTURES.test.vision = false;
  assert.equal(lit([s]), false);
});

test('locked: a kind that needs a finished building first is refused before cap and money, and its card says so', async () => {
  const { cardStateInto } = await import('../src/ui/build_mode.js');
  const { STRUCTURE_NAMES } = await import('../src/ui/names.js');
  STRUCTURES.test.needs = 'workshop';
  STRUCTURES.workshop = { length: 8, width: 8, height: 4, cap: 1, needs: 'hq', vision: false };
  RULES.structure.workshop = { hp: 400, cost: 100, buildTime: 1 };
  const m = matchWith(fixtureLevel());
  m.money[0] = 0;
  assert.deepEqual(orderPlace(m, 0, 'test', SPOT.x, SPOT.z), { ok: false, reason: 'locked' });
  assert.equal(missingUnlock(m, 0, 'test'), 'workshop');
  STRUCTURE_NAMES.workshop = 'Workshop';
  try {
    assert.deepEqual(cardStateInto('test', 1000, 0, {}, 'workshop'), { state: 'locked', note: 'Needs Workshop' });
  } finally { delete STRUCTURE_NAMES.workshop; }
  m.money[0] = 10000;
  assert.ok(orderPlace(m, 0, 'workshop', SPOT.x, SPOT.z - 30).ok);
  assert.equal(missingUnlock(m, 0, 'test'), 'workshop', 'not finished yet');
  run(m, 40);
  assert.equal(missingUnlock(m, 0, 'test'), null);
  assert.ok(orderPlace(m, 0, 'test', SPOT.x, SPOT.z).ok);
});

/** What the page of `side` gives canPlace: the structures decoded from a full state, on a grid of its own (online_game.js placementFrame). */
function pageOf(m, side) {
  const known = decodeFull(JSON.parse(JSON.stringify(encodeFull(m, side)))).structures.map((s) => ({ ...s, ...footprint(m.level, s.kind, s.x, s.z, s.dir) })); // shapedStructures
  const nav = buildNavGrid(m.level);
  syncPlacementGrid(nav, Float32Array.from(nav.baseSpeed), known, [], m.level);
  return { level: m.level, nav, structures: known, tanks: [], wrecks: [] };
}

test('the page: canPlace for a building with doors works with an enemy building known (decoded structures have no `seen`)', () => {
  Object.assign(STRUCTURES, REAL);
  const m = hqMatch(fixtureLevel(), buildNavGrid(fixtureLevel()), { seed: 1, hqs: false });
  giveHq(m, 0);
  const foe = giveBuilding(m, 1, 'hq', 250, 141);
  foe.seen[0] = true;
  const page = pageOf(m, 0);
  assert.equal(page.structures.length, 2);
  assert.equal(page.structures.some((s) => s.seen), false);
  for (const kind of ['hq', 'workshop']) {
    assert.equal(canPlace(page, 0, kind, 150, 141).ok, true, kind);
    assert.equal(canPlace(page, 0, kind, foe.x - 20, foe.z, 0).reason, 'door', `${kind}: its door opens onto the known enemy HQ`);
    assert.deepEqual(canPlace(m, 0, kind, foe.x - 20, foe.z, 0), canPlace(page, 0, kind, foe.x - 20, foe.z, 0), 'the server says the same');
  }
});

test('canPlace gives the server and the page the same answer everywhere round a hidden enemy building, trees it cleared included', async () => {
  Object.assign(STRUCTURES, REAL);
  RULES.structure = saved.structure;
  const level = await loadLevelFromDisk(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'valley_01');
  const m = hqMatch(level, buildNavGrid(level), { seed: 1 });
  const pine = level.props.filter((p) => p.blocks && isTreeKind(p.kind)).find((p) => canPlace(m, 1, 'gunTurret', p.x, p.z, 0).ok);
  const foe = giveBuilding(m, 1, 'gunTurret', pine.x, pine.z, 0), page = pageOf(m, 0);
  assert.ok(m.nav.felled.size > 0, 'it stands where trees stood');
  assert.ok(!page.structures.some((b) => b.id === foe.id), 'the page knows nothing of it');
  const wrecks = [{ id: 900, side: 1, kind: 'light', x: foe.x + 6, z: foe.z + 6, heading: 0, turret: 0 }];
  m.wrecks = page.wrecks = wrecks;
  reblockWrecks(m);
  syncPlacementGrid(page.nav, Float32Array.from(buildNavGrid(level).baseSpeed), page.structures, wrecks, level);
  const reasons = new Set();
  for (let dx = -30; dx <= 30; dx += 4) for (let dz = -30; dz <= 30; dz += 4) for (const kind of ['gunTurret', 'workshop']) {
    const at = [0, kind, foe.x + dx, foe.z + dz, 1, { connect: (dx + dz) % 24 === 0 }], a = canPlace(m, ...at);
    assert.deepEqual(a, canPlace(page, ...at), `${kind} ${dx}, ${dz}`);
    reasons.add(a.reason);
  }
  assert.ok(reasons.has(null) && reasons.size > 1, [...reasons].join());
});

test('startStructure: an unseen enemy building in front of its doors stops it as well', () => {
  Object.assign(STRUCTURES, REAL);
  RULES.structure = saved.structure;
  const level = fixtureLevel();
  const m = hqMatch(level, buildNavGrid(level), { seed: 1, hqs: false });
  giveHq(m, 0);
  const at = footprint(level, 'workshop', 200, 141, 0), doorstep = giveBuilding(m, 1, 'gunTurret', at.x + at.length / 2 + 6, at.z, 2);
  doorstep.seen[0] = false;
  assert.equal(canPlace(m, 0, 'workshop', 200, 141, 0).ok, true);
  assert.deepEqual(startStructure(m, 0, 'workshop', at, { cost: 0, buildTime: 1 }), { ok: false, reason: 'blocked' });
  assert.equal(doorstep.seen[0], true);
});

test('startStructure: with a hidden enemy building in one of the two gaps, filling the other is cut; nothing is shown', () => {
  const x = 205, gaps = [101, 181], wall = (z0, z1) => ({ x0: x - 5, z0, x1: x + 5, z1 });
  const m = matchWith(fixtureLevel({ cliffs: [wall(0, gaps[0] - 9), wall(gaps[0] + 9, gaps[1] - 9), wall(gaps[1] + 9, 400)] }));
  const [a, b] = gaps.map((z) => fillGap(m, x, z));
  const foe = giveBuilding(m, 1, 'test', a.x, a.z, 0);
  foe.seen[0] = false;
  RULES.vision.hq = 1;
  assert.equal(canPlace(m, 0, 'test', b.x, b.z).ok, true, 'as the side knows it, the other gap is open');
  assert.deepEqual(orderPlace(m, 0, 'test', b.x, b.z), { ok: false, reason: 'cut' });
  assert.equal(foe.seen[0], false);
  foe.seen[0] = true;
  assert.equal(canPlace(m, 0, 'test', b.x, b.z).reason, 'cut', 'known: canPlace says it');
});
