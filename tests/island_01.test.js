// island_01, the first real level (levels/island_01/build.py; Task 14, rebuilt to the level
// design in docs/superpowers/specs/2026-12-02-island-01-level-design.md): it loads, passes the
// level check, every prop stands on the ground, a tank drives from base to base without
// leaving drivable ground (also over the Old Bridge with only the north route open), the
// island is about a kilometre long with the bay base at one end and the massif base at the
// other, three routes (north, centre, south) each join the bases alone, the north route
// crosses the gorge only on the bridge, the plateaus stand at their heights and the
// Tableland's top is reached only by its ramps, the bases are equally far from the ramps,
// the twins mirror about the centre, every wood is one tree family, the sites are where the
// design wants them, nothing hides behind a plateau, the huts stand where they belong, and no
// 20 x 20 m window of open land is empty (C4, scanned at a 1 m step). The duel starts in front of
// the bases facing the centre, and a group of eight crosses the Old Bridge single file and
// drives up the Tableland's gully ramp.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propColliders, raycastLevel, sampleHeight, sampleNormal } from '../src/world/level.js';
import {
  STANDING_WATER_SPEED, WATER_LEVEL, blockCircle, buildNavGrid, nearestDrivable, regionAt, relabelRegions, speedAt,
} from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { STAMP_FLOATS, createTank, createTrackLog, planRoute, stepDrive } from '../src/sim/drive.js';
import { createMatch, groupSlots, orderMove as orderGroup, stepMatch } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';
import { findNavPath } from '../src/sim/navpath.js';
import { loadLevelFolder } from './helpers/level_folder.js';
import { checkInlandWater } from './helpers/water_bodies.js';

const NAME = 'island_01';

// The level design (levels/island_01/build.py says the same). Half-turn symmetry about CENTRE.
const CENTRE = { x: 558, z: 298 };
const twin = (p) => ({ x: 2 * CENTRE.x - p.x, z: 2 * CENTRE.z - p.z });
// The routes' gates: cross-sections of the island where the north, centre and south routes
// pass at about these z (build.py ROUTE_N_*, ROUTE_C_*, ROUTE_S_*). x 300 lies west of Bay
// Fields, where the routes link up, and x 558 at the Tableland; the east gate is the west
// gate turned about CENTRE (the north route's twin is the south route).
const WEST_GATE = { x: 300, north: 152, centre: 306, south: 428 };
const SECTIONS = [
  WEST_GATE,
  { x: 558, north: 170, centre: 298, south: 426 },
  { x: twin(WEST_GATE).x, north: twin({ x: 0, z: WEST_GATE.south }).z, centre: twin({ x: 0, z: WEST_GATE.centre }).z,
    south: twin({ x: 0, z: WEST_GATE.north }).z },
];
const GAP = 12; // metres either side of a route left open at a section
const BRIDGE = { x: 704, z: 146, half: 11, across: 3 }; // the Old Bridge's deck, along x
const FORD = { x: 412, z: 450 };
// Plateaus: a point well inside the top, the inner box whose ground is the top, and the ring
// round the foot that is the ground they stand on.
const TABLELAND = { x: 558, z: 298, top: { x0: 500, x1: 616, z0: 250, z1: 346 }, ring: [120, 140] };
const PINE_RIDGE = { x: 318, z: 214, top: { x0: 286, x1: 350, z0: 194, z1: 234 }, ring: [85, 105] };
const SHOULDER = { x: 798, z: 382, top: { x0: 766, x1: 830, z0: 362, z1: 402 }, ring: [85, 105] };
// A point on each Tableland ramp where closing a RAMP_CUT circle cuts it (at the top of the west and
// east traverses, where the spur meets the face, and the gully's cut), and each ramp's foot.
// The traverses are spurs with grassy flanks a tank can partly climb, so the circle spans the
// spur's whole width there, not just its tread.
const RAMP_CUTS = [{ x: 484, z: 240 }, { x: 632, z: 356 }, { x: 562, z: 362 }];
const RAMP_CUT = 20;
const RAMP_FEET = [{ x: 440, z: 382 }, { x: 676, z: 214 }, { x: 546, z: 404 }];
const WOODS = { westwood: { x: 290, z: 412 }, eastwood: { x: 826, z: 184 } };
// Pine Ridge's two ramps (spurs) and where closing a RIDGE_CUT circle cuts each, high up where
// it meets the top; Massif Shoulder's are their twins.
const RIDGE_CUTS = [{ x: 306, z: 256 }, { x: 398, z: 220 }];
const RIDGE_FEET = [{ x: 238, z: 282 }, { x: 394, z: 266 }];
const RIDGE_CUT = 22;
/** One tank at the first base facing +X, driven on its own at the ground speed (speed factor 1). */
function soloTank(level, nav) {
  const c = level.bases[0];
  return { nav, tank: createTank({ id: 1, side: 0, kind: 'light', x: c.x, z: c.z, heading: 0 }), tracks: createTrackLog() };
}
const orderMove = (g, x, z) => planRoute(g.nav, g.tank, x, z);
const stepGame = (g) => stepDrive(g.nav, g.tank, 1, [], g.tracks);

let cached = null;
/** The level is large: read it once for all tests. */
async function island() {
  if (!cached) {
    const { meta, level } = await loadLevelFolder(NAME);
    cached = { meta, level, nav: buildNavGrid(level) };
  }
  return cached;
}

/** Ground weight 0..1 of channel c (GROUND order) at the nearest texel to (x, z). */
function weight(level, c, x, z) {
  const g = level.ground;
  const ix = Math.min(g.nx - 1, Math.max(0, Math.round((x - level.minX) / g.cell)));
  const iz = Math.min(g.nz - 1, Math.max(0, Math.round((z - level.minZ) / g.cell)));
  return g.data[(iz * g.nx + ix) * 8 + c] / 255;
}

test('island_01: the level folder loads and names two bases, a bay and a massif', async () => {
  const { meta, level } = await island();
  assert.equal(meta.name, NAME);
  assert.deepEqual(level.bases.map((b) => b.kind).sort(), ['bay', 'massif']);
  assert.ok(level.props.length > 1000, `${level.props.length} props`);
  assert.ok(level.view && level.view.width === 130, 'an opening view, at the default width');
  assert.ok(level.view.x > level.minX && level.view.x < level.minX + level.width, 'the opening view lies on the level');
});

test('island_01: passes the level check', async () => {
  const { level, nav } = await island();
  assert.deepEqual(checkLevel(level, nav), []);
});

/** A copy of the grid with its own speeds; `change` edits it, then regions are relabelled. */
function variant(nav, change) {
  const copy = { ...nav, speed: nav.speed.slice(), region: nav.region.slice() };
  change(copy);
  relabelRegions(copy);
  return copy;
}

