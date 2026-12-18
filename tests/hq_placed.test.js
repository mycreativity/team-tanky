// Issue #232: buildings on 2 m squares in four directions, the HQ as a placed building, the start with one Mule, the win rule around it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TANK_RADIUS, buildNavGrid, cellIndex } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { orderSalvage } from '../src/sim/salvage.js';
import { damageTaken } from '../src/sim/result.js';
import { STRUCTURES, SQUARE, canPlace, damageStructure, footprint, frontDir, hqOf } from '../src/sim/structures.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { targetOf } from '../src/sim/hq.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveBuilding, giveHq, giveMule, hqMatch, stepRising, orderPlace } from './helpers/hq.js';

const level = () => fixtureLevel();
const fresh = (l = level(), opts = {}) => createMatch(l, buildNavGrid(l), { mode: 'duel', seed: 3, scrap: false, ...opts });
const run = (m, seconds) => { const ev = []; for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepRising(m); ev.push(...drainEvents(m)); } return ev; };
const mule = (m, side) => m.tanks.find((t) => t.side === side && t.kind === 'salvage');
const kill = (m, s) => damageStructure(m, s, s.hp + 1, 1);
const SIZES = { hq: [6, 8], workshop: [7, 6], gunTurret: [2, 2], rocketTurret: [2, 2] };
const near = (m, side, dx, dz = 0) => { const b = baseOf(m.level, side); return [b.x + (side ? -dx : dx), b.z + dz]; };

/** The nav cells whose centre lies under footprint `fp`. */
function covered(nav, fp) {
  const out = [];
  for (let iz = 0; iz < nav.nz; iz++) for (let ix = 0; ix < nav.nx; ix++) {
    const x = nav.minX + ix * nav.cell, z = nav.minZ + iz * nav.cell;
    if (baseDistance(fp, x, z) < 1e-9) out.push([x, z]);
  }
  return out;
}

test('squares: every kind fills exactly length x width squares of the driving grid, in all four directions', () => {
  const l = level(), nav = buildNavGrid(l);
  for (const [kind, [n, w]] of Object.entries(SIZES)) {
    assert.deepEqual([STRUCTURES[kind].length / 2, STRUCTURES[kind].width / 2], [n, w], kind);
    for (let dir = 0; dir < 4; dir++) for (const [x, z] of [[150, 140], [150.9, 141.1], [151.01, 139.2]]) {
      const fp = footprint(l, kind, x, z, dir), cells = covered(nav, fp);
      assert.equal(fp.dir, dir); assert.equal(fp.heading, dir * Math.PI / 2);
      assert.deepEqual([fp.length, fp.width], [2 * n, 2 * w]);
      const [nx, nz] = dir % 2 ? [w, n] : [n, w];
      assert.equal(cells.length, n * w, `${kind} ${dir}: whole squares only`);
      const xs = cells.map((c) => c[0]), zs = cells.map((c) => c[1]);
      // The squares' outer edges are the footprint's own edges.
      assert.deepEqual([Math.min(...xs) - 1, Math.max(...xs) + 1], [fp.x - nx, fp.x + nx]);
      assert.deepEqual([Math.min(...zs) - 1, Math.max(...zs) + 1], [fp.z - nz, fp.z + nz]);
      assert.ok(Math.abs(fp.x - x) <= 1.001 && Math.abs(fp.z - z) <= 1.001, 'the nearest place on the grid');
    }
  }
});

test('squares: the grid starts at the level\'s corner, not at 0', () => {
  const l = { minX: -101, minZ: 33 };
  const even = footprint(l, 'gunTurret', 0, 50, 0), odd = footprint(l, 'workshop', 0, 50, 0);
  assert.deepEqual([even.x, even.z], [0, 50]); // cell centres on odd x here: an even size centres between them
  assert.equal((odd.x + 101) % 2, 0); // 7 squares along x: on a cell centre
  assert.equal((odd.z - 33) % 2, 1); // 6 across: on a cell edge
});

