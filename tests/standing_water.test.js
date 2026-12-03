// Standing water (navgrid.js): ground below WATER_LEVEL is water, but only the sea and deep
// water block. A body of water (cells below WATER_LEVEL joined side to side) that reaches
// the sea or has ground below DEEP_WATER somewhere is blocked; any other body is shallow.
// Shallow water in mud is standing water, drivable at no more than STANDING_WATER_SPEED, and
// counts as full mud (the tank gets muddy and leaves wet tracks); a shallow low without mud
// drives as its ground. On a fixture: a mud pool from wall to wall that a tank must drive
// through, an inland stream crossed only at its ford, the sea and its wet beach, a shallow
// pocket joined to the stream, and a grass dip.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from './helpers/level_fixture.js';
import { sampleHeight } from '../src/world/level.js';
import {
  DEEP_WATER, STANDING_WATER_SPEED, WATER_LEVEL, buildNavGrid, cellIndex, mudAt, regionAt, relabelRegions, speedAt,
} from '../src/world/navgrid.js';
import { STAMP_FLOATS, createTank, createTrackLog, planRoute, stepDrive } from '../src/sim/drive.js';
import { findNavPath } from '../src/sim/navpath.js';

// The fixture island spans x 40..440, z 40..240. Two trenches cross it from cliff to cliff:
// a mud pool at x 240 (floor 0.1 m, one dip to -0.1 m) and a stream at x 320 (bed -0.5 m)
// with a ford (crest 0.45 m) at z 140. The cliffs close both ends, so the only way east is
// through the pool and over the ford.
const POOL = { x: 240, floor: 0.1, half: 6, bank: 10, dip: { x: 240, z: 100, r: 2.5, h: -0.1 } };
const STREAM = { x: 320, bed: -0.5, half: 4, bank: 10 };
const FORD = { z: 140, half: 5, crest: 0.45 };
const POCKET = { x: 334, z: 100, r: 8, floor: 0.1 }; // shallow, but joined to the stream
const DIP = { x: 150, z: 190, r: 6, floor: 0.15 }; // a shallow low in grass, no mud
const Z_IN = [62, 218]; // the trenches run between the cliffs, strictly inside these z
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const SETTLE = 45; // steps (1.5 s at 30 steps a second)

/** True when the cell under (x, z) is a water cell (its node lower than WATER_LEVEL). */
function waterCell(level, nav, x, z) {
  const o = cellIndex(nav, x, z), h = level.height;
  if (o < 0) return false;
  const nx = (o % nav.nx) * nav.cell, nz = Math.floor(o / nav.nx) * nav.cell;
  return h.data[Math.round(nz / h.cell) * h.nx + Math.round(nx / h.cell)] < WATER_LEVEL;
}

function trench(h, d, t, floor) {
  return Math.min(h, floor + (h - floor) * smooth(t.half, t.bank, d));
}

let cached = null;
function world() {
  if (cached) return cached;
  const level = fixtureLevel({
    cliffs: [
      { x0: 226, z0: 0, x1: 254, z1: Z_IN[0] }, { x0: 226, z0: Z_IN[1], x1: 254, z1: 280 },
      { x0: 306, z0: 0, x1: 334, z1: Z_IN[0] }, { x0: 306, z0: Z_IN[1], x1: 334, z1: 280 },
    ],
    shape: (x, z, h) => {
      if (z <= Z_IN[0] || z >= Z_IN[1]) return h;
      let out = trench(h, Math.abs(x - POOL.x), POOL, POOL.floor);
      const dip = Math.hypot(x - POOL.dip.x, z - POOL.dip.z);
      if (dip < POOL.dip.r) out = Math.min(out, POOL.dip.h);
      let s = trench(h, Math.abs(x - STREAM.x), STREAM, STREAM.bed);
      if (Math.abs(z - FORD.z) <= FORD.half) s = Math.max(s, Math.min(h, FORD.crest));
      out = Math.min(out, s);
      if (Math.hypot(x - POCKET.x, z - POCKET.z) < POCKET.r) out = Math.min(out, POCKET.floor);
      if (Math.hypot(x - DIP.x, z - DIP.z) < DIP.r) out = Math.min(out, DIP.floor);
      return out;
    },
    paint: [
      { ground: 'mud', x0: POOL.x - POOL.bank - 2, z0: Z_IN[0] - 2, x1: POOL.x + POOL.bank + 2, z1: Z_IN[1] + 2 },
      { ground: 'mud', x: POCKET.x, z: POCKET.z, r: POCKET.r + 2 },
    ],
  });
  cached = { level, nav: buildNavGrid(level) };
  return cached;
}