/** Closes every section except a GAP round each listed route's crossing. */
function onlyRoutes(nav, routes) {
  for (let iz = 0; iz < nav.nz; iz++) {
    for (let ix = 0; ix < nav.nx; ix++) {
      const cx = nav.minX + ix * nav.cell, cz = nav.minZ + iz * nav.cell;
      for (const sec of SECTIONS) {
        if (Math.abs(cx - sec.x) < 3 && routes.every((r) => Math.abs(cz - sec[r]) > GAP)) nav.speed[iz * nav.nx + ix] = 0;
      }
    }
  }
}

function joined(nav, level) {
  const [a, b] = level.bases;
  const ra = regionAt(nav, a.x, a.z);
  return ra > 0 && ra === regionAt(nav, b.x, b.z);
}

function closeBridge(nav) {
  for (let iz = 0; iz < nav.nz; iz++) for (let ix = 0; ix < nav.nx; ix++) {
    const cx = nav.minX + ix * nav.cell, cz = nav.minZ + iz * nav.cell;
    if (Math.abs(cx - BRIDGE.x) <= BRIDGE.half + 2 && Math.abs(cz - BRIDGE.z) <= BRIDGE.across + 2) nav.speed[iz * nav.nx + ix] = 0;
  }
}

test('island_01: three routes: with the island closed at its three gates except a gap round one route, each route alone joins the bases', async () => {
  const { level, nav } = await island();
  for (const route of ['north', 'centre', 'south']) {
    for (const sec of SECTIONS) {
      let onPath = false;
      for (let dz = -GAP; dz <= GAP && !onPath; dz += 0.5) onPath = weight(level, 3, sec.x, sec[route] + dz) > 0.5;
      assert.ok(onPath, `the ${route} route crosses x ${sec.x} within ${GAP} m of z ${sec[route]}`);
    }
    const alone = variant(nav, (c) => onlyRoutes(c, [route]));
    assert.ok(joined(alone, level), `with only the ${route} route open the bases are cut off`);
    const [a, b] = level.bases;
    console.log(`# ${route} route alone: ${findNavPath(alone, a, b).cost.toFixed(0)} s base to base (fastest)`);
  }
  assert.ok(!joined(variant(nav, (c) => onlyRoutes(c, [])), level), 'the sections close the island: no fourth way round');
});

test('island_01: the north route crosses the gorge only at the Old Bridge', async () => {
  const { level, nav } = await island();
  const bridges = level.props.filter((p) => p.kind === 'bridge_old');
  assert.equal(bridges.length, 1);
  const br = bridges[0];
  assert.ok(Math.hypot(br.x - BRIDGE.x, br.z - BRIDGE.z) < 3, `the bridge at (${br.x}, ${br.z})`);
  for (let dx = -BRIDGE.half; dx <= BRIDGE.half; dx += 2) {
    assert.ok(speedAt(nav, BRIDGE.x + dx, BRIDGE.z) > 0, `the deck is drivable at x ${BRIDGE.x + dx}`);
    const deck = sampleHeight(level, BRIDGE.x + dx, BRIDGE.z);
    assert.ok(br.y - deck > 0.02 && br.y - deck < 0.1, `the model's deck lies just above the ground strip at x ${BRIDGE.x + dx}`);
  }
  // Under the deck: the gorge floor 5.6 to 9 m below it, beside the deck too.
  let floor = Infinity;
  for (let dx = -4; dx <= 4; dx += 1) floor = Math.min(floor, sampleHeight(level, BRIDGE.x + dx, BRIDGE.z + 6));
  assert.ok(br.y - floor >= 5.6 && br.y - floor <= 9.5, `the gorge floor ${(br.y - floor).toFixed(1)} m below the deck`);
  assert.ok(joined(variant(nav, (c) => onlyRoutes(c, ['north'])), level), 'the north route joins the bases');
  assert.ok(!joined(variant(nav, (c) => { onlyRoutes(c, ['north']); closeBridge(c); }), level),
    'with the bridge closed the north route no longer joins the bases');
});

test('island_01: a tank drives the north route over the Old Bridge, base to base and back, on drivable ground', async () => {
  const { level, nav } = await island();
  const north = variant(nav, (c) => onlyRoutes(c, ['north']));
  const [a, b] = [level.bases.find((s) => s.kind === 'bay'), level.bases.find((s) => s.kind === 'massif')];
  const deckY = level.props.find((p) => p.kind === 'bridge_old').y;
  const g = soloTank(level, north);
  for (const goal of [b, a]) {
    assert.equal(orderMove(g, goal.x, goal.z).ok, true);
    let steps = 0, onBridge = 0, lowest = Infinity;
    for (; steps < 30 * 900 && g.tank.path; steps++) {
      stepGame(g);
      assert.ok(speedAt(north, g.tank.x, g.tank.z) > 0, `off drivable ground at (${g.tank.x.toFixed(1)}, ${g.tank.z.toFixed(1)})`);
      if (Math.abs(g.tank.x - BRIDGE.x) < BRIDGE.half && Math.abs(g.tank.z - BRIDGE.z) < 2.5) {
        onBridge++;
        lowest = Math.min(lowest, sampleHeight(level, g.tank.x, g.tank.z));
      }
    }
    assert.equal(g.tank.path, null, 'the tank arrives');
    assert.ok(Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) < 0.3);
    assert.ok(onBridge > 30, `the tank crossed on the deck (${onBridge} steps on it)`);
    assert.ok(deckY - lowest < 0.15, `the tank never dipped below the deck (lowest ${lowest.toFixed(2)}, deck ${deckY.toFixed(2)})`);
    console.log(`# north route to the ${goal.kind} base in ${(steps / 30).toFixed(0)} s`);
  }
});

test('island_01: the Ford is a shallow crossing at mud speed, the stream deep on either side', async () => {
  const { level, nav } = await island();
  const crest = [];
  for (let dx = -3; dx <= 3; dx += 1) crest.push(sampleHeight(level, FORD.x + dx, FORD.z));
  const mid = median(crest);
  assert.ok(mid > 0.3 && mid < 0.7, `the ford's crest at ${mid.toFixed(2)} m, just above the water`);
  const speeds = [];
  for (let dz = -2; dz <= 2; dz += 2) for (let dx = -4; dx <= 4; dx += 2) { const v = speedAt(nav, FORD.x + dx, FORD.z + dz); if (v > 0) speeds.push(v); }
  assert.ok(speeds.length >= 5, `${speeds.length} drivable cells on the ford`);
  assert.ok(median(speeds) <= 4.5, `slow going on the ford (median ${median(speeds).toFixed(2)} m/s)`);
  for (const dz of [-10, 10]) {
    let water = false;
    for (let dx = -6; dx <= 6 && !water; dx += 0.5) water = sampleHeight(level, FORD.x + dx, FORD.z + dz) < 0;
    assert.ok(water, `the stream runs ${dz < 0 ? 'upstream' : 'downstream'} of the ford (z ${FORD.z + dz})`);
  }
  // The road ends on the banks: the ford's crest is stony mud, not road paint.
  assert.ok(weight(level, 3, FORD.x, FORD.z) < 0.3 && weight(level, 4, FORD.x, FORD.z) > 0.4, 'mud on the crest, no road');
  assert.ok(joined(variant(nav, (c) => onlyRoutes(c, ['south'])), level), 'the south route joins the bases');
});

