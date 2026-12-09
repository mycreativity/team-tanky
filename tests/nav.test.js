import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GROUND } from '../src/world/level.js';
import {
  NAV_CELL, TANK_RADIUS, MAX_SLOPE_TAN, MAX_SHORE_DEPTH, buildNavGrid, waterSpeed, cellIndex, blockCircle, relabelRegions,
  speedAt, mudAt, regionAt, segmentClear, nearestDrivable,
} from '../src/world/navgrid.js';
import { findNavPath } from '../src/sim/navpath.js';
import { fixtureLevel, richLevel } from './helpers/level_fixture.js';

// Ported from the hex-map tests: the same assertions on fixture levels. The default fixture
// is open grass with the bay base at (90.4, 141) and the massif base at (389.6, 141); points are
// placed relative to the first base, as they were relative to hex (3, 6) before.

const flatLevel = fixtureLevel();
const flatNav = () => buildNavGrid(flatLevel);
const twoLevel = fixtureLevel({ channel: { x: 240 } }); // two islands
const home = flatLevel.bases[0], away = flatLevel.bases[1];

const rich = richLevel();
const w = { level: rich, nav: buildNavGrid(rich) };

// ---------------------------------------------------------------------------
// The plan's tests

test('fixed values', () => {
  assert.equal(NAV_CELL, 2);
  assert.equal(TANK_RADIUS, 1.9);
  assert.equal(MAX_SLOPE_TAN, 0.95);
  assert.equal(w.nav.cell, NAV_CELL);
  assert.equal(w.nav.nx, w.level.width / NAV_CELL + 1);
  assert.equal(w.nav.nz, w.level.depth / NAV_CELL + 1);
  assert.equal(w.nav.minX, w.level.minX);
  assert.equal(w.nav.minZ, w.level.minZ);
});

test('cliffs, sea and rock are blocked; the sea\'s shore down to MAX_SHORE_DEPTH drives (issue #34)', () => {
  const { level: L, nav } = w;
  const h = L.height, g = L.ground;
  let water = 0, rock = 0, shore = 0;
  for (let iz = 0; iz < nav.nz; iz++) for (let ix = 0; ix < nav.nx; ix++) {
    const x = nav.minX + ix * NAV_CELL, z = nav.minZ + iz * NAV_CELL;
    const i = Math.round((z - L.minZ) / h.cell) * h.nx + Math.round((x - L.minX) / h.cell);
    if (h.data[i] < -MAX_SHORE_DEPTH) { water++; assert.equal(speedAt(nav, x, z), 0, `water ${x},${z}`); }
    else if (h.data[i] < 0 && speedAt(nav, x, z) > 0) { shore++; assert.ok(speedAt(nav, x, z) <= waterSpeed(h.data[i]) + 1e-6, `shallow shore ${x},${z} is slow`); }
    if (g.data[i * 8 + GROUND.indexOf('rock')] > 127) { rock++; assert.equal(speedAt(nav, x, z), 0, `rock ${x},${z}`); }
  }
  assert.ok(water > 1000 && rock > 10 && shore > 0, `${water} water cells, ${rock} rock cells, ${shore} shallow shore cells`);
  // A raised block: driving straight up any of its sides is refused.
  const L2 = fixtureLevel({ cliffs: [{ x0: 200, z0: 100, x1: 240, z1: 130 }] });
  const n2 = buildNavGrid(L2);
  for (const [a, b] of [[{ x: 220, z: 90 }, { x: 220, z: 115 }], [{ x: 220, z: 140 }, { x: 220, z: 115 }],
    [{ x: 190, z: 115 }, { x: 220, z: 115 }], [{ x: 250, z: 115 }, { x: 220, z: 115 }]]) {
    assert.equal(segmentClear(n2, a, b), false, `${a.x},${a.z}`);
  }
});

test('speed follows the ground: trail > grass > sand > mud', () => {
  const rows = ['path', 'grass', 'sand', 'mud'];
  const L = fixtureLevel({ paint: rows.map((ground, i) => ({ ground, x0: 140, x1: 340, z0: 60 + i * 20, z1: 80 + i * 20 })) });
  const n = buildNavGrid(L), at = (row) => speedAt(n, 240, 70 + row * 20);
  assert.ok(at(0) > at(1) && at(1) > at(2) && at(2) > at(3) && at(3) > 0);
});