/** Centres of the grid cells inside a box. */
function cellsIn(nav, x0, z0, x1, z1) {
  const out = [];
  for (let iz = 0; iz < nav.nz; iz++) for (let ix = 0; ix < nav.nx; ix++) {
    const x = nav.minX + ix * nav.cell, z = nav.minZ + iz * nav.cell;
    if (x >= x0 && x <= x1 && z >= z0 && z <= z1) out.push({ x, z, o: iz * nav.nx + ix });
  }
  return out;
}

test('standing water: the fixture is what the test means (pool, dip, stream bed, ford, pocket)', () => {
  const { level } = world();
  assert.ok(Math.abs(sampleHeight(level, POOL.x, 140) - POOL.floor) < 0.02, 'the pool floor');
  assert.ok(sampleHeight(level, POOL.dip.x, POOL.dip.z) < 0 && sampleHeight(level, POOL.dip.x, POOL.dip.z) > DEEP_WATER, 'the dip lies below the sea surface, not deep');
  assert.ok(sampleHeight(level, STREAM.x, 100) < DEEP_WATER, 'the stream bed is deep');
  assert.ok(sampleHeight(level, STREAM.x, FORD.z) > WATER_LEVEL, 'the ford crest is dry');
  assert.ok(sampleHeight(level, POCKET.x, POCKET.z) < WATER_LEVEL, 'the pocket holds water');
  assert.ok(sampleHeight(level, DIP.x, DIP.z) < WATER_LEVEL, 'the grass dip lies below WATER_LEVEL');
});

test('standing water: a shallow mud pool away from the sea is drivable, slowly, and counts as mud', () => {
  const { level, nav } = world();
  const wet = cellsIn(nav, POOL.x - POOL.bank, Z_IN[0] + 4, POOL.x + POOL.bank, Z_IN[1] - 4)
    .filter((c) => sampleHeight(level, c.x, c.z) < WATER_LEVEL);
  assert.ok(wet.length > 200, `${wet.length} pool cells`);
  for (const c of wet) {
    const v = nav.speed[c.o];
    assert.ok(v > 0 && v <= STANDING_WATER_SPEED + 1e-6, `pool cell (${c.x}, ${c.z}) at ${v} m/s`);
    assert.equal(nav.mud[c.o], 255, `pool cell (${c.x}, ${c.z}) counts as full mud`);
  }
  assert.ok(speedAt(nav, POOL.dip.x, POOL.dip.z) > 0, 'the dip below the sea surface is still shallow standing water');
});

test('standing water: a tank is ordered through the pool, crosses it slowly, gets muddy and leaves wet tracks', () => {
  const { level, nav } = world();
  const tank = createTank({ id: 1, side: 0, kind: 'light', x: 200, z: 141, heading: 0 });
  const tracks = createTrackLog();
  const goal = { x: 280, z: 141 };
  assert.equal(planRoute(nav, tank, goal.x, goal.z).ok, true);
  // The tank brakes at its usual rate (drive.js ACCEL), so it is judged once it has been in
  // the water for SETTLE steps: from grass speed it is down to the water's within that.
  let steps = 0, inWater = 0, run = 0, fastest = 0;
  for (; steps < 30 * 300 && tank.path; steps++) {
    stepDrive(nav, tank, 1, [], tracks);
    if (waterCell(level, nav, tank.x, tank.z)) {
      inWater++;
      if (++run > SETTLE) fastest = Math.max(fastest, tank.speed);
    } else run = 0;
  }
  assert.equal(tank.path, null, 'the tank arrives');
  assert.ok(Math.hypot(tank.x - goal.x, tank.z - goal.z) < 0.3, 'at the goal itself, beyond the pool');
  assert.ok(inWater / 30 >= 2 * POOL.half / STANDING_WATER_SPEED, `${(inWater / 30).toFixed(1)} s in the water`);
  assert.ok(fastest > 0 && fastest <= STANDING_WATER_SPEED + 1e-6, `at most ${STANDING_WATER_SPEED} m/s once in the water (${fastest.toFixed(2)})`);
  assert.ok(tank.mud > 0, 'the tank got muddy');
  let wetStamps = 0;
  for (let i = 0; i < tracks.count; i++) {
    const o = i * STAMP_FLOATS;
    if (tracks.data[o + 3] === 1 && sampleHeight(level, tracks.data[o], tracks.data[o + 1]) < WATER_LEVEL) wetStamps++;
  }
  assert.ok(wetStamps >= 10, `${wetStamps} wet track stamps in the water`);
});