// Standing water (navgrid.js): the mire's pools lie in lows below WATER_LEVEL (lowest node
// 0.00 m on the 2 m grid) that reach neither the sea nor ground below DEEP_WATER, so they are
// drivable, slowly; the stream and the gorge (beds at -0.5 m) and the sea stay blocked.
const MIRE_POOL = { x0: 546, x1: 572, z0: 426, z1: 468 }; // the big pool, about (559, 448)
const MIRE_VALLEY = { x0: 480, x1: 572, z0: 420, z1: 470 }; // the big pool and the pools at the stream's head

/** Height at a navigation cell's node: the height grid node it sits on (as buildNavGrid reads it). */
function nodeHeight(level, x, z) {
  const h = level.height;
  return h.data[Math.round((z - level.minZ) / h.cell) * h.nx + Math.round((x - level.minX) / h.cell)];
}
function shoreByte(level, x, z) {
  const s = level.shore;
  return s.data[Math.min(s.nz - 1, Math.round((z - level.minZ) / s.cell)) * s.nx + Math.min(s.nx - 1, Math.round((x - level.minX) / s.cell))];
}
const inBox = (b, x, z) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;

test('island_01: the mire pools are shallow standing water: drivable at standing-water speed, and mud', async () => {
  const { level, nav } = await island();
  let pool = 0, lowMud = 0;
  for (let iz = 0; iz < nav.nz; iz++) for (let ix = 0; ix < nav.nx; ix++) {
    const x = nav.minX + ix * nav.cell, z = nav.minZ + iz * nav.cell;
    if (!inBox(MIRE_VALLEY, x, z) || nodeHeight(level, x, z) >= WATER_LEVEL) continue;
    const o = iz * nav.nx + ix, v = nav.speed[o];
    assert.ok(v > 0 && v <= STANDING_WATER_SPEED + 1e-6, `mire water at (${x}, ${z}) drives at ${v} m/s`);
    // Standing water counts as full mud, also where the paint has little mud (the tank gets
    // muddy and leaves wet tracks there, drive.js).
    assert.equal(nav.mud[o], 255, `mire water at (${x}, ${z}) counts as full mud`);
    if (weight(level, 4, x, z) <= 127 / 255) lowMud++;
    if (inBox(MIRE_POOL, x, z)) pool++;
  }
  assert.ok(pool >= 100, `${pool} cells of standing water in the big pool`);
  assert.ok(lowMud >= 20, `${lowMud} of them painted with little mud (weight 127 or less)`);
});

test('island_01: inland water keeps clear of DEEP_WATER: the mire\'s pools shallow, the stream and the gorge deep', async () => {
  const { level } = await island();
  const report = checkInlandWater(level, {
    shallow: [{ name: 'Mire Valley', ...MIRE_VALLEY }],
    deep: [{ name: 'the stream above the Ford', x0: 380, x1: 480, z0: 418, z1: 460 }, { name: 'the gorge', x0: 600, x1: 715, z0: 130, z1: 255 }],
  });
  assert.equal(report.length, 6, 'the gorge, the stream above the Ford and the four mire pools');
});

test('island_01: only the mire\'s pools open: the sea, its beaches, the stream and the gorge stay blocked', async () => {
  const { level, nav } = await island();
  assert.equal(speedAt(nav, 88, 296), 0, 'the bay');
  let sea = 0;
  for (let iz = 0; iz < nav.nz; iz++) for (let ix = 0; ix < nav.nx; ix++) {
    const x = nav.minX + ix * nav.cell, z = nav.minZ + iz * nav.cell;
    if (nodeHeight(level, x, z) >= WATER_LEVEL) continue;
    const v = nav.speed[iz * nav.nx + ix];
    if (shoreByte(level, x, z) < 128) { sea++; assert.equal(v, 0, `sea at (${x}, ${z})`); }
    if (v > 0) assert.ok(inBox(MIRE_VALLEY, x, z), `water below WATER_LEVEL drivable outside Mire Valley at (${x}, ${z})`);
  }
  assert.ok(sea > 10000, `${sea} sea cells`);
  // The wet beach just above the sea surface (the shore map calls it land) is part of the sea.
  for (const [x, z] of [[550, 482], [470, 88], [558, 482]]) {
    const h = nodeHeight(level, x, z);
    assert.ok(h >= 0 && h < WATER_LEVEL && shoreByte(level, x, z) >= 128, `(${x}, ${z}) is beach (${h.toFixed(2)} m)`);
    assert.equal(speedAt(nav, x, z), 0, `the beach at (${x}, ${z}) stays blocked`);
  }
});

test('island_01: the stream is crossed only at the Ford', async () => {
  const { level, nav } = await island();
  // A box along the stream from just below its head to the sea, everything else closed.
  const box = { x0: 380, x1: 476, z0: 424, z1: 462 };
  const ford = { x0: 400, x1: 424, z0: 446, z1: 454 };
  const west = { x: 400, z: 440 }, east = { x: 440, z: 446 };
  const only = (c, closeFord) => {
    for (let iz = 0; iz < c.nz; iz++) for (let ix = 0; ix < c.nx; ix++) {
      const x = c.minX + ix * c.cell, z = c.minZ + iz * c.cell;
      if (!inBox(box, x, z) || (closeFord && inBox(ford, x, z))) c.speed[iz * c.nx + ix] = 0;
    }
  };
  const open = variant(nav, (c) => only(c, false)), shut = variant(nav, (c) => only(c, true));
  assert.ok(regionAt(open, west.x, west.z) > 0 && regionAt(open, west.x, west.z) === regionAt(open, east.x, east.z), 'over the Ford the banks are joined');
  assert.notEqual(regionAt(shut, west.x, west.z), regionAt(shut, east.x, east.z), 'with the Ford closed the stream parts the banks');
  assert.ok(regionAt(shut, west.x, west.z) > 0 && regionAt(shut, east.x, east.z) > 0, 'both banks are drivable');
});

