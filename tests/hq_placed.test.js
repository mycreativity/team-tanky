// Issue #232: buildings on 2 m squares in four directions, where an HQ may stand, the clock. (#294: the HQ stands from the start and is never
// built, no Mule; createMatch's own HQs are left out here with startHq: false, the tests give them where they need them.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TANK_RADIUS, buildNavGrid, cellIndex } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { scoreOf } from '../src/sim/result.js';
import { countDamage } from '../src/sim/stats.js';
import { STRUCTURES, SQUARE, canPlace, damageStructure, footprint, frontDir, hqOf } from '../src/sim/structures.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveBuilding, giveHq, stepRising, orderPlace } from './helpers/hq.js';

const level = () => fixtureLevel();
const fresh = (l = level(), opts = {}) => createMatch(l, buildNavGrid(l), { mode: 'duel', seed: 3, startHq: false, ...opts });
const run = (m, seconds) => { const ev = []; for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepRising(m); ev.push(...drainEvents(m)); } return ev; };
const kill = (m, s) => damageStructure(m, s, s.hp + 1, 1);
const SIZES = { hq: [6, 8], extWheeled: [5, 4], gunTurret: [2, 2], rocketTurret: [2, 2] };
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
  const even = footprint(l, 'gunTurret', 0, 50, 0), odd = footprint(l, 'extWheeled', 0, 50, 0);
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
  const b1 = baseOf(m.level, 1), t = createTank({ id: m.nextId++, side: 1, kind: 'light', x: b1.x, z: b1.z });
  m.tanks.push(t);
  assert.equal(canPlace(m, 1, 'hq', t.x, t.z, 2).reason, null, 'an own unit steps aside');
  t.side = 0;
  assert.equal(canPlace(m, 1, 'hq', t.x, t.z, 2).reason, null, 'an enemy it does not see refuses nothing');
  m.tanks.push(createTank({ id: m.nextId++, side: 1, kind: 'light', x: b1.x + 12, z: b1.z }));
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
  assert.equal(canPlace(m, 0, 'extWheeled', 168, 140, 0).reason, 'door');
  assert.ok(canPlace(m, 0, 'extWheeled', 168, 140, 2).ok);
  assert.ok(canPlace(m, 0, 'hq', 168, 140, 0).ok, 'nothing drives out of an HQ (#400)');
});

test('the clock: the damage of the whole match counts, no more than an HQ had, and a placed turret counts too (#356)', () => {
  const m = fresh();
  const a = giveHq(m, 0); giveHq(m, 1);
  giveBuilding(m, 0, 'extWheeled', ...near(m, 0, 40, 40));
  const hit = (side, b, dmg) => { countDamage(m, side, b, dmg); damageStructure(m, b, dmg, 1); }; // as combat.js does
  hit(1, a, 400);
  assert.deepEqual(scoreOf(m), [0, 400]);
  hit(1, a, 5000);
  assert.deepEqual(scoreOf(m), [0, RULES.structure.hq.hp], 'no more than it had');
  hit(0, hqOf(m, 1), 900);
  hit(0, giveBuilding(m, 1, 'gunTurret', ...near(m, 1, 40, 40)), 30);
  assert.deepEqual(scoreOf(m), [930, RULES.structure.hq.hp], 'the turret counts');
});

test('same seed and orders: the same match twice, with buildings placed, units bought and a building felled', () => {
  const play = () => {
    const m = fresh(level(), { seed: 11, startHq: true });
    for (const side of [0, 1]) { m.money[side] = 1e6; assert.ok(orderPlace(m, side, 'extWheeled', ...near(m, side, 0, side ? -20 : 20), frontDir(m.level, side)).ok); }
    const ev = run(m, RULES.structure.extWheeled.buildTime + 1);
    for (const side of [0, 1]) { assert.ok(orderBuy(m, side, 'light').ok); assert.ok(orderBuy(m, side, 'buggy').ok); }
    ev.push(...run(m, 25));
    const hq = hqOf(m, 0), c = Math.cos(hq.heading), n = Math.sin(hq.heading); // behind the HQ, within its reach (issue #295)
    assert.ok(orderPlace(m, 0, 'gunTurret', hq.x - c * 20 + n * 16, hq.z - n * 20 - c * 16, hq.dir).ok);
    kill(m, m.structures.find((s) => s.side === 1 && s.kind === 'extWheeled'));
    ev.push(...run(m, 25));
    return JSON.stringify([ev, m.tanks.map((t) => [t.id, t.x, t.z, t.heading, t.hp]), m.structures.map((s) => [s.id, s.x, s.z, s.dir, s.hp, s.built]), m.money]);
  };
  assert.equal(play(), play());
});

test('the grid under a placed HQ is blocked one square round it and nowhere else', () => {
  const m = fresh(), open = Float32Array.from(m.nav.speed);
  const hq = giveBuilding(m, 0, 'hq', ...near(m, 0, 20), 0);
  for (let o = 0; o < open.length; o++) {
    const x = m.nav.minX + (o % m.nav.nx) * 2, z = m.nav.minZ + Math.floor(o / m.nav.nx) * 2;
    assert.equal(m.nav.speed[o], baseDistance(hq, x, z) < 1.9 ? 0 : open[o]);
  }
  assert.equal(m.nav.speed[cellIndex(m.nav, hq.x, hq.z)], 0);
});