test('open ground gives one straight segment', () => {
  const p = findNavPath(flatNav(), home, away);
  assert.equal(p.points.length, 2);
});

test('takes the faster way round mud, and goes round an obstacle', () => {
  const n = flatNav();
  const a = home, b = away, mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  blockCircle(n, mid.x, mid.z, 12); relabelRegions(n);
  const p = findNavPath(n, a, b);
  for (let i = 1; i < p.points.length; i++) assert.ok(segmentClear(n, p.points[i - 1], p.points[i]));
  assert.ok(p.points.length > 2);
  assert.ok(p.cost < 1.4 * Math.hypot(b.x - a.x, b.z - a.z) / 7);
});

test('no route across the sea', () => {
  const n = buildNavGrid(twoLevel);
  const [a, b] = twoLevel.bases;
  assert.equal(findNavPath(n, a, b), null);
  assert.notEqual(regionAt(n, a.x, a.z), regionAt(n, b.x, b.z));
});

test('base to base is found quickly', () => {
  // A 1 km island (1080 x 480 m level) with hills, mud, rock, cliffs, about a thousand props
  // and one bridge off the centre line.
  const L = richLevel({ island: [1000, 400] });
  const nav = buildNavGrid(L);
  const [a, b] = L.bases;
  // One warm-up run, then the best of three: a single cold run measured JIT warm-up and machine
  // load (136-139 ms locally, failing CI on main), not the search.
  let p = findNavPath(nav, a, b); let ms = Infinity;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now(); p = findNavPath(nav, a, b); ms = Math.min(ms, performance.now() - t0);
  }
  assert.ok(p && p.points.length >= 2);
  assert.ok(p.points.length > 2, 'the bridge forces a detour');
  assert.ok(ms < 120, `${ms.toFixed(1)} ms`);
  console.log(`# base to base on the 1 km fixture: ${ms.toFixed(1)} ms, ${L.props.length} props, cost ${p.cost.toFixed(1)} s`);
});

// ---------------------------------------------------------------------------
// Extra tests: the mud detour the plan test's title promises, and the interface details

test('detours round a mud patch when that is faster', () => {
  const mid = { x: (home.x + away.x) / 2, z: home.z };
  const L = fixtureLevel({ paint: [{ ground: 'mud', x0: mid.x - 24, z0: mid.z - 28, x1: mid.x + 24, z1: mid.z + 28 }] });
  const n = buildNavGrid(L);
  const a = home, b = away;
  const p = findNavPath(n, a, b);
  const straight = Math.hypot(b.x - a.x, b.z - a.z);
  // straight through: about 48 m of mud at 2.5 m/s plus the rest on grass
  assert.ok(p.cost < (straight - 48) / 7 + 48 / 2.5);
  assert.ok(p.points.every((q) => mudAt(n, q.x, q.z) <= 127));
  assert.ok(Math.max(...p.points.map((q) => Math.abs(q.z - a.z))) > 20);
  for (let i = 1; i < p.points.length; i++) assert.ok(segmentClear(n, p.points[i - 1], p.points[i]));
});

test('a route starts and ends exactly at the given points and its cost is travel time', () => {
  const n = flatNav();
  const a = { x: home.x + 13.9, z: home.z - 1.3 }, b = { x: home.x + 124.5, z: home.z + 7.1 };
  const p = findNavPath(n, a, b);
  assert.deepEqual(p.points[0], a);
  assert.deepEqual(p.points.at(-1), b);
  const t = Math.hypot(b.x - a.x, b.z - a.z) / speedAt(n, home.x + 64, home.z + 2);
  assert.ok(Math.abs(p.cost - t) < 0.05 * t, `${p.cost} vs ${t}`);
  const same = findNavPath(n, a, { x: a.x + 0.4, z: a.z });
  assert.equal(same.points.length, 2);
});

