import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../src/sim/generator.js';
import { hexCenter } from '../src/sim/hex.js';
import { canCross, indexOf, levelAt, terrainAt } from '../src/sim/hexmap.js';
import { TERRAIN } from '../src/sim/terrain.js';
import { buildHeightfield } from '../src/world/heightfield.js';
import { buildGroundMap } from '../src/world/groundmap.js';
import {
  NAV_CELL, TANK_RADIUS, MAX_SLOPE_TAN, buildNavGrid, cellIndex, blockCircle, relabelRegions,
  speedAt, mudAt, regionAt, segmentClear, nearestDrivable,
} from '../src/world/navgrid.js';
import { findNavPath } from '../src/sim/navpath.js';
import { worldFrom, mapFrom, grassMap, forEachNeighbourPair } from './world-helpers.js';

// ---------------------------------------------------------------------------
// The plan's tests

const w = worldFrom(generateMap(7));

test('fixed values', () => {
  assert.equal(NAV_CELL, 2);
  assert.equal(TANK_RADIUS, 1.9);
  assert.equal(MAX_SLOPE_TAN, 0.95);
  assert.equal(w.nav.nx, w.hf.nx);
  assert.equal(w.nav.nz, w.hf.nz);
  assert.equal(w.nav.minX, w.hf.minX);
  assert.equal(w.nav.minZ, w.hf.minZ);
});

test('every crossing the hex map allows can be driven', () => {
  let n = 0;
  forEachNeighbourPair(w.map, (a, b) => {
    if (!canCross(w.map, a, b)) return;
    n++;
    assert.ok(segmentClear(w.nav, hexCenter(a.col, a.row), hexCenter(b.col, b.row)), `${a.col},${a.row}`);
  });
  assert.ok(n > 1000);
});

test('cliffs, sea and rock are blocked', () => {
  let cliffs = 0;
  forEachNeighbourPair(w.map, (a, b) => {
    const land = (t) => t !== TERRAIN.SEA;
    if (land(terrainAt(w.map, a.col, a.row)) && land(terrainAt(w.map, b.col, b.row)) &&
      Math.abs(levelAt(w.map, a.col, a.row) - levelAt(w.map, b.col, b.row)) >= 2) {
      cliffs++;
      assert.equal(segmentClear(w.nav, hexCenter(a.col, a.row), hexCenter(b.col, b.row)), false, `${a.col},${a.row}`);
    }
  });
  assert.ok(cliffs > 0);
  for (let i = 0; i < w.map.terrain.length; i++) {
    const c = hexCenter(i % w.map.cols, (i / w.map.cols) | 0);
    if (w.map.terrain[i] === TERRAIN.SEA || w.map.terrain[i] === TERRAIN.ROCK) assert.equal(speedAt(w.nav, c.x, c.z), 0);
  }
});

test('speed follows the ground: trail > grass > sand > mud', () => {
  const m = mapFrom(['3333333', '3333333', '2222222', '2222222', '2222222', '1111111', '1111111', '1111111',
    '4444444', '4444444', '4444444'].map((r) => r + r));
  const n = worldFrom(m).nav, at = (row) => { const c = hexCenter(7, row); return speedAt(n, c.x, c.z); };
  assert.ok(at(0) > at(3) && at(3) > at(6) && at(6) > at(9) && at(9) > 0);
});

test('open ground gives one straight segment', () => {
  const n = worldFrom(grassMap()).nav;
  const p = findNavPath(n, hexCenter(3, 6), hexCenter(16, 6));
  assert.equal(p.points.length, 2);
});

test('takes the faster way round mud, and goes round an obstacle', () => {
  const n = worldFrom(grassMap()).nav;
  const a = hexCenter(3, 6), b = hexCenter(16, 6), mid = hexCenter(10, 6);
  blockCircle(n, mid.x, mid.z, 12); relabelRegions(n);
  const p = findNavPath(n, a, b);
  for (let i = 1; i < p.points.length; i++) assert.ok(segmentClear(n, p.points[i - 1], p.points[i]));
  assert.ok(p.points.length > 2);
  assert.ok(p.cost < 1.4 * Math.hypot(b.x - a.x, b.z - a.z) / 7);
});