test('frontDir: the quarter turn that looks at the enemy\'s start', () => {
  const l = level();
  assert.equal(frontDir(l, 0), 0);
  assert.equal(frontDir(l, 1), 2);
  const tall = { bases: [{ kind: 'bay', x: 100, z: 300 }, { kind: 'massif', x: 120, z: 40 }] };
  assert.equal(frontDir(tall, 0), 3);
  assert.equal(frontDir(tall, 1), 1);
});

test('the HQ: units leave through its front, in all four directions', () => {
  for (let dir = 0; dir < 4; dir++) {
    const l = level(), m = hqMatch(l, buildNavGrid(l), { hqs: false, scrap: false });
    const hq = giveBuilding(m, 0, 'hq', 150, 140, dir);
    m.money = [1e6, 1e6];
    assert.ok(orderBuy(m, 0, 'salvage').ok);
    let t = null, out = null;
    for (let i = 0; i < 20 / SIM_DT && !out; i++) { stepMatch(m); t ??= m.tanks[0] ?? null; if (t && !t.exit) out = { x: t.x, z: t.z }; }
    assert.ok(out, `dir ${dir}: it came out`);
    const c = Math.cos(hq.heading), s = Math.sin(hq.heading), u = (out.x - hq.x) * c + (out.z - hq.z) * s;
    assert.ok(u > hq.length / 2, `dir ${dir}: ahead of the front`);
  }
});

test('canPlace: {ok, reason, cells}; the cells are the squares in the way', () => {
  const l = level(), m = fresh(l);
  const [x, z] = near(m, 0, 20);
  assert.deepEqual(canPlace(m, 0, 'hq', x, z, 0), { ok: true, reason: null, cells: [] });
  assert.equal(canPlace(m, 0, 'nope', x, z, 0).reason, 'kind');
  assert.equal(canPlace(m, 0, 'hq', NaN, z, 0).reason, 'kind');
  assert.equal(canPlace(m, 0, 'hq', x, z, 4).reason, 'kind');
  const turret = giveBuilding(m, 0, 'gunTurret', x + 4, z, 0);
  const r = canPlace(m, 0, 'hq', x, z, 0);
  assert.equal(r.ok, false); assert.equal(r.reason, 'building', 'an own building: its own reason (#236)');
  assert.ok(r.cells.length > 0 && r.cells.length < 48, 'only the squares in the way');
  const by = footprint(l, 'gunTurret', turret.x, turret.z, turret.dir ?? 0);
  for (const c of r.cells) assert.ok(baseDistance(by, c.x, c.z) < RULES.build.minGap + TANK_RADIUS + SQUARE, 'each by the turret');
  assert.equal(canPlace(m, 0, 'hq', 32, z, 0).reason, 'water', 'the beach');
  assert.equal(canPlace(m, 0, 'hq', 1, 1, 0).reason, 'edge');
  const t = mule(m, 1);
  assert.equal(canPlace(m, 1, 'hq', t.x, t.z, 2).reason, null, 'an own unit steps aside (jobs.js)');
  t.side = 0;
  assert.equal(canPlace(m, 1, 'hq', t.x, t.z, 2).reason, null, 'an enemy it does not see refuses nothing');
  giveMule(m, 1);
  assert.equal(canPlace(m, 1, 'hq', t.x, t.z, 2).reason, 'unit', 'an enemy it sees');
});

test('canPlace: not within 100 m of the enemy\'s start for the HQ; other kinds anywhere, also far from the HQ', () => {
  const m = fresh(), foe = baseOf(m.level, 1);
  assert.equal(canPlace(m, 0, 'hq', foe.x - 104, foe.z, 0).reason, 'start');
  assert.ok(canPlace(m, 0, 'hq', foe.x - 110, foe.z, 0).ok);
  assert.ok(canPlace(m, 0, 'gunTurret', foe.x - 60, foe.z, 0).ok, 'no radius and no anchor');
  const was = RULES.build.enemyStart;
  try { RULES.build.enemyStart = 120; assert.equal(canPlace(m, 0, 'hq', foe.x - 110, foe.z, 0).reason, 'start'); } finally { RULES.build.enemyStart = was; }
});

