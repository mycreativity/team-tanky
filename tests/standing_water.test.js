// Water (navgrid.js): ground below WATER_LEVEL is water, but only the sea blocks. A body of
// water (cells below WATER_LEVEL joined side to side) that reaches the sea is blocked below
// MAX_SHORE_DEPTH (its shore above drives since issue #34); any
// other body is inland water and drivable (polish task 18; before it, a body with ground below
// -0.25 m somewhere blocked whole). Where water shows (a body in mud, or ground below the sea
// surface) a cell drives at no more than waterSpeed: STANDING_WATER_SPEED on ground at or
// above 0 m, falling to DEEP_WATER_SPEED at FULL_DEPTH, and counts as full mud (the tank gets
// muddy and leaves wet tracks); a shallow low without mud drives as its ground. On a fixture:
// a mud pool from wall to wall that a tank must drive through (with a patch painted earth), an
// inland stream waded slowly and crossed quicker at its ford, the sea and its wet beach, a
// shallow pocket joined to the stream, a grass dip, a pool with one node below -0.25 m, and a
// pool at the head of a short stream.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from './helpers/level_fixture.js';
import { sampleHeight } from '../src/world/level.js';
import {
  DEEP_WATER_SPEED, MAX_SHORE_DEPTH, STANDING_WATER_SPEED, WATER_LEVEL, buildNavGrid, cellIndex, mudAt, regionAt, relabelRegions, speedAt, waterSpeed,
} from '../src/world/navgrid.js';
import { STAMP_FLOATS, createTank, createTrackLog, planRoute, stepDrive } from '../src/sim/drive.js';
import { findNavPath } from '../src/sim/navpath.js';
import { waterReport } from '../src/world/level_check.js';

// The fixture island spans x 40..440, z 40..240. Two trenches cross it from cliff to cliff:
// a mud pool at x 240 (floor 0.1 m, one dip to -0.1 m) and a stream at x 320 (bed -0.5 m)
// with a ford (crest 0.45 m) at z 140. The cliffs close both ends, so the only way east is
// through the pool and over the ford.
const POOL = { x: 240, floor: 0.1, half: 6, bank: 10, dip: { x: 240, z: 100, r: 2.5, h: -0.1 } };
const STREAM = { x: 320, bed: -0.5, half: 4, bank: 10 };
const OLD_DEEP = -0.25; // the ground below which inland water blocked before polish task 18
const FORD = { z: 140, half: 5, crest: 0.45 };
const POCKET = { x: 334, z: 100, r: 8, floor: 0.1 }; // shallow, but joined to the stream
const DIP = { x: 150, z: 190, r: 6, floor: 0.15 }; // a shallow low in grass, no mud
const LOW_MUD = { x0: 236, z0: 170, x1: 244, z1: 180 }; // a patch of the pool painted earth (mud weight 0)
// A round mud pool, shallow but for one node at -0.3 m at its centre (before polish task 18 it blocked whole).
const SPIKE = { x: 150, z: 100, r: 8, floor: 0.1, deep: -0.3 };
// A short stream (bed -0.5 m, running z 150..176 at x 190) with a mud pool at its head: one body.
const HEAD = { x: 190, z0: 150, z1: 176, half: 2, bank: 5, pool: { x: 190, z: 183, r: 7, floor: 0.1 } };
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
      if (Math.hypot(x - SPIKE.x, z - SPIKE.z) < SPIKE.r) out = Math.min(out, SPIKE.floor);
      if (x === SPIKE.x && z === SPIKE.z) out = SPIKE.deep; // one height node
      if (z >= HEAD.z0 && z <= HEAD.z1) out = Math.min(out, trench(h, Math.abs(x - HEAD.x), HEAD, STREAM.bed));
      if (Math.hypot(x - HEAD.pool.x, z - HEAD.pool.z) < HEAD.pool.r) out = Math.min(out, HEAD.pool.floor);
      return out;
    },
    paint: [
      { ground: 'mud', x0: POOL.x - POOL.bank - 2, z0: Z_IN[0] - 2, x1: POOL.x + POOL.bank + 2, z1: Z_IN[1] + 2 },
      { ground: 'mud', x: POCKET.x, z: POCKET.z, r: POCKET.r + 2 },
      { ground: 'earth', ...LOW_MUD },
      { ground: 'mud', x: SPIKE.x, z: SPIKE.z, r: SPIKE.r + 2 },
      { ground: 'mud', x: HEAD.pool.x, z: HEAD.pool.z, r: HEAD.pool.r + 2 },
    ],
  });
  // The fixture's shore map is a stand-in from the height alone (any ground below about
  // -0.13 m reads as sea); a real one counts only water joined to the open sea. Mark the
  // island's inland ground as land, so the trenches are judged by their depth, as on a level.
  const s = level.shore;
  for (let j = 0; j < s.nz; j++) for (let i = 0; i < s.nx; i++) {
    const x = i * s.cell, z = j * s.cell;
    if (x >= 44 && x <= 436 && z >= 44 && z <= 236) s.data[j * s.nx + i] = Math.max(s.data[j * s.nx + i], 129);
  }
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
  assert.ok(sampleHeight(level, POOL.dip.x, POOL.dip.z) < 0 && sampleHeight(level, POOL.dip.x, POOL.dip.z) > OLD_DEEP, 'the dip lies below the sea surface, not deep');
  assert.ok(sampleHeight(level, STREAM.x, 100) < OLD_DEEP, 'the stream bed is deep');
  assert.ok(sampleHeight(level, STREAM.x, FORD.z) > WATER_LEVEL, 'the ford crest is dry');
  assert.ok(sampleHeight(level, POCKET.x, POCKET.z) < WATER_LEVEL, 'the pocket holds water');
  assert.ok(sampleHeight(level, DIP.x, DIP.z) < WATER_LEVEL, 'the grass dip lies below WATER_LEVEL');
  assert.ok(Math.abs(sampleHeight(level, SPIKE.x, SPIKE.z) - SPIKE.deep) < 0.01, 'the spike pool\'s one deep node');
  assert.ok(sampleHeight(level, SPIKE.x + 0.5, SPIKE.z) > OLD_DEEP, 'only one node');
  assert.ok(sampleHeight(level, HEAD.x, (HEAD.z0 + HEAD.z1) / 2) < OLD_DEEP, 'the short stream is deep');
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
  const dip = speedAt(nav, POOL.dip.x, POOL.dip.z);
  assert.ok(dip > 0 && Math.abs(dip - waterSpeed(POOL.dip.h)) < 1e-6, `the dip below the sea surface is slower with its depth (${dip.toFixed(2)} m/s)`);
});