test('island_01: a tank drives into the mire pool and out the other side, slowly, gets muddy and leaves wet tracks', async () => {
  const { level, nav } = await island();
  const g = { nav, tank: createTank({ id: 1, side: 0, kind: 'light', x: 540, z: 446, heading: 0 }), tracks: createTrackLog() };
  // The tank brakes at its usual rate (drive.js ACCEL), so it is judged once it has been in
  // the water for 1.5 s: from grass speed it is down to the water's within that.
  let inWater = 0, run = 0, fastest = 0;
  const cellNode = (v, min) => min + Math.round((v - min) / nav.cell) * nav.cell;
  for (const goal of [{ x: 560, z: 446 }, { x: 580, z: 446 }]) {
    assert.ok(speedAt(nav, goal.x, goal.z) > 0, `(${goal.x}, ${goal.z}) is drivable`);
    assert.equal(orderMove(g, goal.x, goal.z).ok, true);
    let steps = 0;
    for (; steps < 30 * 120 && g.tank.path; steps++) {
      stepGame(g);
      if (nodeHeight(level, cellNode(g.tank.x, nav.minX), cellNode(g.tank.z, nav.minZ)) < WATER_LEVEL) {
        inWater++;
        if (++run > 45) fastest = Math.max(fastest, g.tank.speed);
      } else run = 0;
    }
    assert.equal(g.tank.path, null, `the tank arrives at (${goal.x}, ${goal.z})`);
    assert.ok(Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) < 0.3, `at (${goal.x}, ${goal.z}) itself`);
  }
  assert.ok(inWater / 30 >= 5, `${(inWater / 30).toFixed(1)} s in standing water`);
  assert.ok(fastest > 0 && fastest <= STANDING_WATER_SPEED + 1e-6, `at most ${STANDING_WATER_SPEED} m/s once in the water (${fastest.toFixed(2)})`);
  assert.ok(g.tank.mud > 0, 'the tank got muddy');
  let wet = 0;
  for (let i = 0; i < g.tracks.count; i++) {
    const o = i * STAMP_FLOATS;
    if (g.tracks.data[o + 3] === 1 && inBox(MIRE_POOL, g.tracks.data[o], g.tracks.data[o + 1])) wet++;
  }
  assert.ok(wet >= 10, `${wet} wet track stamps in the pool`);
  console.log(`# through the mire pool: ${(inWater / 30).toFixed(1)} s in standing water, fastest ${fastest.toFixed(2)} m/s, mud ${g.tank.mud.toFixed(2)}`);
});

/** Median of the ground in a box, and of the ring round a point. */
function median(values) {
  const v = values.slice().sort((p, q) => p - q);
  return v[Math.floor(v.length / 2)];
}
function plateauRise(level, pl) {
  const top = [], ring = [];
  for (let z = pl.top.z0; z <= pl.top.z1; z += 2) for (let x = pl.top.x0; x <= pl.top.x1; x += 2) top.push(sampleHeight(level, x, z));
  for (let a = 0; a < 2 * Math.PI; a += Math.PI / 48) {
    for (let r = pl.ring[0]; r <= pl.ring[1]; r += 4) {
      const x = pl.x + r * Math.cos(a), z = pl.z + 0.75 * r * Math.sin(a), h = sampleHeight(level, x, z);
      if (h > 0.5 && h < 12) ring.push(h); // land round it, not the sea or another plateau
    }
  }
  return { top: median(top), foot: median(ring), rise: median(top) - median(ring) };
}

test('island_01: plateaus stand at their heights', async () => {
  const { level, nav } = await island();
  const t = plateauRise(level, TABLELAND), p = plateauRise(level, PINE_RIDGE), s = plateauRise(level, SHOULDER);
  // Heights as in the spec's table: metres above the sea (the median of the top); the rise
  // above the ground round the foot is logged.
  console.log(`# tops: Tableland ${t.top.toFixed(1)} m, Pine Ridge ${p.top.toFixed(1)} m, Massif Shoulder ${s.top.toFixed(1)} m; `
    + `above their feet ${t.rise.toFixed(1)}, ${p.rise.toFixed(1)}, ${s.rise.toFixed(1)} m`);
  assert.ok(t.top >= 23 && t.top <= 29, `the Tableland's top median is ${t.top.toFixed(1)} m`);
  assert.ok(p.top >= 10 && p.top <= 14, `Pine Ridge's top median is ${p.top.toFixed(1)} m`);
  assert.ok(s.top >= 10 && s.top <= 14, `Massif Shoulder's top median is ${s.top.toFixed(1)} m`);
  assert.ok(t.rise >= 18 && p.rise >= 7 && s.rise >= 7, 'each top stands well above its foot');
  // The Tableland's top is reached only through its ramps.
  const top = regionAt(nav, TABLELAND.x, TABLELAND.z);
  assert.ok(top > 0 && joined(nav, level) && top === regionAt(nav, level.bases[0].x, level.bases[0].z), 'the top is reached from the bases');
  const cut = variant(nav, (c) => { for (const r of RAMP_CUTS) blockCircle(c, r.x, r.z, RAMP_CUT); });
  const alone = regionAt(cut, TABLELAND.x, TABLELAND.z);
  assert.ok(alone > 0, 'the top itself stays drivable');
  for (const b of level.bases) assert.notEqual(alone, regionAt(cut, b.x, b.z), `with the ramps closed the top is cut off from the ${b.kind} base`);
  let cells = 0;
  for (const r of cut.region) if (r === alone) cells++;
  assert.ok(cells * cut.cell ** 2 > 12000, `the cut-off top is the whole top (${cells * cut.cell ** 2} m2)`);
  // Each ramp alone is a way up.
  for (let i = 0; i < RAMP_CUTS.length; i++) {
    const one = variant(nav, (c) => RAMP_CUTS.forEach((r, k) => { if (k !== i) blockCircle(c, r.x, r.z, RAMP_CUT); }));
    assert.equal(regionAt(one, TABLELAND.x, TABLELAND.z), regionAt(one, RAMP_FEET[i].x, RAMP_FEET[i].z), `ramp ${i} alone joins its foot to the top`);
  }
});

test('island_01: Pine Ridge and Massif Shoulder are reached only by their ramps', async () => {
  const { level, nav } = await island();
  for (const [name, pl, cuts, feet] of [['Pine Ridge', PINE_RIDGE, RIDGE_CUTS, RIDGE_FEET],
    ['Massif Shoulder', SHOULDER, RIDGE_CUTS.map(twin), RIDGE_FEET.map(twin)]]) {
    // A drivable point on the top (its middle may stand in the rim's pines).
    const top = nearestDrivable(nav, pl.x, pl.z, 25);
    assert.ok(top && sampleHeight(level, top.x, top.z) > 10, `${name}'s top is drivable`);
    assert.equal(regionAt(nav, top.x, top.z), regionAt(nav, level.bases[0].x, level.bases[0].z), `${name}'s top is reached from the bases`);
    const cut = variant(nav, (c) => cuts.forEach((r) => blockCircle(c, r.x, r.z, RIDGE_CUT)));
    const alone = regionAt(cut, top.x, top.z);
    assert.ok(alone > 0, `${name}'s top stays drivable`);
    for (const b of level.bases) assert.notEqual(alone, regionAt(cut, b.x, b.z), `with its ramps closed ${name} is cut off from the ${b.kind} base`);
    for (let i = 0; i < cuts.length; i++) {
      const one = variant(nav, (c) => cuts.forEach((r, k) => { if (k !== i) blockCircle(c, r.x, r.z, RIDGE_CUT); }));
      assert.equal(regionAt(one, top.x, top.z), regionAt(one, feet[i].x, feet[i].z), `${name}'s ramp ${i} alone joins its foot to the top`);
      assert.equal(regionAt(one, top.x, top.z), regionAt(one, level.bases[0].x, level.bases[0].z), `and the bases`);
    }
  }
});