test('a blocked end gives no route', () => {
  const n = flatNav();
  assert.equal(findNavPath(n, home, { x: 10, z: 10 }), null); // sea
  assert.equal(findNavPath(n, home, { x: -40, z: -40 }), null); // outside the level
  assert.equal(findNavPath(n, { x: 1e6, z: 0 }, home), null); // outside the grid
});

test('blockCircle closes cells and relabelRegions splits the land', () => {
  const n = flatNav();
  const c = { x: (home.x + away.x) / 2, z: home.z };
  const r0 = regionAt(n, home.x + 4, c.z), r1 = regionAt(n, away.x - 4, c.z);
  assert.ok(r0 > 0); assert.equal(r0, r1);
  blockCircle(n, c.x, c.z, 3);
  assert.equal(speedAt(n, c.x, c.z), 0);
  assert.equal(speedAt(n, c.x + 2.9, c.z), 0);
  assert.ok(speedAt(n, c.x + 4, c.z) > 0);
  // a wall from sea to sea across the island
  for (let z = flatLevel.minZ; z <= flatLevel.minZ + flatLevel.depth; z += 1) blockCircle(n, c.x, z, 2.5);
  relabelRegions(n);
  assert.equal(regionAt(n, c.x, c.z), 0);
  assert.ok(regionAt(n, home.x + 4, c.z) > 0 && regionAt(n, away.x - 4, c.z) > 0);
  assert.notEqual(regionAt(n, home.x + 4, c.z), regionAt(n, away.x - 4, c.z));
  assert.equal(findNavPath(n, { x: home.x + 4, z: c.z }, { x: away.x - 4, z: c.z }), null);
});

test('lookups outside the grid are blocked', () => {
  assert.equal(speedAt(w.nav, 1e6, 1e6), 0);
  assert.equal(mudAt(w.nav, -1e6, 0), 0);
  assert.equal(regionAt(w.nav, 0, 1e6), 0);
  assert.equal(segmentClear(w.nav, { x: 0, z: 0 }, { x: 1e6, z: 0 }), false);
  assert.equal(nearestDrivable(w.nav, 1e6, 1e6, 8), null);
  assert.equal(cellIndex(w.nav, -10, 0), -1);
});

test('nearestDrivable finds the closest drivable cell centre, also within one region', () => {
  const n = buildNavGrid(twoLevel);
  const land = twoLevel.bases[0];
  const p = nearestDrivable(n, land.x, land.z, 8);
  assert.ok(Math.hypot(p.x - land.x, p.z - land.z) <= Math.SQRT2 + 1e-9);
  const sea = { x: 240, z: land.z }; // the middle of the channel
  assert.equal(nearestDrivable(n, sea.x, sea.z, 8), null);
  const right = regionAt(n, twoLevel.bases[1].x, twoLevel.bases[1].z);
  assert.equal(nearestDrivable(n, land.x, land.z, 8, right), null);
  let x = land.x; while (speedAt(n, x, land.z) > 0) x += 0.5; // walk east to the left island's shore
  const q = nearestDrivable(n, x + 3, land.z, 8);
  assert.ok(q && speedAt(n, q.x, q.z) > 0);
});

test('the same level gives exactly the same navigation grid', () => {
  const again = buildNavGrid(richLevel());
  assert.deepEqual(again.speed, w.nav.speed);
  assert.deepEqual(again.region, w.nav.region);
  assert.deepEqual(again.mud, w.nav.mud);
});

// ---------------------------------------------------------------------------
// Rock piles block their footprint (colliders), not one circle.

const TOR_A = [[-7.3, 0.5, 2.3], [-3.8, -0.4, 2.6], [-0.6, 0.5, 4.3], [1.3, -3.4, 3], [2.3, 2.6, 2.5], [5.3, -0.4, 3.8]];