test('standing water: pool cells painted with little mud count as full mud too', () => {
  const { level, nav } = world();
  const patch = cellsIn(nav, LOW_MUD.x0 + 1, LOW_MUD.z0 + 1, LOW_MUD.x1 - 1, LOW_MUD.z1 - 1).filter((c) => sampleHeight(level, c.x, c.z) < WATER_LEVEL);
  assert.ok(patch.length >= 4, `${patch.length} water cells in the earth patch`);
  const g = level.ground;
  for (const c of patch) {
    const paint = g.data[(Math.round(c.z / g.cell) * g.nx + Math.round(c.x / g.cell)) * 8 + 4];
    assert.ok(paint < 127, `painted mud ${paint} at (${c.x}, ${c.z})`);
    assert.equal(nav.mud[c.o], 255, `(${c.x}, ${c.z}) counts as full mud`);
    assert.ok(nav.speed[c.o] > 0 && nav.speed[c.o] <= STANDING_WATER_SPEED + 1e-6, `and is as slow as the pool (${nav.speed[c.o]})`);
  }
});

test('standing water: a pool with one deep node is drivable whole, slowest at that node', () => {
  const { level, nav } = world();
  const cells = cellsIn(nav, SPIKE.x - SPIKE.r, SPIKE.z - SPIKE.r, SPIKE.x + SPIKE.r, SPIKE.z + SPIKE.r).filter((c) => sampleHeight(level, c.x, c.z) < WATER_LEVEL);
  assert.ok(cells.length >= 20, `${cells.length} pool cells`);
  for (const c of cells) {
    const v = nav.speed[c.o];
    assert.ok(v > 0 && v <= STANDING_WATER_SPEED + 1e-6, `spike pool cell (${c.x}, ${c.z}) at ${v} m/s`);
  }
  assert.ok(Math.abs(speedAt(nav, SPIKE.x, SPIKE.z) - waterSpeed(SPIKE.deep)) < 1e-6, 'the deep node is slower');
  // The level check is happy with both pools: inland, far from the sea.
  const body = waterReport(level).find((b) => b.x0 <= SPIKE.x && b.x1 >= SPIKE.x && b.z0 <= SPIKE.z && b.z1 >= SPIKE.z);
  assert.ok(body && !body.tooClose && body.muddy, 'the water report has the spike pool, inland');
  const pool = waterReport(level).find((b) => b.x0 <= POOL.x && b.x1 >= POOL.x && b.z0 <= 140 && b.z1 >= 140);
  assert.ok(pool && pool.muddy && !pool.tooClose, `the big pool (lowest ${pool.minGround.toFixed(2)} m) is inland`);
});