test('canPlace: a door that opens onto ground no unit can drive refuses, turned round it fits', () => {
  const l = fixtureLevel({ cliffs: [{ x0: 180, z0: 100, x1: 190, z1: 180 }] }), m = fresh(l);
  assert.equal(canPlace(m, 0, 'hq', 168, 140, 0).reason, 'door');
  assert.ok(canPlace(m, 0, 'hq', 168, 140, 2).ok);
});

test('the start: one Mule a side at its start point, 150K, no HQ, the income from the first second', () => {
  const m = fresh();
  assert.deepEqual(m.money, [150000, 150000]);
  assert.equal(m.structures.length, 0);
  assert.equal(m.tanks.length, 2);
  for (const side of [0, 1]) {
    const t = mule(m, side), b = baseOf(m.level, side);
    assert.ok(Math.hypot(t.x - b.x, t.z - b.z) < 2, 'at the start point');
    assert.equal(t.exit ?? null, null, 'not driving out of anything');
    assert.equal(hqOf(m, side), null);
    assert.deepEqual(orderBuy(m, side, 'salvage'), { ok: false, reason: 'locked' });
    assert.equal(orderPlace(m, side, 'workshop', ...near(m, side, 40), frontDir(m.level, side)).reason, 'locked');
  }
  assert.ok(orderMove(m, 0, [mule(m, 0).id], baseOf(m.level, 0).x + 20, baseOf(m.level, 0).z).ok, 'it drives at once');
  run(m, 1);
  assert.ok(m.money[0] >= 150000 + 2400);
});

test('the first HQ is free and takes 8 s; one at a time; a rebuilt one costs 150K and takes 20 s', () => {
  const m = fresh();
  const [x, z] = near(m, 0, 20);
  const r = orderPlace(m, 0, 'hq', x, z, 1);
  assert.ok(r.ok);
  assert.equal(m.money[0], 150000);
  const hq = hqOf(m, 0);
  assert.equal(hq.id, r.id); assert.equal(hq.dir, 1);
  assert.equal(targetOf(m, hq.id), hq, 'a target like any building');
  assert.equal(orderPlace(m, 0, 'hq', x, z + 40, 1).reason, 'cap', 'one at a time, also while it rises');
  assert.equal(orderBuy(m, 0, 'salvage').reason, 'locked', 'not finished');
  run(m, 7.9); assert.ok(hq.built < 1);
  run(m, 0.2); assert.equal(hq.built, 1); assert.equal(hq.hp, RULES.structure.hq.hp);
  m.money[0] = 1e6;
  assert.ok(orderBuy(m, 0, 'salvage').ok);
  kill(m, hq);
  assert.equal(hqOf(m, 0), null);
  giveBuilding(m, 0, 'workshop', x, z + 45); // keeps the side in the match
  m.money[0] = 150000;
  assert.ok(orderPlace(m, 0, 'hq', x + 40, z - 40, 0).ok, 'somewhere else');
  assert.equal(m.money[0], 0);
  run(m, 19.9); assert.ok(hqOf(m, 0).built < 1);
  run(m, 0.2); assert.equal(hqOf(m, 0).built, 1);
});

test('no Mule, no HQ: a side can no longer build', () => {
  const m = fresh();
  const hq = giveHq(m, 0);
  giveBuilding(m, 0, 'workshop', ...near(m, 0, 40, 40));
  kill(m, hq);
  m.tanks = m.tanks.filter((t) => t.side === 1);
  m.money[0] = 1e6;
  assert.equal(orderPlace(m, 0, 'hq', ...near(m, 0, 40, -40), 0).reason, 'mule');
  assert.equal(orderPlace(m, 0, 'gunTurret', ...near(m, 0, 40, -40), 0).reason, 'locked');
  run(m, 1);
  assert.equal(m.result, null, 'it fights on with what it has');
});

