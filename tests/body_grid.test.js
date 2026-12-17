// The body grid (issue #132, src/sim/body_grid.js): a query gives every body within its radius, in the order of the list,
// as the brute-force loop over the list would meet them; and a fight stepped with the grid ends exactly as without it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, regionAt } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { drainEvents, groupSlots, orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { BODY_GRID, createBodyGrid, fillBodyGrid } from '../src/sim/body_grid.js';
import { mulberry32 } from '../src/sim/rng.js';
import { hqMatch } from './helpers/hq.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The indices below `limit` of the bodies within `radius` of (x, z), ascending: the brute force. */
function within(bodies, x, z, radius, limit) {
  const out = [];
  for (let i = 0; i < limit; i++) if (Math.hypot(bodies[i].x - x, bodies[i].z - z) <= radius) out.push(i);
  return out;
}

/** The query's result as a plain array. */
function query(g, x, z, radius, limit) {
  const n = g.query(x, z, radius, limit);
  return Array.from(g.out.subarray(0, n));
}

test('a grid query holds every body within its radius, ascending, below the limit, also after bodies moved', () => {
  const rng = mulberry32(132);
  const g = createBodyGrid();
  for (let round = 0; round < 40; round++) {
    const n = 1 + Math.floor(rng() * 150), spread = 20 + rng() * 400;
    const bodies = Array.from({ length: n }, (_, i) => (rng() < 0.7
      ? { id: i, kind: rng() < 0.5 ? 'light' : 'heavy', hp: 100, x: rng() * spread - 50, z: rng() * spread * 0.6 }
      : { id: i, kind: 'heavy', x: rng() * spread, z: rng() * spread * 0.6 })); // a wreck: a kind, no hp
    const tanks = Math.floor(n * 0.7);
    fillBodyGrid(g, bodies, tanks);
    assert.equal(g.length, n);
    assert.equal(g.tankView.length, tanks);
    for (let k = 0; k < 30; k++) {
      // Some bodies drive on, out of the box the grid was filled over too.
      for (let m = 0; m < 5; m++) {
        const i = Math.floor(rng() * n);
        bodies[i].x += (rng() - 0.5) * 60; bodies[i].z += (rng() - 0.5) * 60;
        g.move(i);
      }
      const x = rng() * spread * 1.4 - 80, z = rng() * spread - 60, radius = rng() * 90;
      const limit = rng() < 0.5 ? n : tanks;
      const got = query(g, x, z, radius, limit);
      for (let j = 1; j < got.length; j++) assert.ok(got[j - 1] < got[j], 'ascending, no repeats');
      assert.ok(got.every((i) => i < limit), 'below the limit');
      const set = new Set(got);
      for (const i of within(bodies, x, z, radius, limit)) assert.ok(set.has(i), `body ${i} within ${radius.toFixed(1)} m is found`);
    }
  }
});

test('the grid keeps each body\'s radius and whether it is a wreck, as drive.js reach counts them', () => {
  const g = fillBodyGrid(createBodyGrid(), [
    { kind: 'light', hp: 110, x: 0, z: 0 }, { kind: 'heavy', x: 5, z: 0 }, { x: 9, z: 9, r: 1.5 }, { kind: 'car', x: 1, z: 1 },
  ], 1);
  assert.deepEqual(Array.from(g.rad.subarray(0, 4)), [2.9, 3.6, 1.5, 2.2]);
  assert.deepEqual(Array.from(g.wreck.subarray(0, 4)), [0, 1, 0, 1]);
  assert.equal(g.maxRad, 3.6);
});

test('with BODY_GRID off a query is the whole list', () => {
  const bodies = Array.from({ length: 10 }, (_, i) => ({ kind: 'light', hp: 1, x: i * 100, z: 0 }));
  const g = fillBodyGrid(createBodyGrid(), bodies, 6);
  BODY_GRID.on = false;
  try {
    assert.deepEqual(query(g, 0, 0, 1, 10), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(query(g, 0, 0, 1, 6), [0, 1, 2, 3, 4, 5]);
  } finally { BODY_GRID.on = true; }
  assert.deepEqual(query(g, 0, 0, 1, 10), [0]);
});

// A fight and a march of 40 tanks on valley_01, as tools/perf_units.mjs sets them up: every step's tanks, wrecks and
// events with the grid equal those of the brute force over every body (BODY_GRID off).
const level = await loadLevelFromDisk(ROOT, 'valley_01');

function setUp(n, spots, facings) {
  const nav = buildNavGrid(level);
  const m = hqMatch(level, nav, { mode: 'sandbox', seed: 1 });
  m.tanks = [];
  for (const side of [0, 1]) {
    const { x, z } = spots[side];
    const kinds = Array.from({ length: n / 2 }, (_, i) => (i % 3 === 2 ? 'heavy' : 'light'));
    const slots = groupSlots(nav, regionAt(nav, x, z), x, z, kinds.length, facings[side], 8.2);
    kinds.forEach((kind, i) => m.tanks.push(createTank({ id: m.nextId++, side, kind, x: slots.points[i].x, z: slots.points[i].z, heading: facings[side] })));
  }
  return m;
}

const SCENES = {
  fight() {
    const m = setUp(40, [{ x: 140, z: 130 }, { x: 320, z: 140 }], [0, Math.PI]);
    for (const t of m.tanks) {
      const foes = m.tanks.filter((e) => e.side !== t.side);
      const best = foes.reduce((a, e) => (Math.hypot(e.x - t.x, e.z - t.z) < Math.hypot(a.x - t.x, a.z - t.z) ? e : a));
      orderAttack(m, t.side, [t.id], best.id);
    }
    return m;
  },
  march() {
    const b = Object.fromEntries(level.baseSites.map((s) => [s.side, s]));
    const toward = (from, to) => Math.atan2(to.z - from.z, to.x - from.x);
    const spot = (from, to) => ({ x: from.x + Math.cos(toward(from, to)) * 40, z: from.z + Math.sin(toward(from, to)) * 40 });
    const m = setUp(40, [spot(b[0], b[1]), spot(b[1], b[0])], [toward(b[0], b[1]), toward(b[1], b[0])]);
    for (const s of [0, 1]) orderMove(m, s, m.tanks.filter((t) => t.side === s).map((t) => t.id), spot(b[1 - s], b[s]).x, spot(b[1 - s], b[s]).z);
    return m;
  },
};

function record(scene, grid, steps) {
  BODY_GRID.on = grid;
  try {
    const m = SCENES[scene]();
    const out = [];
    for (let i = 0; i < steps; i++) {
      stepMatch(m);
      out.push(JSON.stringify([
        m.tanks.map((t) => [t.id, t.x, t.z, t.heading, t.turret, t.hp, t.speed, t.held, t.blocker, t.target, t.pick?.id ?? null]),
        m.wrecks.map((w) => [w.id, w.x, w.z]), drainEvents(m),
      ]));
    }
    return out;
  } finally { BODY_GRID.on = true; }
}

for (const scene of Object.keys(SCENES)) {
  test(`a ${scene} of 40 tanks on valley_01 steps exactly the same with the body grid as without`, () => {
    const steps = 30 * 25;
    const a = record(scene, true, steps), b = record(scene, false, steps);
    for (let i = 0; i < steps; i++) assert.equal(a[i], b[i], `step ${i + 1}`);
    assert.ok(a.at(-1) !== record(scene, true, 1)[0], 'the tanks moved');
  });
}