test('standing water: a mud pool at a stream\'s head is part of the stream, and the stream is mud water too', () => {
  const { level, nav } = world();
  const p = HEAD.pool;
  const cells = cellsIn(nav, p.x - p.r, p.z - p.r, p.x + p.r, p.z + p.r).filter((c) => sampleHeight(level, c.x, c.z) < WATER_LEVEL);
  assert.ok(cells.length >= 20, `${cells.length} pool cells`);
  for (const c of cells) {
    assert.ok(nav.speed[c.o] > 0 && nav.speed[c.o] <= STANDING_WATER_SPEED + 1e-6, `head pool cell (${c.x}, ${c.z}) at ${nav.speed[c.o]} m/s`);
    assert.equal(nav.mud[c.o], 255, `head pool cell (${c.x}, ${c.z}) counts as full mud`);
  }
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

test('standing water: the sea blocks below MAX_SHORE_DEPTH; the wet beach joined to it drives (issue #34)', () => {
  const { level, nav } = world();
  assert.equal(speedAt(nav, 10, 10), 0, 'the open sea');
  // The beach just above the sea surface (the fixture's shore map calls it land): drives since #34 (blocked before).
  let beach = 0, deep = 0;
  for (let x = 40; x > 0; x -= nav.cell) { // grid nodes (minX 0, even x)
    const h = sampleHeight(level, x, 141);
    if (cellIndex(nav, x, 141) < 0) continue;
    if (h >= 0 && h < WATER_LEVEL) { beach++; assert.ok(speedAt(nav, x, 141) > 0, `beach at x ${x}, ${h.toFixed(2)} m`); }
    if (h < -MAX_SHORE_DEPTH) { deep++; assert.equal(speedAt(nav, x, 141), 0, `sea at x ${x}, ${h.toFixed(2)} m`); }
  }
  assert.ok(beach > 0 && deep > 0, 'the coast has a strip between the sea surface and WATER_LEVEL, and deep sea beyond');
});

test('standing water: the inland stream is waded at the deep water\'s speed and crossed quicker at its ford', () => {
  const { level, nav } = world();
  let bed = 0; // (6 m off the cliffs at its ends, whose faces are too steep)
  for (const c of cellsIn(nav, STREAM.x - STREAM.bank, Z_IN[0] + 6, STREAM.x + STREAM.bank, Z_IN[1] - 6)) {
    const h = sampleHeight(level, c.x, c.z);
    if (h >= 0) continue;
    assert.ok(nav.speed[c.o] > 0 && Math.abs(nav.speed[c.o] - waterSpeed(h)) < 1e-6, `stream cell (${c.x}, ${c.z}) at ${nav.speed[c.o]} m/s`);
    assert.equal(nav.mud[c.o], 255, `stream cell (${c.x}, ${c.z}) counts as mud (spray, wet tracks)`);
    if (h <= STREAM.bed + 1e-3) { bed++; assert.ok(Math.abs(nav.speed[c.o] - DEEP_WATER_SPEED) < 1e-6, 'the bed at the deep water\'s speed'); }
  }
  assert.ok(bed > 20, `${bed} bed cells`);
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
  assert.equal(regionAt(closed, a.x, a.z), regionAt(closed, b.x, b.z), 'with the ford closed the tanks wade');
  assert.ok(findNavPath(closed, a, b).cost > route.cost, 'and wading is slower');
});

test('standing water: a shallow pocket joined to the stream is part of it: mud water', () => {
  const { nav } = world();
  const v = speedAt(nav, POCKET.x + 4, POCKET.z);
  assert.ok(v > 0 && v <= STANDING_WATER_SPEED + 1e-6, `${v} m/s`);
  assert.equal(mudAt(nav, POCKET.x + 4, POCKET.z), 255, 'full mud');
});

test('standing water: a shallow low without mud shows no water and drives as its ground', () => {
  const { nav } = world();
  assert.ok(Math.abs(speedAt(nav, DIP.x, DIP.z) - 7) < 1e-6, `grass speed in the dip (${speedAt(nav, DIP.x, DIP.z)})`);
  assert.equal(mudAt(nav, DIP.x, DIP.z), 0, 'no mud');
});