test('island_01: the plateau rims mix steep bank and cliff, in stretches', async () => {
  const { level } = await island();
  for (const [name, pl, minCliff] of [['the Tableland', TABLELAND, 0.12], ['Pine Ridge', PINE_RIDGE, 0.02],
    ['Massif Shoulder', SHOULDER, 0.04]]) {
    let cliff = 0, bank = 0, n = 0;
    for (let a = 0; a < 2 * Math.PI; a += Math.PI / 90) {
      // Along a ray from the middle of the top outwards: the steepest slope over 2 m.
      let steepest = 0;
      for (let r = 20; r < 150; r += 1) {
        const x = pl.x + r * Math.cos(a), z = pl.z + r * Math.sin(a);
        const g = Math.abs(sampleHeight(level, x + Math.cos(a), z + Math.sin(a)) - sampleHeight(level, x - Math.cos(a), z - Math.sin(a))) / 2;
        steepest = Math.max(steepest, g);
        if (sampleHeight(level, x, z) < sampleHeight(level, pl.x, pl.z) - 15 && r > 60) break;
      }
      n++;
      if (steepest > 2.0) cliff++;
      else if (steepest > 1.05) bank++;
    }
    console.log(`# ${name}: ${(100 * cliff / n).toFixed(0)}% cliff, ${(100 * bank / n).toFixed(0)}% steep bank`);
    assert.ok(cliff / n >= minCliff, `${name}: cliff on ${(100 * cliff / n).toFixed(0)}% of its rim`);
    assert.ok(bank / n >= 0.3, `${name}: steep bank on ${(100 * bank / n).toFixed(0)}% of its rim`);
  }
});

test('fair: base-to-ramp distances match within 5%', async () => {
  const { level, nav } = await island();
  const top = regionAt(nav, TABLELAND.x, TABLELAND.z);
  assert.ok(sampleHeight(level, TABLELAND.x, TABLELAND.z) > 20, 'the Tableland stands at the centre');
  for (const f of RAMP_FEET) {
    assert.ok(sampleHeight(level, f.x, f.z) < 8 && regionAt(nav, f.x, f.z) === top, `the ramp foot (${f.x}, ${f.z}) lies at the foot and leads to the top`);
  }
  const times = level.bases.map((b) => {
    const t = RAMP_FEET.map((f) => findNavPath(nav, b, f)?.cost ?? Infinity);
    return Math.min(...t);
  });
  console.log(`# nearest Tableland ramp foot: ${times.map((t, i) => `${level.bases[i].kind} ${t.toFixed(1)} s`).join(', ')}`);
  assert.ok(times.every(Number.isFinite), 'both bases reach a ramp foot');
  assert.ok(Math.max(...times) / Math.min(...times) <= 1.05, `travel times ${times.map((t) => t.toFixed(1)).join(' and ')} s`);
});

/** Centre of the drivable or high ground in a box: the mean of points above `h`. */
function centroidAbove(level, box, h) {
  let sx = 0, sz = 0, n = 0;
  for (let z = box.z0; z <= box.z1; z += 2) for (let x = box.x0; x <= box.x1; x += 2) {
    if (sampleHeight(level, x, z) > h) { sx += x; sz += z; n++; }
  }
  return { x: sx / n, z: sz / n };
}

/** Pines grouped into woods: clusters linked within `link` metres. */
function woods(level, link = 12) {
  const pines = level.props.filter((p) => p.kind.startsWith('pine_'));
  const cell = new Map(), key = (i, j) => `${i},${j}`;
  pines.forEach((p, k) => {
    const c = key(Math.floor(p.x / link), Math.floor(p.z / link));
    if (!cell.has(c)) cell.set(c, []);
    cell.get(c).push(k);
  });
  const seen = new Int32Array(pines.length).fill(-1), out = [];
  for (let s0 = 0; s0 < pines.length; s0++) {
    if (seen[s0] >= 0) continue;
    const members = [s0], stack = [s0];
    seen[s0] = out.length;
    while (stack.length) {
      const p = pines[stack.pop()];
      const ci = Math.floor(p.x / link), cj = Math.floor(p.z / link);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        for (const k of cell.get(key(ci + di, cj + dj)) ?? []) {
          if (seen[k] < 0 && Math.hypot(pines[k].x - p.x, pines[k].z - p.z) <= link) { seen[k] = out.length; members.push(k); stack.push(k); }
        }
      }
    }
    out.push(members.map((k) => pines[k]));
  }
  return out;
}
const centre = (ps) => ({ x: ps.reduce((a, p) => a + p.x, 0) / ps.length, z: ps.reduce((a, p) => a + p.z, 0) / ps.length });

test('island_01: twins mirror about (558, 298) within 25 m', async () => {
  const { level } = await island();
  const pairs = [];
  const box = (pl) => ({ x0: pl.x - 90, x1: pl.x + 90, z0: pl.z - 70, z1: pl.z + 70 });
  const pr = plateauRise(level, PINE_RIDGE), sh = plateauRise(level, SHOULDER);
  pairs.push(['Pine Ridge / Massif Shoulder', centroidAbove(level, box(PINE_RIDGE), pr.foot + 8), centroidAbove(level, box(SHOULDER), sh.foot + 8)]);
  // The two big woods: the largest wood round each design point.
  const all = woods(level);
  const big = (p) => all.filter((w) => w.length >= 40).map((w) => ({ w, c: centre(w) }))
    .filter(({ c }) => Math.hypot(c.x - p.x, c.z - p.z) < 60).sort((a, b) => b.w.length - a.w.length)[0];
  const ww = big(WOODS.westwood), ew = big(WOODS.eastwood);
  assert.ok(ww && ew, 'Westwood and Eastwood are each one big wood');
  pairs.push(['Westwood / Eastwood', ww.c, ew.c]);
  const br = level.props.find((p) => p.kind === 'bridge_old');
  pairs.push(['Ford / Old Bridge', FORD, br]);
  const res = level.sites.filter((s) => s.kind === 'resource');
  const used = new Set();
  for (const s of res) {
    if (used.has(s)) continue;
    const m = twin(s);
    const other = res.filter((q) => q !== s && !used.has(q)).sort((p, q) => Math.hypot(p.x - m.x, p.z - m.z) - Math.hypot(q.x - m.x, q.z - m.z))[0];
    assert.ok(other, `resource site (${s.x}, ${s.z}) has a twin`);
    used.add(s); used.add(other);
    pairs.push([`resource (${s.x}, ${s.z}) / (${other.x}, ${other.z})`, s, other]);
  }
  const pads = level.sites.filter((s) => s.kind === 'build_pad');
  for (const s of pads.filter((p) => p.x < CENTRE.x)) {
    const m = twin(s);
    const other = pads.filter((q) => q.x > CENTRE.x).sort((p, q) => Math.hypot(p.x - m.x, p.z - m.z) - Math.hypot(q.x - m.x, q.z - m.z))[0];
    pairs.push([`build pad (${s.x}, ${s.z})`, s, other]);
  }
  for (const [name, a, b] of pairs) {
    const m = twin(a), d = Math.hypot(m.x - b.x, m.z - b.z);
    assert.ok(d <= 25, `${name}: the twin of (${a.x.toFixed(0)}, ${a.z.toFixed(0)}) lies ${d.toFixed(1)} m from (${b.x.toFixed(0)}, ${b.z.toFixed(0)})`);
  }
});