test('standing water: the sea and the wet beach joined to it stay blocked', () => {
  const { level, nav } = world();
  assert.equal(speedAt(nav, 10, 10), 0, 'the open sea');
  // The beach just above the sea surface (the fixture's shore map calls it land): still blocked.
  let beach = 0;
  for (let x = 40; x > 20; x -= nav.cell) { // grid nodes (minX 0, even x)
    const h = sampleHeight(level, x, 141);
    if (h >= 0 && h < WATER_LEVEL && cellIndex(nav, x, 141) >= 0) { beach++; assert.equal(speedAt(nav, x, 141), 0, `beach at x ${x}, ${h.toFixed(2)} m`); }
  }
  assert.ok(beach > 0, 'the coast has a strip between the sea surface and WATER_LEVEL');
});

test('standing water: the inland stream stays blocked and is crossed only at its ford', () => {
  const { level, nav } = world();
  for (const c of cellsIn(nav, STREAM.x - STREAM.bank, Z_IN[0] + 2, STREAM.x + STREAM.bank, Z_IN[1] - 2)) {
    if (sampleHeight(level, c.x, c.z) < WATER_LEVEL) assert.equal(nav.speed[c.o], 0, `stream cell (${c.x}, ${c.z})`);
  }
  const [a, b] = level.bases;
  assert.ok(regionAt(nav, a.x, a.z) > 0 && regionAt(nav, a.x, a.z) === regionAt(nav, b.x, b.z), 'the bases are joined');
  const route = findNavPath(nav, a, b);
  for (let i = 1; i < route.points.length; i++) {
    const p = route.points[i - 1], q = route.points[i];
    if ((p.x - STREAM.x) * (q.x - STREAM.x) > 0 || p.x === q.x) continue;
    const z = p.z + ((q.z - p.z) * (STREAM.x - p.x)) / (q.x - p.x);
    assert.ok(Math.abs(z - FORD.z) <= FORD.half, `the route crosses the stream at z ${z.toFixed(1)}, on the ford`);
  }
  const closed = { ...nav, speed: nav.speed.slice(), region: nav.region.slice() };
  for (const c of cellsIn(nav, STREAM.x - STREAM.bank, FORD.z - FORD.half - 2, STREAM.x + STREAM.bank, FORD.z + FORD.half + 2)) closed.speed[c.o] = 0;
  relabelRegions(closed);
  assert.notEqual(regionAt(closed, a.x, a.z), regionAt(closed, b.x, b.z), 'with the ford closed the stream cuts the island');
});

test('standing water: a shallow pocket joined to the deep stream is part of it and stays blocked', () => {
  const { nav } = world();
  assert.equal(speedAt(nav, POCKET.x + 4, POCKET.z), 0);
  assert.ok(mudAt(nav, POCKET.x + 4, POCKET.z) > 127, 'mud ground, still blocked');
});

test('standing water: a shallow low without mud shows no water and drives as its ground', () => {
  const { nav } = world();
  assert.ok(Math.abs(speedAt(nav, DIP.x, DIP.z) - 7) < 1e-6, `grass speed in the dip (${speedAt(nav, DIP.x, DIP.z)})`);
  assert.equal(mudAt(nav, DIP.x, DIP.z), 0, 'no mud');
});