test('no route across the sea', () => {
  const m = mapFrom(['2222000002222', '2222000002222', '2222000002222', '2222000002222']);
  const n = worldFrom(m).nav;
  assert.equal(findNavPath(n, hexCenter(1, 1), hexCenter(11, 1)), null);
  assert.notEqual(regionAt(n, hexCenter(1, 1).x, hexCenter(1, 1).z), regionAt(n, hexCenter(11, 1).x, hexCenter(11, 1).z));
});

test('crossings stay drivable and cliffs, sea and rock closed on seed 28', () => {
  // Seed 28 held the one cell over seeds 0-49 where the landscape alone blocks an allowed
  // crossing (slope 0.996 at a cell the line touches); buildNavGrid reopens it.
  const s = worldFrom(generateMap(28));
  forEachNeighbourPair(s.map, (a, b) => {
    const pa = hexCenter(a.col, a.row), pb = hexCenter(b.col, b.row);
    if (canCross(s.map, a, b)) assert.ok(segmentClear(s.nav, pa, pb), `${a.col},${a.row}`);
    const land = (t) => t !== TERRAIN.SEA;
    if (land(terrainAt(s.map, a.col, a.row)) && land(terrainAt(s.map, b.col, b.row)) &&
      Math.abs(levelAt(s.map, a.col, a.row) - levelAt(s.map, b.col, b.row)) >= 2) assert.equal(segmentClear(s.nav, pa, pb), false);
  });
  for (let i = 0; i < s.map.terrain.length; i++) {
    const c = hexCenter(i % s.map.cols, (i / s.map.cols) | 0);
    if (s.map.terrain[i] === TERRAIN.SEA || s.map.terrain[i] === TERRAIN.ROCK) assert.equal(speedAt(s.nav, c.x, c.z), 0);
  }
});

test('rock under an allowed crossing is reopened, rock away from every crossing stays closed', () => {
  const m = grassMap(), hf = buildHeightfield(m), gm = buildGroundMap(m);
  const rockAt = (x, z) => { // pure rock in the ground-map texel of the nav node at (x, z)
    const t = (Math.round(z - gm.minZ) * gm.width + Math.round(x - gm.minX)) * 4;
    gm.data[t] = 0; gm.data[t + 1] = 0; gm.data[t + 2] = 255; gm.data[t + 3] = 0;
  };
  const a = hexCenter(3, 6), b = hexCenter(4, 6);
  const line = { x: 42, z: 62 }; // a node 1 m from the line a-b
  const corner = { x: 36, z: 56 }; // a node near the top corner of hex (3, 6), over 3 m from every crossing line
  rockAt(line.x, line.z); rockAt(corner.x, corner.z);
  const n = buildNavGrid(m, hf, gm);
  assert.equal(n.forced[cellIndex(n, line.x, line.z)], 1);
  assert.ok(speedAt(n, line.x, line.z) > 0);
  assert.ok(segmentClear(n, a, b));
  assert.equal(speedAt(n, corner.x, corner.z), 0);
  assert.equal(n.forced[cellIndex(n, corner.x, corner.z)], 0);
});

test('base to base is found quickly', () => {
  const a = hexCenter(w.map.bases[0].col, w.map.bases[0].row), b = hexCenter(w.map.bases[1].col, w.map.bases[1].row);
  const t0 = performance.now(); const p = findNavPath(w.nav, a, b); const ms = performance.now() - t0;
  assert.ok(p && p.points.length >= 2);
  assert.ok(ms < 120, `${ms.toFixed(1)} ms`);
});

// ---------------------------------------------------------------------------
// Extra tests: the mud detour the plan test's title promises, and the interface details

test('detours round a mud patch when that is faster', () => {
  const m = grassMap();
  for (let c = 8; c <= 11; c++) for (let r = 4; r <= 8; r++) m.terrain[indexOf(m, c, r)] = TERRAIN.MUD;
  const n = worldFrom(m).nav;
  const a = hexCenter(3, 6), b = hexCenter(16, 6);
  const p = findNavPath(n, a, b);
  const straight = Math.hypot(b.x - a.x, b.z - a.z);
  // straight through: about 48 m of mud at 2.5 m/s plus the rest on grass
  assert.ok(p.cost < (straight - 48) / 7 + 48 / 2.5);
  assert.ok(p.points.every((q) => mudAt(n, q.x, q.z) <= 127));
  assert.ok(Math.max(...p.points.map((q) => Math.abs(q.z - a.z))) > 20);
  for (let i = 1; i < p.points.length; i++) assert.ok(segmentClear(n, p.points[i - 1], p.points[i]));
});