test('island_01: trees by family: every wood is at least 90% one family', async () => {
  const { level } = await island();
  const bad = [];
  let counted = 0;
  for (const w of woods(level)) {
    if (w.length < 8) continue;
    counted++;
    const tall = w.filter((p) => p.kind.startsWith('pine_tall_')).length;
    const share = Math.max(tall, w.length - tall) / w.length;
    if (share < 0.9) { const c = centre(w); bad.push(`wood of ${w.length} at (${c.x.toFixed(0)}, ${c.z.toFixed(0)}): ${(100 * share).toFixed(0)}%`); }
  }
  console.log(`# ${counted} woods of 8 trees or more`);
  assert.ok(counted >= 8, `${counted} woods`);
  assert.deepEqual(bad, [], 'mixed woods');
});

test('island_01: sites: 3 build pads per base, one capture at the tower, 6 resource sites, each flat and free of blocking props', async () => {
  const { level } = await island();
  const kinds = (k) => level.sites.filter((s) => s.kind === k);
  for (const b of level.bases) {
    const near = kinds('build_pad').filter((s) => level.bases.every((o) => Math.hypot(s.x - b.x, s.z - b.z) <= Math.hypot(s.x - o.x, s.z - o.z)));
    assert.equal(near.length, 3, `3 build pads by the ${b.kind} base`);
    for (const s of near) assert.ok(Math.hypot(s.x - b.x, s.z - b.z) < 100 && s.r >= 7 && s.r <= 9, `build pad (${s.x}, ${s.z}) r ${s.r} near its base`);
  }
  const cap = kinds('capture');
  assert.equal(cap.length, 1);
  assert.equal(cap[0].r, 12.5);
  const tower = level.props.filter((p) => p.kind === 'ruin_tower');
  assert.equal(tower.length, 1, 'one signal tower ruin');
  assert.ok(Math.hypot(tower[0].x - cap[0].x, tower[0].z - cap[0].z) < cap[0].r + 8, 'the capture ring lies at the tower');
  assert.ok(sampleHeight(level, cap[0].x, cap[0].z) > 20, 'the capture ring lies on the Tableland');
  assert.equal(kinds('resource').length, 6);
  // By role: one by each home plateau, one by each wood, two at the Tableland's foot.
  const res = kinds('resource'), used = new Set();
  const take = (what, ok) => {
    const s = res.find((q) => !used.has(q) && ok(q));
    assert.ok(s, `a resource site ${what}`);
    used.add(s);
  };
  for (const [name, p] of [['by Pine Ridge', PINE_RIDGE], ['by Massif Shoulder', SHOULDER]]) {
    take(name, (q) => Math.hypot(q.x - p.x, q.z - p.z) < 110 && sampleHeight(level, q.x, q.z) < 8);
  }
  for (const [name, w] of Object.entries(WOODS)) take(`by ${name}`, (q) => Math.hypot(q.x - w.x, q.z - w.z) < 70);
  for (const k of [1, 2]) {
    take(`at the Tableland's foot (${k})`, (q) => {
      const d = Math.hypot(q.x - TABLELAND.x, q.z - TABLELAND.z);
      return d > 110 && d < 160 && sampleHeight(level, q.x, q.z) < 8;
    });
  }
  const solid = level.props.filter((p) => p.blocks).flatMap((p) => propColliders(p));
  for (const s of level.sites) {
    for (let a = 0; a < 2 * Math.PI; a += Math.PI / 12) {
      for (const f of [0, 0.5, 1]) {
        const x = s.x + f * s.r * Math.cos(a), z = s.z + f * s.r * Math.sin(a), n = sampleNormal(level, x, z);
        assert.ok(Math.hypot(n.x, n.z) / n.y <= 0.12, `${s.kind} (${s.x}, ${s.z}) is flat`);
        assert.ok(sampleHeight(level, x, z) > 0.5, `${s.kind} (${s.x}, ${s.z}) is dry`);
      }
    }
    const hit = solid.find((c) => Math.hypot(c.x - s.x, c.z - s.z) < s.r + c.r);
    assert.ok(!hit, `${s.kind} (${s.x}, ${s.z}) holds a blocking prop at (${hit?.x}, ${hit?.z})`);
  }
});

test('island_01: no site or base hides behind a plateau', async () => {
  const { level } = await island();
  const dir = { x: 0, y: Math.sin((50 * Math.PI) / 180), z: Math.cos((50 * Math.PI) / 180) };
  assert.equal(level.sites.length, 13, 'the 13 sites of the design');
  for (const s of [...level.sites, ...level.bases]) {
    const o = { x: s.x, y: sampleHeight(level, s.x, s.z) + 1, z: s.z };
    const hit = raycastLevel(level, o, dir, 80);
    assert.equal(hit, null, `${s.kind} (${s.x}, ${s.z}) is hidden from the camera by the ground at (${hit?.x.toFixed(0)}, ${hit?.z.toFixed(0)})`);
  }
});

test('island_01: about a kilometre of land, the bay base at one end and the massif base at the other', async () => {
  const { level } = await island();
  let minX = Infinity, maxX = -Infinity;
  for (let z = level.minZ; z <= level.minZ + level.depth; z += 2) {
    for (let x = level.minX; x <= level.minX + level.width; x += 2) {
      if (sampleHeight(level, x, z) > 0) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
    }
  }
  const length = maxX - minX;
  assert.ok(length >= 900 && length <= 1150, `the land is ${length} m long`);
  const bay = level.bases.find((b) => b.kind === 'bay'), massif = level.bases.find((b) => b.kind === 'massif');
  assert.ok(bay.x < minX + 0.2 * length, `bay base at x ${bay.x}`);
  assert.ok(massif.x > maxX - 0.2 * length, `massif base at x ${massif.x}`);
});