test('winning: without an HQ a side is out only when its last Mule dies; until the first HQ is finished also while it rises; then the normal rule holds', () => {
  const m = fresh();
  run(m, 5);
  assert.equal(m.result, null, 'no HQ yet is no loss');
  m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'light', x: 100, z: 160, heading: 0 }));
  mule(m, 0).hp = 0; // dead
  run(m, 0.1);
  assert.deepEqual(m.result, { winner: 1, reason: 'base' }, 'a gun unit does not keep it in');

  const n = fresh();
  assert.ok(orderPlace(n, 0, 'hq', ...near(n, 0, 20), 0).ok);
  mule(n, 0).hp = 0;
  run(n, 0.1);
  assert.deepEqual(n.result, { winner: 1, reason: 'base' }, 'nothing can finish the rising HQ or make a Mule');

  const q = fresh(); // the same on both sides in one step
  for (const side of [0, 1]) { assert.ok(orderPlace(q, side, 'hq', ...near(q, side, 20), frontDir(q.level, side)).ok); mule(q, side).hp = 0; }
  run(q, 0.1);
  assert.deepEqual(q.result, { winner: null, reason: 'draw' });

  const f = fresh(); // once it was finished a side fights on without a Mule, also while a later HQ rises
  const first = giveHq(f, 0);
  mule(f, 0).hp = 0;
  run(f, 0.1);
  assert.equal(f.result, null, 'the finished HQ stands');
  giveBuilding(f, 0, 'workshop', ...near(f, 0, 40, 40));
  kill(f, first);
  run(f, 0.1);
  assert.equal(f.result, null, 'the normal rule: its Workshop stands');

  const o = fresh();
  assert.ok(orderPlace(o, 0, 'hq', ...near(o, 0, 20), 0).ok);
  kill(o, hqOf(o, 0));
  run(o, 0.1);
  assert.deepEqual(o.result, { winner: 1, reason: 'base' }, 'a Mule alone does not keep it in');

  const p = fresh();
  mule(p, 0).hp = 0; mule(p, 1).hp = 0;
  run(p, 0.1);
  assert.deepEqual(p.result, { winner: null, reason: 'draw' });
});

test('the clock: the damage of the whole match counts, a rebuilt HQ wipes nothing out; a side that never built an HQ loses', () => {
  const m = fresh();
  const a = giveHq(m, 0); giveHq(m, 1);
  giveBuilding(m, 0, 'workshop', ...near(m, 0, 40, 40));
  damageStructure(m, a, 400, 1);
  assert.equal(damageTaken(m, 0), 400);
  damageStructure(m, a, 5000, 1);
  assert.equal(damageTaken(m, 0), RULES.structure.hq.hp, 'no more than it had');
  m.money[0] = 1e6;
  assert.ok(orderPlace(m, 0, 'hq', ...near(m, 0, 30, -40), 0).ok);
  run(m, 20.1);
  assert.equal(hqOf(m, 0).built, 1);
  assert.equal(damageTaken(m, 0), RULES.structure.hq.hp);
  damageStructure(m, hqOf(m, 1), 900, 1);
  damageStructure(m, giveBuilding(m, 1, 'gunTurret', ...near(m, 1, 40, 40)), 300, 1);
  assert.equal(damageTaken(m, 1), 900, 'a turret does not count');
  m.time = RULES.matchTime; stepMatch(m);
  assert.deepEqual(m.result, { winner: 1, reason: 'damage' });

  const n = fresh();
  damageStructure(n, giveHq(n, 0), 700, 1);
  n.time = RULES.matchTime; stepMatch(n);
  assert.deepEqual(n.result, { winner: 0, reason: 'damage' }, 'side 1 never built one');
  const o = fresh();
  o.time = RULES.matchTime; stepMatch(o);
  assert.deepEqual(o.result, { winner: null, reason: 'damage' });
});