test('a route starts and ends exactly at the given points and its cost is travel time', () => {
  const n = worldFrom(grassMap()).nav;
  const a = { x: 50.3, z: 61.7 }, b = { x: 160.9, z: 70.1 };
  const p = findNavPath(n, a, b);
  assert.deepEqual(p.points[0], a);
  assert.deepEqual(p.points.at(-1), b);
  const t = Math.hypot(b.x - a.x, b.z - a.z) / speedAt(n, 100, 65);
  assert.ok(Math.abs(p.cost - t) < 0.05 * t, `${p.cost} vs ${t}`);
  const same = findNavPath(n, a, { x: a.x + 0.4, z: a.z });
  assert.equal(same.points.length, 2);
});

test('a blocked end gives no route', () => {
  const n = worldFrom(grassMap()).nav;
  assert.equal(findNavPath(n, hexCenter(3, 6), { x: -40, z: -40 }), null); // sea
  assert.equal(findNavPath(n, { x: 1e6, z: 0 }, hexCenter(3, 6)), null); // outside the grid
});

test('blockCircle closes cells and relabelRegions splits the land', () => {
  const n = worldFrom(grassMap()).nav;
  const c = hexCenter(10, 6);
  const r0 = regionAt(n, 40, c.z), r1 = regionAt(n, 200, c.z);
  assert.ok(r0 > 0); assert.equal(r0, r1);
  blockCircle(n, c.x, c.z, 3);
  assert.equal(speedAt(n, c.x, c.z), 0);
  assert.equal(speedAt(n, c.x + 2.9, c.z), 0);
  assert.ok(speedAt(n, c.x + 4, c.z) > 0);
  // a wall from sea to sea across the island
  for (let z = -80; z <= 200; z += 1) blockCircle(n, c.x, z, 2.5);
  relabelRegions(n);
  assert.equal(regionAt(n, c.x, c.z), 0);
  assert.ok(regionAt(n, 40, c.z) > 0 && regionAt(n, 200, c.z) > 0);
  assert.notEqual(regionAt(n, 40, c.z), regionAt(n, 200, c.z));
  assert.equal(findNavPath(n, { x: 40, z: c.z }, { x: 200, z: c.z }), null);
});

test('lookups outside the grid are blocked', () => {
  assert.equal(speedAt(w.nav, 1e6, 1e6), 0);
  assert.equal(mudAt(w.nav, -1e6, 0), 0);
  assert.equal(regionAt(w.nav, 0, 1e6), 0);
  assert.equal(segmentClear(w.nav, { x: 0, z: 0 }, { x: 1e6, z: 0 }), false);
  assert.equal(nearestDrivable(w.nav, 1e6, 1e6, 8), null);
});

test('nearestDrivable finds the closest drivable cell centre, also within one region', () => {
  const m = mapFrom(['2222000002222', '2222000002222', '2222000002222', '2222000002222']);
  const n = worldFrom(m).nav;
  const land = hexCenter(1, 1);
  const p = nearestDrivable(n, land.x, land.z, 8);
  assert.ok(Math.hypot(p.x - land.x, p.z - land.z) <= Math.SQRT2 + 1e-9);
  const sea = hexCenter(6, 1);
  assert.equal(nearestDrivable(n, sea.x, sea.z, 8), null);
  const right = regionAt(n, hexCenter(11, 1).x, hexCenter(11, 1).z);
  assert.equal(nearestDrivable(n, land.x, land.z, 8, right), null);
  const q = nearestDrivable(n, hexCenter(3, 1).x + 9, hexCenter(3, 1).z, 8);
  assert.ok(q && speedAt(n, q.x, q.z) > 0);
});

test('the same map gives exactly the same navigation grid', () => {
  const again = worldFrom(generateMap(7)).nav;
  assert.deepEqual(again.speed, w.nav.speed);
  assert.deepEqual(again.region, w.nav.region);
  assert.deepEqual(again.mud, w.nav.mud);
});