test('island_01: every prop stands on the ground within 0.02 m (the bridge 5 cm above its strip)', async () => {
  const { level } = await island();
  let worst = 0;
  for (const p of level.props) {
    // The Old Bridge's deck lies on a raised strip of ground and is drawn BRIDGE_LIFT (0.05 m)
    // above it, so the two never z-fight (build.py old_bridge, level_lib place(lift=)).
    const lift = p.kind === 'bridge_old' ? 0.05 : 0;
    const d = Math.abs(p.y - lift - sampleHeight(level, p.x, p.z));
    worst = Math.max(worst, d);
    assert.ok(d < 0.02, `prop ${p.id} (${p.kind}) at y ${p.y}, ground ${sampleHeight(level, p.x, p.z)}`);
  }
  console.log(`# ${level.props.length} props, worst ${worst.toFixed(4)} m off the ground`);
});

test('island_01: a tank drives from the bay base to the massif base and back on drivable ground', async () => {
  const { level, nav } = await island();
  const [a, b] = [level.bases.find((s) => s.kind === 'bay'), level.bases.find((s) => s.kind === 'massif')];
  const g = soloTank(level, nav);
  for (const goal of [b, a]) {
    assert.equal(orderMove(g, goal.x, goal.z).ok, true);
    let steps = 0;
    for (; steps < 30 * 900 && g.tank.path; steps++) {
      stepGame(g);
      assert.ok(speedAt(g.nav, g.tank.x, g.tank.z) > 0, `off drivable ground at (${g.tank.x.toFixed(1)}, ${g.tank.z.toFixed(1)})`);
    }
    assert.equal(g.tank.path, null, 'the tank arrives');
    assert.ok(Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) < 0.3);
    console.log(`# to the ${goal.kind} base in ${(steps / 30).toFixed(0)} s`);
  }
});

test('island_01: the duel starts with 3 light + 2 heavy per side in front of their base, facing the centre', async () => {
  const { level, nav } = await island();
  const m = createMatch(level, nav, { mode: 'duel', seed: 1 });
  for (const [side, kind] of [[0, 'bay'], [1, 'massif']]) {
    const base = level.bases.find((b) => b.kind === kind), mine = m.tanks.filter((t) => t.side === side);
    assert.equal(mine.filter((t) => t.kind === 'light').length, 3);
    assert.equal(mine.filter((t) => t.kind === 'heavy').length, 2);
    for (const t of mine) {
      const where = `${kind} tank ${t.id} at (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`;
      assert.ok(speedAt(nav, t.x, t.z) > 0, `${where}: not drivable`);
      assert.equal(regionAt(nav, t.x, t.z), regionAt(nav, base.x, base.z), `${where}: cut off from its base`);
      assert.ok(Math.hypot(t.x - base.x, t.z - base.z) <= 30, `${where}: too far from its base`);
      // Facing the island's centre (CENTRE; the sim uses the midpoint between the bases, about 1 m off it).
      const face = Math.atan2(CENTRE.z - t.z, CENTRE.x - t.x);
      assert.ok(Math.abs(Math.atan2(Math.sin(t.heading - face), Math.cos(t.heading - face))) < 0.01, `${where}: not facing the centre`);
    }
  }
  for (const a of m.tanks) for (const b of m.tanks) {
    if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= RULES[a.kind].bodyRadius + RULES[b.kind].bodyRadius);
  }
});

/**
 * A group of 8 (light and heavy, in a block of group slots around `from`, two heavy bodies
 * apart) ordered to `to`. Steps 120 s, checking every step that no two overlap, all stay on
 * drivable ground and none stands with a path for over 10 s; `passes(tank)` marks a tank
 * that went through the choke. Every tank must pass and arrive on its slot.
 */
async function groupThrough(from, to, passes) {
  const { level, nav } = await island();
  const m = createMatch(level, nav, { mode: 'sandbox', seed: 1 });
  const home = level.bases[0];
  const block = groupSlots(nav, regionAt(nav, home.x, home.z), from.x, from.z, 8, 0, 2 * RULES.heavy.bodyRadius + 0.4);
  assert.equal(block.points.length, 8);
  m.tanks = block.points.map((p, i) => createTank({ id: m.nextId++, side: 0, kind: i % 2 ? 'light' : 'heavy', x: p.x, z: p.z, heading: 0 }));
  const r = orderGroup(m, 0, m.tanks.map((t) => t.id), to.x, to.z);
  assert.equal(Object.keys(r.dests).length, 8);
  const still = new Map(), through = new Set();
  for (let i = 0; i < 120 * 30; i++) {
    stepMatch(m);
    for (const a of m.tanks) {
      assert.ok(speedAt(nav, a.x, a.z) > 0, `tank ${a.id} off drivable ground`);
      if (passes(a)) through.add(a.id);
      const n = a.speed === 0 && a.path ? (still.get(a.id) ?? 0) + 1 : 0;
      still.set(a.id, n);
      assert.ok(n <= 10 * 30, `tank ${a.id} stands with a path for over 10 s`);
      for (const b of m.tanks) {
        if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= RULES[a.kind].bodyRadius + RULES[b.kind].bodyRadius - 1e-9, `tanks ${a.id} and ${b.id} overlap`);
      }
    }
  }
  assert.equal(through.size, 8, 'every tank went through the choke');
  for (const t of m.tanks) {
    const d = Math.hypot(t.x - r.dests[t.id].x, t.z - r.dests[t.id].z);
    assert.ok(t.path === null && d < 0.3, `tank ${t.id} ${d.toFixed(1)} m from its slot`);
  }
}

test('island_01: a group of 8 crosses the Old Bridge single file, without overlap or a long wait', async () => {
  await groupThrough({ x: BRIDGE.x - 44, z: BRIDGE.z + 4 }, { x: BRIDGE.x + 46, z: BRIDGE.z },
    (t) => Math.abs(t.x - BRIDGE.x) < BRIDGE.half && Math.abs(t.z - BRIDGE.z) < BRIDGE.across);
});

test('island_01: a group of 8 drives up the gully ramp of the Tableland, without overlap or a long wait', async () => {
  const cut = RAMP_CUTS[2], foot = RAMP_FEET[2];
  await groupThrough(foot, { x: TABLELAND.x, z: TABLELAND.z + 22 }, (t) => Math.hypot(t.x - cut.x, t.z - cut.z) < RAMP_CUT);
});