test('once its HQ fell the enemy is shown what is left, also a new HQ that rises elsewhere; not before', () => {
  const m = fresh(), memory = createFogMemory(1);
  const hq = giveHq(m, 0), ws = giveBuilding(m, 0, 'workshop', ...near(m, 0, 40, 40));
  const turret = giveBuilding(m, 0, 'gunTurret', ...near(m, 0, 40, -60));
  giveHq(m, 1);
  run(m, 1); memory.update(m);
  assert.deepEqual(memory.structures, [], 'the enemy knows nothing of them');
  kill(m, hq);
  run(m, 1); memory.update(m);
  assert.deepEqual(memory.structures.map((s) => s.id), [ws.id]);
  assert.ok(ws.seen[1] && !turret.seen[1]);
  m.money[0] = 1e6;
  const r = orderPlace(m, 0, 'hq', ...near(m, 0, 60, 0), 0);
  assert.ok(r.ok);
  run(m, 1); memory.update(m);
  assert.deepEqual(memory.structures.map((s) => s.id), [ws.id, r.id]);
});

test('scrap: a Mule leaves it alone until the HQ stands, then brings it to the HQ wherever it was placed', () => {
  const l = level();
  l.scrap = [{ kind: 'heap', x: 150, z: 160, heading: 0 }];
  const m = createMatch(l, buildNavGrid(l), { mode: 'duel', seed: 3 }), t = mule(m, 0);
  mule(m, 1).auto = false;
  assert.equal(t.auto, true, 'on automatic from the start');
  assert.deepEqual(orderSalvage(m, 0, [t.id], m.wrecks[0].id), { ok: false, reason: 'locked' });
  run(m, 3);
  assert.equal(t.fetch, null); assert.equal(t.path, null); assert.equal(m.wrecks.length, 1);
  assert.ok(orderPlace(m, 0, 'hq', 130, 110, 1).ok);
  const ev = run(m, 90);
  const paid = ev.find((e) => e.type === 'salvaged');
  assert.ok(paid, 'delivered');
  assert.equal(paid.value, RULES.scrap.heap);
});

test('a loaded Mule whose HQ falls keeps its load', () => {
  const l = level(), m = hqMatch(l, buildNavGrid(l), { scrap: false });
  giveBuilding(m, 0, 'workshop', 130, 200);
  const t = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: 150, z: 141, heading: 0 });
  t.tow = { id: 90, side: 1, kind: 'light', x: 141, z: 141, heading: 0, turret: 0 };
  m.tanks.push(t);
  kill(m, hqOf(m, 0));
  const money = m.money[0];
  run(m, 10);
  assert.ok(t.tow); assert.equal(m.money[0], money);
});

test('same seed and orders: the same match twice, with both HQs placed, felled and rebuilt', () => {
  const play = () => {
    const m = fresh(level(), { seed: 11 });
    for (const side of [0, 1]) assert.ok(orderPlace(m, side, 'hq', ...near(m, side, 24, 8), frontDir(m.level, side)).ok);
    const ev = run(m, 9);
    for (const side of [0, 1]) { m.money[side] = 5e5; assert.ok(orderBuy(m, side, 'salvage').ok); assert.ok(orderBuy(m, side, 'salvage').ok); }
    ev.push(...run(m, 25));
    giveBuilding(m, 0, 'workshop', ...near(m, 0, 40, 50));
    kill(m, hqOf(m, 0));
    assert.ok(orderPlace(m, 0, 'hq', ...near(m, 0, 60, -40), 3).ok);
    ev.push(...run(m, 25));
    return JSON.stringify([ev, m.tanks.map((t) => [t.id, t.x, t.z, t.heading, t.hp]), m.structures.map((s) => [s.id, s.x, s.z, s.dir, s.hp, s.built]), m.money]);
  };
  assert.equal(play(), play());
});

test('the grid under a placed HQ is blocked one square round it and nowhere else', () => {
  const m = fresh(), open = Float32Array.from(m.nav.speed);
  assert.ok(orderPlace(m, 0, 'hq', ...near(m, 0, 20), 0).ok);
  const hq = hqOf(m, 0);
  for (let o = 0; o < open.length; o++) {
    const x = m.nav.minX + (o % m.nav.nx) * 2, z = m.nav.minZ + Math.floor(o / m.nav.nx) * 2;
    assert.equal(m.nav.speed[o], baseDistance(hq, x, z) < 1.9 ? 0 : open[o]);
  }
  assert.equal(m.nav.speed[cellIndex(m.nav, hq.x, hq.z)], 0);
});