test('a tor with colliders blocks along its length and leaves its narrow side open', () => {
  const c = { x: home.x + 60, z: home.z };
  const L = fixtureLevel({ props: [{ kind: 'rock_tor_a', ...c, radius: 9.6, colliders: TOR_A }] });
  const nav = buildNavGrid(L);
  assert.equal(speedAt(nav, c.x + 10, c.z), 0, '10 m along the long axis is rock');
  assert.equal(speedAt(nav, c.x - 10.5, c.z), 0, '10.5 m the other way is rock');
  assert.ok(speedAt(nav, c.x, c.z + 8.5) > 0, '8.5 m across is open');
  // Turned a quarter: local +x points to -z.
  const T = fixtureLevel({ props: [{ kind: 'rock_tor_a', ...c, rot: Math.PI / 2, radius: 9.6, colliders: TOR_A }] });
  const tnav = buildNavGrid(T);
  assert.equal(speedAt(tnav, c.x, c.z - 10), 0, 'turned: 10 m along -z is rock');
  assert.ok(speedAt(tnav, c.x + 10, c.z) > 0, 'turned: 10 m along +x is open');
});

test('the gap between two tors stays open', () => {
  const a = { x: home.x + 60, z: home.z }, b = { x: home.x + 90, z: home.z };
  const L = fixtureLevel({ props: [a, b].map((p) => ({ kind: 'rock_tor_a', ...p, radius: 9.6, colliders: TOR_A })) });
  const nav = buildNavGrid(L);
  const mid = { x: (a.x + b.x) / 2 + 1, z: a.z };
  assert.ok(speedAt(nav, mid.x, mid.z) > 0, 'between the tors');
  assert.equal(regionAt(nav, mid.x, mid.z), regionAt(nav, home.x, home.z), 'the gap joins the open ground');
  assert.ok(segmentClear(nav, { x: mid.x, z: mid.z - 15 }, { x: mid.x, z: mid.z + 15 }), 'a straight line through the gap');
});

test('fellable pines (issue #33): segmentPassable and fellRegions open them for a felling kind only, and its route pays for every pine it cuts', async () => {
  const { buildNavGrid: build, fellRegions, segmentPassable } = await import('../src/world/navgrid.js');
  const { markFellable } = await import('../src/sim/trees.js');
  const { RULES } = await import('../src/sim/rules.js');
  // A cliff wall with a gap closed by one lone pine.
  const level = fixtureLevel({ cliffs: [{ x0: 236, x1: 244, z0: 0, z1: 136 }, { x0: 236, x1: 244, z0: 144, z1: 400 }], props: [{ kind: 'pine_dense_a', x: 240, z: 140 }] });
  const n = build(level);
  markFellable(n, level); relabelRegions(n);
  const a = { x: 200, z: 140 }, b = { x: 280, z: 140 };
  assert.ok(!segmentClear(n, a, b) && segmentPassable(n, a, b));
  assert.notEqual(regionAt(n, a.x, a.z), regionAt(n, b.x, b.z), 'the plain regions stay split');
  assert.equal(regionAt(n, a.x, a.z, fellRegions(n)), regionAt(n, b.x, b.z, fellRegions(n)), 'one felling region');
  assert.equal(findNavPath(n, a, b), null, 'no way for a kind that never fells');
  const heavy = { uphillK: RULES.heavy.uphillK, waterFactor: 1, fell: true };
  const r = findNavPath(n, a, b, heavy);
  assert.equal(r.fells, 1, 'one pine felled');
  assert.ok(Math.abs(r.cost - (80 / 7 + RULES.trees.fellCost + RULES.trees.fallTime)) < 0.5, `paid once: ${r.cost}`);
  // Open ground past a lone pine: the felling kind's route never clips its cells (no diagonal corner cut).
  const open = fixtureLevel({ props: [{ kind: 'pine_dense_a', x: 240, z: 141.3 }] });
  const m = build(open);
  markFellable(m, open); relabelRegions(m);
  for (const [p, q] of [[{ x: 200, z: 120 }, { x: 280, z: 160 }], [{ x: 200, z: 160 }, { x: 280, z: 120 }], [{ x: 200, z: 141 }, { x: 280, z: 141 }]]) {
    const f = findNavPath(m, p, q, { ...heavy });
    assert.equal(f.fells, 0, 'round the pine');
    for (let i = 1; i < f.points.length; i++) assert.ok(segmentClear(m, f.points[i - 1], f.points[i]), 'over drivable cells only');
  }
});