test('island_01: no pine stands at the waterline, in mud, on a face or inside a rock or the hut', async () => {
  const { level } = await island();
  const solid = level.props.filter((p) => p.blocks && !p.kind.startsWith('pine_')).flatMap((p) => propColliders(p));
  const bad = [];
  for (const p of level.props.filter((q) => q.kind.startsWith('pine_'))) {
    const n = sampleNormal(level, p.x, p.z);
    const why = sampleHeight(level, p.x, p.z) < 0.6 ? 'waterline' : weight(level, 4, p.x, p.z) > 0.35 ? 'mud'
      : Math.hypot(n.x, n.z) / n.y > 1.0 ? 'face' : solid.some((c) => Math.hypot(p.x - c.x, p.z - c.z) < c.r) ? 'inside a rock' : null;
    if (why) bad.push(`${p.id} (${p.x}, ${p.z}) ${why}`);
  }
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} misplaced pines`);
});

test('island_01: two woodcutter\'s huts stand in clearings, on the ground, away from the bases', async () => {
  const { level } = await island();
  const huts = level.props.filter((p) => p.kind === 'hut_woodcutter');
  assert.equal(huts.length, 2);
  for (const h of huts) {
    assert.equal(h.blocks, true);
    assert.ok(Math.abs(h.y - sampleHeight(level, h.x, h.z)) < 0.02, 'on the ground');
    assert.ok(level.bases.every((b) => Math.hypot(h.x - b.x, h.z - b.z) > 80), 'away from the bases');
    const near = level.props.filter((p) => p.kind.startsWith('pine_') && Math.hypot(p.x - h.x, p.z - h.z) < 10);
    assert.equal(near.length, 0, 'a clearing round the hut');
    const wood = level.props.filter((p) => p.kind.startsWith('pine_') && Math.hypot(p.x - h.x, p.z - h.z) < 35);
    assert.ok(wood.length >= 10, `${wood.length} pines round the hut: it stands in or at a wood`);
    assert.ok(wood.every((p) => p.kind.startsWith('pine_dense_')), 'a round-crowned wood');
  }
  for (const w of Object.values(WOODS)) {
    assert.ok(huts.some((h) => Math.hypot(h.x - w.x, h.z - w.z) < 45), `a woodcutter's hut in the wood at (${w.x}, ${w.z})`);
  }
});

test('island_01: the fisherman\'s hut stands on the bay\'s shore, clear of the start area', async () => {
  const { level } = await island();
  const huts = level.props.filter((p) => p.kind === 'hut_fisher');
  assert.equal(huts.length, 1);
  const hut = huts[0], bay = level.bases.find((b) => b.kind === 'bay');
  assert.equal(hut.blocks, true);
  assert.ok(Array.isArray(hut.colliders) && hut.colliders.length >= 2, 'the hut has colliders');
  assert.ok(Math.hypot(hut.x - bay.x, hut.z - bay.z) < 70, 'near the bay base');
  assert.ok(hut.y > 0.5, 'on dry land');
  let water = Infinity;
  for (let a = 0; a < 2 * Math.PI; a += Math.PI / 32) {
    for (let r = 2; r <= 40; r += 1) {
      if (sampleHeight(level, hut.x + r * Math.cos(a), hut.z + r * Math.sin(a)) < 0) { water = Math.min(water, r); break; }
    }
  }
  assert.ok(water <= 30, `water ${water} m from the hut`);
});

test('island_01: no 20 x 20 m window of open land is empty (C4, 1 m step)', async () => {
  const { level } = await island();
  // Samples on a 1 m grid; a window is the 20 x 20 samples from its corner.
  const W = Math.floor(level.width), D = Math.floor(level.depth), N = 20, EDGE = 10;
  const inStart = (x, z) => level.bases.some((b) => Math.hypot(x - b.x, z - b.z) <= b.startRadius + 2);
  const open = new Uint8Array(W * D), occ = new Uint8Array(W * D);
  for (let j = 0; j < D; j++) {
    for (let i = 0; i < W; i++) {
      const x = level.minX + i + 0.5, z = level.minZ + j + 0.5;
      if (sampleHeight(level, x, z) <= 0.45 || weight(level, 7, x, z) > 0.5 || weight(level, 3, x, z) > 0.3 || inStart(x, z)) continue;
      const n = sampleNormal(level, x, z);
      if (Math.hypot(n.x, n.z) / n.y < 0.9) open[j * W + i] = 1;
    }
  }
  const mark = (x, z) => {
    const i = Math.floor(x - level.minX), j = Math.floor(z - level.minZ);
    if (i >= 0 && j >= 0 && i < W && j < D) occ[j * W + i] = 1;
  };
  for (const p of level.props) {
    mark(p.x, p.z);
    if (!p.colliders) continue;
    for (const c of propColliders(p)) {
      const r = 0.7 * c.r;
      for (let z = c.z - r; z <= c.z + r; z += 1) for (let x = c.x - r; x <= c.x + r; x += 1) mark(x, z);
    }
  }
  const table = (a) => {
    const s = new Float64Array((W + 1) * (D + 1));
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
      s[(j + 1) * (W + 1) + i + 1] = a[j * W + i] + s[j * (W + 1) + i + 1] + s[(j + 1) * (W + 1) + i] - s[j * (W + 1) + i];
    }
    return (i, j) => s[(j + N) * (W + 1) + i + N] - s[j * (W + 1) + i + N] - s[(j + N) * (W + 1) + i] + s[j * (W + 1) + i];
  };
  const openSum = table(open), occSum = table(occ);
  const empty = [];
  let windows = 0;
  for (let j = EDGE; j + N <= D - EDGE; j++) {
    for (let i = EDGE; i + N <= W - EDGE; i++) {
      if (openSum(i, j) < 0.95 * N * N) continue;
      windows++;
      if (occSum(i, j) === 0) empty.push(`(${level.minX + i}, ${level.minZ + j})`);
    }
  }
  console.log(`# ${windows} open windows, ${empty.length} empty`);
  assert.ok(windows > 10000, `${windows} open windows: the scan sees the island`);
  assert.deepEqual(empty.slice(0, 20), [], `${empty.length} empty 20 x 20 m windows of open land`);
});

test('island_01: the shore map: the bay and the open sea read as sea, the stream and the gorge as land', async () => {
  const { level } = await island();
  const s = level.shore;
  const at = (x, z) => s.data[Math.round((z - level.minZ) / s.cell) * s.nx + Math.round((x - level.minX) / s.cell)];
  assert.ok(sampleHeight(level, 88, 296) < -3 && at(88, 296) < 128, 'the bay is sea');
  let inland = 0, wrong = 0;
  const boxes = [{ x0: 600, x1: 715, z0: 130, z1: 250 }, { x0: 400, x1: 480, z0: 418, z1: 456 }]; // gorge, stream
  for (const b of boxes) for (let z = b.z0; z <= b.z1; z++) for (let x = b.x0; x <= b.x1; x++) {
    if (sampleHeight(level, x, z) >= -0.05) continue;
    inland++;
    if (at(x, z) < 128) wrong++;
  }
  assert.ok(inland > 150, `${inland} gorge and stream texels under the water`);
  assert.equal(wrong, 0, `${wrong} of ${inland} inland water texels read as sea`);
});
