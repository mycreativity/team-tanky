// island_03, the tiny island (levels/island_03/build.py; the design in
// docs/superpowers/specs/2026-12-04-island-03-tiny-level-design.md): it loads, passes the level
// check, is about two thirds of island 02's length and width, three routes (north, centre,
// south) each join the bases alone, the north route crosses the gorge on the Old Bridge and
// the south route the stream at the Ford (the quicker ways: since polish task 18 a tank may
// also wade them slowly where the banks allow), the Tableland stands 10 to 12 m above its foot
// and is reached only by its two ramps (16 % at most), the bases are equally far (within 5 %)
// from the capture ring, the ramps and the crossings, the twins mirror about the centre, every
// wood is one tree family (Westwood tall pines, Eastwood round-crowned), the sites are where
// the design wants them, and a tank drives base to base along every route.
//
// Water is judged by body (navgrid.js waterBodies): a body that touches the sea blocks below MAX_SHORE_DEPTH (its
// shore above drives since #34: tests/beach_strip.test.js), any
// other is inland water, drivable, slowly (standing water in mud at 2 m/s, deeper water down to
// 1.2 m/s; polish task 18, before which a body dipping below -0.25 m blocked). The stream's and
// the gorge's beds are still checked as the design built them, and the mud pools are real
// standing water: shallow (lowest ground at or above -0.1 m), each on its own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propColliders, raycastLevel, sampleHeight, sampleNormal } from '../src/world/level.js';
import { WATER_LEVEL, blockCircle, buildNavGrid, regionAt, speedAt, waterBodies } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { createTank, createTrackLog, planRoute, stepDrive } from '../src/sim/drive.js';
import { findNavPath } from '../src/sim/navpath.js';
import { loadLevelFolder } from './helpers/level_folder.js';
import {
  centre, centroidAbove, closeBox, crossingTimes, emptyWindows, joined, median, onlyRoutes, plateauRise, variant, weight, woods,
} from './helpers/island.js';
import { checkInlandWater } from './helpers/water_bodies.js';

const NAME = 'island_03';
const ISLAND_02_PROPS = 5103;

// The level design (build.py says the same). Half-turn symmetry about CENTRE.
const CENTRE = { x: 225, z: 140 };
const twin = (p) => ({ x: 2 * CENTRE.x - p.x, z: 2 * CENTRE.z - p.z });
// The routes' gates: cross-sections of the island where the north, centre and south routes pass
// at about these z. x 150 lies between the bases' trunks and the crossings, x 225 at the
// Tableland; the east gate is the west gate turned (the north route's twin is the south route).
const WEST_GATE = { x: 150, north: 85, centre: 158, south: 194 };
const SECTIONS = [
  WEST_GATE,
  { x: 225, north: 79, centre: 140, south: 201 },
  { x: twin(WEST_GATE).x, north: 2 * CENTRE.z - WEST_GATE.south, centre: 2 * CENTRE.z - WEST_GATE.centre,
    south: 2 * CENTRE.z - WEST_GATE.north },
];
const GAP = 11;
const BRIDGE = { x: 260, z: 76, half: 11 }; // the Old Bridge's deck, along x
const FORD = { x: 190, z: 204 }; // its twin
const BRIDGE_BOX = { x0: BRIDGE.x - BRIDGE.half - 2, x1: BRIDGE.x + BRIDGE.half + 2, z0: BRIDGE.z - 5, z1: BRIDGE.z + 5 };
const FORD_BOX = { x0: FORD.x - 9, x1: FORD.x + 9, z0: FORD.z - 7, z1: FORD.z + 7 };
// Twin points on the near bank of each crossing (where the roads end), for fairness.
const BRIDGE_WEST = { x: 244, z: 76 }, FORD_EAST = twin(BRIDGE_WEST);
const FORD_WEST = { x: 174, z: 204 }, BRIDGE_EAST = twin(FORD_WEST);
// The stream from its spring under the Tableland's south face to the sea, and the gorge (its
// twin line) from inside the north rim to the sea (build.py STREAM, GORGE).
const STREAM = [[210, 165], [208, 180], [201, 191], [194, 199], [190, 204], [189, 214], [188, 226], [187, 240]]
  .map(([x, z]) => ({ x, z }));
const GORGE = STREAM.map(twin);
const SPRING = 16; // metres from a line's start to its first deep water (the face or rim above it)
// The mud pools (build.py POOLS): boxes round each, for the inland-water check.
const POOLS = [{ x: 150, z: 108 }, twin({ x: 150, z: 108 })];
const POOL_BOX = (p) => ({ x0: p.x - 26, x1: p.x + 26, z0: p.z - 22, z1: p.z + 22 });
const TABLELAND = { x: 225, z: 140, top: { x0: 210, x1: 240, z0: 128, z1: 152 }, ring: [56, 70] };
// Where closing a RAMP_CUT circle cuts each ramp (high up, where its tread meets the top),
// each ramp's foot, and the ramps' centre lines (build.py RAMP_W and its twin).
const RAMP_W = [[178, 182], [183, 164], [187, 148], [189, 134], [192, 122], [197, 113], [205, 110], [212, 117]]
  .map(([x, z]) => ({ x, z }));
// The west ramp's tread as built (the plateau's ramp wanders a little off the design points):
// its graded centre line from the foot to where it meets the top, read off the path's paint.
const TREAD_W = [[181, 172], [183, 162], [185, 152], [187, 142], [187, 136], [189, 128], [192, 120], [195, 115], [199, 110],
  [205, 108], [210, 113], [213, 116]].map(([x, z]) => ({ x, z }));
const RAMPS = [TREAD_W, TREAD_W.map(twin)];
const RAMP_CUTS = [{ x: 210, z: 117 }, twin({ x: 210, z: 117 })];
const RAMP_CUT = 10;
// Halfway up each tread (about 7.5 m above the sea), and how wide a circle closes it there.
const RAMP_MIDS = [{ x: 187, z: 142 }, twin({ x: 187, z: 142 })];
const RAMP_MID_CUT = 6;
const RAMP_FEET = [RAMP_W[0], twin(RAMP_W[0])];
const WOODS = { westwood: { x: 124, z: 199, family: 'pine_tall_' }, eastwood: { x: 326, z: 81, family: 'pine_dense_' } };
const CAPTURE = { x: 225, z: 140 };

let cached = null;
/** The level and its grid, read once; `navs` lists the grids the route tests run on. */
async function island() {
  if (!cached) {
    const { meta, level } = await loadLevelFolder(NAME);
    const nav = buildNavGrid(level);
    cached = { meta, level, nav, navs: [['nav', nav]] };
  }
  return cached;
}

/** One tank at the bay base facing +X, driven on its own at the ground speed (speed factor 1). */
function soloTank(level, nav) {
  const c = level.bases.find((b) => b.kind === 'bay');
  return { nav, tank: createTank({ id: 1, side: 0, kind: 'light', x: c.x, z: c.z, heading: 0 }), tracks: createTrackLog() };
}
const orderMove = (g, x, z) => planRoute(g.nav, g.tank, x, z);
const stepGame = (g) => stepDrive(g.nav, g.tank, 1, [], g.tracks);

const only = (nav, routes) => variant(nav, (c) => onlyRoutes(c, SECTIONS, routes, GAP));

test('island_03: the level folder loads and names two bases, a bay and a massif', async () => {
  const { meta, level } = await island();
  assert.equal(meta.name, NAME);
  assert.deepEqual(meta.size, [450, 280]);
  assert.deepEqual(level.bases.map((b) => b.kind).sort(), ['bay', 'massif']);
  assert.ok(level.view && level.view.width === 130, 'an opening view, at the default width');
});

test('island_03: passes the level check', async () => {
  const { level, nav } = await island();
  assert.deepEqual(checkLevel(level, nav), []);
});

test('island_03: about 370 x 195 m of land, the bay base at one end and the massif base at the other', async () => {
  const { level } = await island();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, cells = 0;
  for (let z = level.minZ; z <= level.minZ + level.depth; z += 2) {
    for (let x = level.minX; x <= level.minX + level.width; x += 2) {
      if (sampleHeight(level, x, z) > 0) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); cells++; }
    }
  }
  const length = maxX - minX, depth = maxZ - minZ;
  console.log(`# land ${length} x ${depth} m, ${cells * 4} m2`);
  assert.ok(length >= 340 && length <= 400, `the land is ${length} m long`);
  assert.ok(depth >= 175 && depth <= 215, `the land is ${depth} m deep`);
  const bay = level.bases.find((b) => b.kind === 'bay'), massif = level.bases.find((b) => b.kind === 'massif');
  assert.ok(bay.x < minX + 0.2 * length && massif.x > maxX - 0.2 * length, `bases at x ${bay.x} and ${massif.x}`);
});

test('island_03: props scale with the land: at most 55 % of island 02\'s, 200 to 400 trees', async () => {
  const { level } = await island();
  const pines = level.props.filter((p) => p.kind.startsWith('pine_'));
  console.log(`# ${level.props.length} props, ${pines.length} pines (${pines.filter((p) => p.kind.startsWith('pine_tall_')).length} tall)`);
  // The land is about 45 % of island 02's; the detail keeps its density.
  assert.ok(level.props.length >= 1500 && level.props.length <= 0.55 * ISLAND_02_PROPS, `${level.props.length} props`);
  assert.ok(pines.length >= 200 && pines.length <= 400, `${pines.length} pines`);
});

test('island_03: three routes: with the island closed at its three gates except a gap round one route, each route alone joins the bases', async () => {
  const { level, navs } = await island();
  for (const route of ['north', 'centre', 'south']) {
    for (const sec of SECTIONS) {
      let onPath = false;
      for (let dz = -GAP; dz <= GAP && !onPath; dz += 0.5) onPath = weight(level, 3, sec.x, sec[route] + dz) > 0.5;
      assert.ok(onPath, `the ${route} route crosses x ${sec.x} within ${GAP} m of z ${sec[route]}`);
    }
  }
  for (const [name, nav] of navs) {
    for (const route of ['north', 'centre', 'south']) {
      const alone = only(nav, [route]);
      assert.ok(joined(alone, level), `${name}: with only the ${route} route open the bases are cut off`);
      const [a, b] = level.bases;
      console.log(`# ${name}: ${route} route alone ${findNavPath(alone, a, b).cost.toFixed(0)} s base to base`);
    }
    assert.ok(!joined(only(nav, []), level), `${name}: the gates close the island: no fourth way round`);
  }
});

test('island_03: the north route crosses the gorge at the Old Bridge, the quicker way', async () => {
  const { level, navs } = await island();
  const bridges = level.props.filter((p) => p.kind === 'bridge_old');
  assert.equal(bridges.length, 1);
  const br = bridges[0];
  assert.ok(Math.hypot(br.x - BRIDGE.x, br.z - BRIDGE.z) < 1, `the bridge at (${br.x}, ${br.z})`);
  for (const [name, nav] of navs) {
    for (let dx = -BRIDGE.half; dx <= BRIDGE.half; dx += 2) {
      assert.ok(speedAt(nav, BRIDGE.x + dx, BRIDGE.z) > 0, `${name}: the deck is drivable at x ${BRIDGE.x + dx}`);
    }
    assert.ok(joined(only(nav, ['north']), level), `${name}: the north route joins the bases`);
    // Inland water is drivable (polish task 18): with the bridge closed the tanks may wade the
    // gorge where its banks allow, but the bridge stays the quicker way.
    const t = crossingTimes(level, only(nav, ['north']), variant(nav, (c) => { onlyRoutes(c, SECTIONS, ['north'], GAP); closeBox(c, BRIDGE_BOX); }));
    console.log(`# ${name}: the north route base to base ${t.open.toFixed(0)} s over the bridge, ${t.shut.toFixed(0)} s with it closed`);
    assert.ok(t.shut > t.open, `${name}: with the bridge closed the north route is no quicker`);
  }
  let floor = Infinity;
  for (let dx = -4; dx <= 4; dx += 1) floor = Math.min(floor, sampleHeight(level, BRIDGE.x + dx, BRIDGE.z + 6));
  console.log(`# the deck ${br.y.toFixed(1)} m, ${(br.y - floor).toFixed(1)} m above the gorge's floor`);
  assert.ok(br.y - floor >= 4, `the gorge's floor ${(br.y - floor).toFixed(1)} m below the deck`);
});

test('island_03: the south route crosses the stream at the Ford, the quicker way, a shallow crossing at mud speed', async () => {
  const { level, navs } = await island();
  const crest = [];
  for (let dx = -3; dx <= 3; dx += 1) crest.push(sampleHeight(level, FORD.x + dx, FORD.z));
  const mid = median(crest);
  console.log(`# the ford's crest at ${mid.toFixed(2)} m`);
  assert.ok(mid > WATER_LEVEL && mid < 0.7, `the ford's crest at ${mid.toFixed(2)} m, above the water level`);
  assert.ok(weight(level, 3, FORD.x, FORD.z) < 0.3 && weight(level, 4, FORD.x, FORD.z) > 0.4, 'mud on the crest, no road');
  for (const [name, nav] of navs) {
    const speeds = [];
    for (let dz = -2; dz <= 2; dz += 2) for (let dx = -4; dx <= 4; dx += 2) { const v = speedAt(nav, FORD.x + dx, FORD.z + dz); if (v > 0) speeds.push(v); }
    assert.ok(speeds.length >= 5, `${name}: ${speeds.length} drivable cells on the ford`);
    assert.ok(median(speeds) <= 4.5, `${name}: slow going on the ford (median ${median(speeds).toFixed(2)} m/s)`);
    assert.ok(joined(only(nav, ['south']), level), `${name}: the south route joins the bases`);
    // Inland water is drivable (polish task 18): with the ford closed the tanks may wade the
    // stream where its banks allow, but the ford stays the quicker way.
    const t = crossingTimes(level, only(nav, ['south']), variant(nav, (c) => { onlyRoutes(c, SECTIONS, ['south'], GAP); closeBox(c, FORD_BOX); }));
    console.log(`# ${name}: the south route base to base ${t.open.toFixed(0)} s over the ford, ${t.shut.toFixed(0)} s with it closed`);
    assert.ok(t.shut > t.open, `${name}: with the ford closed the south route is no quicker`);
  }
});

/** Points every metre along a polyline of {x, z}. */
function dense(line) {
  const out = [];
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k], L = Math.hypot(b.x - a.x, b.z - a.z);
    for (let t = 0; t < L; t += 1) out.push({ x: a.x + ((b.x - a.x) * t) / L, z: a.z + ((b.z - a.z) * t) / L });
  }
  out.push(line[line.length - 1]);
  return out;
}

/** The lowest ground within `reach` metres of each point (on a 1 m grid). */
function lowestNear(level, p, reach) {
  let lo = Infinity;
  for (let dz = -reach; dz <= reach; dz += 1) for (let dx = -reach; dx <= reach; dx += 1) {
    if (dx * dx + dz * dz <= reach * reach) lo = Math.min(lo, sampleHeight(level, p.x + dx, p.z + dz));
  }
  return lo;
}

test('island_03: the stream and the gorge stay deep from their first water to the sea', async () => {
  const { level, nav } = await island();
  const bodies = waterBodies(level);
  const bodyOf = new Map();
  bodies.forEach((b, k) => b.cells.forEach((o) => bodyOf.set(o, k)));
  const cellOf = (x, z) => Math.round((z - nav.minZ) / nav.cell) * nav.nx + Math.round((x - nav.minX) / nav.cell);
  for (const [name, line, skip] of [['stream', STREAM, FORD], ['gorge', GORGE, BRIDGE]]) {
    let shallowest = -Infinity, checked = 0;
    const touched = new Set();
    dense(line).forEach((p, k) => {
      for (let dz = -4; dz <= 4; dz += 2) for (let dx = -4; dx <= 4; dx += 2) {
        const b = bodyOf.get(cellOf(p.x + dx, p.z + dz));
        if (b !== undefined) touched.add(b);
      }
      if (k < SPRING || Math.hypot(p.x - skip.x, p.z - skip.z) < 7) return;
      const lo = lowestNear(level, p, 5);
      if (lo > 0.3 && sampleHeight(level, p.x, p.z) < -1) return; // out at sea beyond the mouth
      shallowest = Math.max(shallowest, lo);
      checked++;
      assert.ok(lo <= -0.45, `the ${name}'s bed at (${p.x.toFixed(0)}, ${p.z.toFixed(0)}) lies at ${lo.toFixed(2)} m`);
    });
    console.log(`# the ${name}: ${checked} m checked, its bed at most ${shallowest.toFixed(2)} m; ${touched.size} water bodies along it`);
    assert.ok(checked > 40, `${checked} m of the ${name} checked`);
    // Every body of water along it (the spring's pool too) is deep somewhere or joins the sea:
    // inland, a tank wades it at the deep water's speed (polish task 18; before, it blocked).
    for (const k of touched) {
      assert.ok(bodies[k].sea || bodies[k].minGround <= -0.45, `a body of water along the ${name} only ${bodies[k].minGround.toFixed(2)} m deep`);
    }
  }
});

test('island_03: the mud pools hold shallow standing water in mud, each on its own, drivable and slow', async () => {
  const { level, nav } = await island();
  // The level check's water-depth rule for every inland body, and the pools are what the
  // design wants; the stream above the Ford (cut off from the sea by the ford's crest) is deep.
  const report = checkInlandWater(level, {
    shallow: POOLS.map((p, k) => ({ name: `pool ${k}`, ...POOL_BOX(p) })),
    deep: [{ name: 'the stream above the Ford', x0: 185, x1: 220, z0: 155, z1: 205 }],
  });
  const bodies = waterBodies(level);
  const stream = dense(STREAM), gorge = dense(GORGE);
  const nearLine = (line, x, z, r) => line.some((p) => Math.hypot(p.x - x, p.z - z) < r);
  for (const [k, p] of POOLS.entries()) {
    const box = POOL_BOX(p);
    const inside = bodies.filter((b) => b.x0 >= box.x0 && b.x1 <= box.x1 && b.z0 >= box.z0 && b.z1 <= box.z1);
    assert.ok(inside.length >= 1, `standing water in pool ${k}`);
    let cells = 0;
    for (const b of inside) {
      cells += b.cells.length;
      assert.ok(!b.sea && !b.deep, `pool ${k}: a body joined to the sea or deep`);
      assert.ok(b.minGround >= -0.1, `pool ${k}: a body dips to ${b.minGround.toFixed(2)} m`);
      assert.ok(b.muddy, `pool ${k}: a body without mud`);
      for (const o of b.cells) {
        const x = nav.minX + (o % nav.nx) * nav.cell, z = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
        assert.ok(!nearLine(stream, x, z, 20) && !nearLine(gorge, x, z, 20), `pool ${k} reaches the stream or the gorge at (${x}, ${z})`);
      }
    }
    // No body of the pool reaches past its box: all its water is inside.
    const touching = bodies.filter((b) => !b.sea && b.x1 >= box.x0 && b.x0 <= box.x1 && b.z1 >= box.z0 && b.z0 <= box.z1);
    assert.equal(touching.length, inside.length, `pool ${k}: a body reaches out of its box`);
    const speeds = [];
    for (const b of inside) for (const o of b.cells) speeds.push(nav.speed[o]);
    const open = speeds.filter((v) => v > 0);
    console.log(`# pool ${k}: ${inside.length} bodies, ${cells * nav.cell ** 2} m2 of standing water, lowest `
      + `${Math.min(...inside.map((b) => b.minGround)).toFixed(2)} m, ${open.length} of ${speeds.length} cells drivable, median ${median(open).toFixed(2)} m/s`);
    assert.ok(cells * nav.cell ** 2 >= 40, `pool ${k}: only ${cells * nav.cell ** 2} m2 of standing water`);
    assert.ok(open.length >= 0.9 * speeds.length, `pool ${k}: ${open.length} of ${speeds.length} cells drivable`);
    assert.ok(median(open) <= 5.5, `pool ${k}: slow going (median ${median(open).toFixed(2)} m/s)`);
  }
  assert.ok(report.length >= 3, `${report.length} inland bodies: the pools and the stream above the Ford`);
});

test('island_03: the Tableland stands 10 to 12 m above its foot and is reached only by its two ramps, each 16 % at most', async () => {
  const { level, navs } = await island();
  const t = plateauRise(level, TABLELAND, 8);
  console.log(`# the Tableland's top ${t.top.toFixed(1)} m, ${t.rise.toFixed(1)} m above its foot`);
  assert.ok(t.rise >= 10 && t.rise <= 12, `the top stands ${t.rise.toFixed(1)} m above its foot`);
  for (const [name, nav] of navs) {
    const top = regionAt(nav, TABLELAND.x, TABLELAND.z);
    assert.ok(top > 0 && top === regionAt(nav, level.bases[0].x, level.bases[0].z), `${name}: the top is reached from the bases`);
    const cut = variant(nav, (c) => { for (const r of RAMP_CUTS) blockCircle(c, r.x, r.z, RAMP_CUT); });
    const alone = regionAt(cut, TABLELAND.x, TABLELAND.z);
    assert.ok(alone > 0, 'the top itself stays drivable');
    for (const b of level.bases) assert.notEqual(alone, regionAt(cut, b.x, b.z), `${name}: with the ramps closed the top is cut off from the ${b.kind} base`);
    let cells = 0;
    for (const r of cut.region) if (r === alone) cells++;
    console.log(`# ${name}: the cut-off top ${cells * cut.cell ** 2} m2`);
    assert.ok(cells * cut.cell ** 2 > 1200, `${name}: the cut-off top is the whole top (${cells * cut.cell ** 2} m2)`);
    for (let i = 0; i < RAMP_CUTS.length; i++) {
      const one = variant(nav, (c) => RAMP_CUTS.forEach((r, k) => { if (k !== i) blockCircle(c, r.x, r.z, RAMP_CUT); }));
      assert.equal(regionAt(one, TABLELAND.x, TABLELAND.z), regionAt(one, RAMP_FEET[i].x, RAMP_FEET[i].z), `${name}: ramp ${i} alone joins its foot to the top`);
      assert.equal(regionAt(one, TABLELAND.x, TABLELAND.z), regionAt(one, level.bases[i].x, level.bases[i].z), `${name}: and its base`);
    }
    // Closing each tread halfway up (just the tread, RAMP_MID_CUT across) cuts the top off as
    // well: nothing climbs onto a ramp's upper half from its sides, so a ramp is entered only
    // at its foot.
    const mid = variant(nav, (c) => { for (const r of RAMP_MIDS) blockCircle(c, r.x, r.z, RAMP_MID_CUT); });
    const high = regionAt(mid, TABLELAND.x, TABLELAND.z);
    for (const b of level.bases) assert.notEqual(high, regionAt(mid, b.x, b.z), `${name}: with each tread closed halfway up the top is cut off from the ${b.kind} base`);
    for (let i = 0; i < RAMP_MIDS.length; i++) {
      const up = variant(nav, (c) => RAMP_MIDS.forEach((r, k) => { if (k !== i) blockCircle(c, r.x, r.z, RAMP_MID_CUT); }));
      assert.equal(regionAt(up, TABLELAND.x, TABLELAND.z), regionAt(up, level.bases[0].x, level.bases[0].z), `${name}: ramp ${i}'s tread alone still joins the top to the bases`);
    }
  }
  for (let i = 0; i < RAMPS.length; i++) {
    const pts = dense(RAMPS[i]), h = pts.map((p) => sampleHeight(level, p.x, p.z));
    let worst = 0;
    for (let k = 4; k < h.length; k++) worst = Math.max(worst, Math.abs(h[k] - h[k - 4]) / 4);
    console.log(`# ramp ${i}: ${(100 * worst).toFixed(1)} % at its steepest, from ${h[0].toFixed(1)} to ${h[h.length - 1].toFixed(1)} m`);
    assert.ok(worst <= 0.16, `ramp ${i} climbs ${(100 * worst).toFixed(1)} %`);
  }
});

test('fair: each base is as far (within 5 %) from the capture ring, its ramp and each crossing', async () => {
  const { level, navs } = await island();
  const bay = level.bases.find((b) => b.kind === 'bay'), massif = level.bases.find((b) => b.kind === 'massif');
  const pairs = [
    ['the capture ring', CAPTURE, CAPTURE],
    ['its own ramp foot', RAMP_FEET[0], RAMP_FEET[1]],
    ['the near end of the north / south crossing', BRIDGE_WEST, FORD_EAST],
    ['the near bank of the south / north crossing', FORD_WEST, BRIDGE_EAST],
  ];
  for (const [name, nav] of navs) {
    for (const [what, a, b] of pairs) {
      const ta = findNavPath(nav, bay, a)?.cost ?? Infinity, tb = findNavPath(nav, massif, b)?.cost ?? Infinity;
      console.log(`# ${name}: to ${what}: bay ${ta.toFixed(1)} s, massif ${tb.toFixed(1)} s`);
      assert.ok(Number.isFinite(ta) && Number.isFinite(tb), `${name}: both bases reach ${what}`);
      assert.ok(Math.max(ta, tb) / Math.min(ta, tb) <= 1.05, `${name}: to ${what} ${ta.toFixed(1)} s and ${tb.toFixed(1)} s`);
    }
  }
});

test('island_03: twins mirror about (225, 140) within 10 m', async () => {
  const { level } = await island();
  const pairs = [];
  // Each wood: the trees of its family within 30 m of the design point.
  const wood = (w) => level.props.filter((p) => p.kind.startsWith(w.family) && Math.hypot(p.x - w.x, p.z - w.z) < 30);
  const ww = wood(WOODS.westwood), ew = wood(WOODS.eastwood);
  console.log(`# Westwood ${ww.length} trees, Eastwood ${ew.length}`);
  assert.ok(ww.length >= 50 && ew.length >= 50 && Math.max(ww.length, ew.length) / Math.min(ww.length, ew.length) < 1.25,
    `Westwood ${ww.length} and Eastwood ${ew.length} trees`);
  pairs.push(['Westwood / Eastwood', centre(ww), centre(ew)]);
  pairs.push(['Ford / Old Bridge', FORD, level.props.find((p) => p.kind === 'bridge_old')]);
  const hi = centroidAbove(level, { x0: 170, x1: 280, z0: 95, z1: 185 }, 9);
  pairs.push(['the Tableland about itself', hi, hi]); // its high ground's centre lies on the centre
  for (const kind of ['resource', 'build_pad']) {
    const sites = level.sites.filter((s) => s.kind === kind);
    for (const s of sites.filter((q) => q.x < CENTRE.x)) {
      const m = twin(s);
      const other = sites.filter((q) => q.x > CENTRE.x).sort((p, q) => Math.hypot(p.x - m.x, p.z - m.z) - Math.hypot(q.x - m.x, q.z - m.z))[0];
      pairs.push([`${kind} (${s.x}, ${s.z})`, s, other]);
    }
  }
  for (const [name, a, b] of pairs) {
    const m = twin(a), d = Math.hypot(m.x - b.x, m.z - b.z);
    assert.ok(d <= 10, `${name}: the twin of (${a.x.toFixed(0)}, ${a.z.toFixed(0)}) lies ${d.toFixed(1)} m from (${b.x.toFixed(0)}, ${b.z.toFixed(0)})`);
  }
});

test('island_03: trees by family: every wood is at least 90% one family, Westwood tall pines, Eastwood round-crowned', async () => {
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
  assert.ok(counted >= 4, `${counted} woods`);
  assert.deepEqual(bad, [], 'mixed woods');
  for (const [name, w] of Object.entries(WOODS)) {
    const near = level.props.filter((p) => p.kind.startsWith('pine_') && Math.hypot(p.x - w.x, p.z - w.z) < 30);
    const own = near.filter((p) => p.kind.startsWith(w.family)).length;
    assert.ok(near.length >= 50, `${near.length} trees in ${name}`);
    assert.ok(own / near.length >= 0.95, `${name}: ${own} of ${near.length} trees are ${w.family}`);
  }
});

test('island_03: each wood hides two or three tanks: a drivable clearing inside it, reached from outside', async () => {
  const { level, nav } = await island();
  for (const [name, w] of Object.entries(WOODS)) {
    // The clearing: the drivable cells within 9 m of the wood's centre that no tree stands
    // within 4 m of, joined to the bases' region.
    const pines = level.props.filter((p) => p.kind.startsWith('pine_') && Math.hypot(p.x - w.x, p.z - w.z) < 40);
    let open = 0;
    const base = regionAt(nav, level.bases[0].x, level.bases[0].z);
    for (let z = w.z - 9; z <= w.z + 9; z += nav.cell) for (let x = w.x - 9; x <= w.x + 9; x += nav.cell) {
      if (Math.hypot(x - w.x, z - w.z) > 9 || speedAt(nav, x, z) <= 0 || regionAt(nav, x, z) !== base) continue;
      if (pines.every((p) => Math.hypot(p.x - x, p.z - z) > 4)) open++;
    }
    const area = open * nav.cell ** 2;
    const ring = pines.filter((p) => { const d = Math.hypot(p.x - w.x, p.z - w.z); return d > 6 && d < 24; }).length;
    console.log(`# ${name}: ${area} m2 open under cover in its middle, ${ring} trees round it`);
    assert.ok(area >= 3 * 4 * 6, `${name}: ${area} m2 of drivable room in its middle (three tanks need about 72)`);
    assert.ok(ring >= 30, `${name}: ${ring} trees round its middle`);
  }
});

test('island_03: sites by role: 2 build pads per base, the capture ring at the tower on the Tableland, a resource site by each wood', async () => {
  const { level } = await island();
  const kinds = (k) => level.sites.filter((s) => s.kind === k);
  assert.equal(level.sites.length, 7, 'the 7 sites of the design');
  for (const b of level.bases) {
    const near = kinds('build_pad').filter((s) => level.bases.every((o) => Math.hypot(s.x - b.x, s.z - b.z) <= Math.hypot(s.x - o.x, s.z - o.z)));
    assert.equal(near.length, 2, `2 build pads by the ${b.kind} base`);
    for (const s of near) assert.ok(Math.hypot(s.x - b.x, s.z - b.z) < 50 && s.r >= 7 && s.r <= 9, `build pad (${s.x}, ${s.z}) r ${s.r} near its base`);
  }
  const cap = kinds('capture');
  assert.equal(cap.length, 1);
  assert.equal(cap[0].r, 12.5);
  const tower = level.props.filter((p) => p.kind === 'ruin_tower');
  assert.equal(tower.length, 1, 'one signal tower ruin');
  assert.ok(Math.hypot(tower[0].x - cap[0].x, tower[0].z - cap[0].z) < cap[0].r + 8, 'the capture ring lies at the tower');
  assert.ok(sampleHeight(level, cap[0].x, cap[0].z) > 10, 'the capture ring lies on the Tableland');
  const res = kinds('resource');
  assert.equal(res.length, 2, 'one resource site per side');
  for (const [name, w] of Object.entries(WOODS)) {
    assert.equal(res.filter((q) => Math.hypot(q.x - w.x, q.z - w.z) < 40).length, 1, `a resource site by ${name}`);
  }
  assert.ok(res.some((q) => q.x < CENTRE.x) && res.some((q) => q.x > CENTRE.x), 'one on each side');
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

test('island_03: no site or base hides behind the Tableland', async () => {
  const { level } = await island();
  const dir = { x: 0, y: Math.sin((50 * Math.PI) / 180), z: Math.cos((50 * Math.PI) / 180) };
  for (const s of [...level.sites, ...level.bases]) {
    const o = { x: s.x, y: sampleHeight(level, s.x, s.z) + 1, z: s.z };
    const hit = raycastLevel(level, o, dir, 60);
    assert.equal(hit, null, `${s.kind} (${s.x}, ${s.z}) is hidden from the camera by the ground at (${hit?.x.toFixed(0)}, ${hit?.z.toFixed(0)})`);
  }
});

/** Drives a tank from base to base and back on `nav`; returns the seconds each way. */
function drive(level, nav, label) {
  const [a, b] = [level.bases.find((s) => s.kind === 'bay'), level.bases.find((s) => s.kind === 'massif')];
  const g = soloTank(level, nav);
  const out = [];
  for (const goal of [b, a]) {
    assert.equal(orderMove(g, goal.x, goal.z).ok, true, `${label}: a route to the ${goal.kind} base`);
    let steps = 0;
    for (; steps < 30 * 600 && g.tank.path; steps++) {
      stepGame(g);
      assert.ok(speedAt(nav, g.tank.x, g.tank.z) > 0, `${label}: off drivable ground at (${g.tank.x.toFixed(1)}, ${g.tank.z.toFixed(1)})`);
    }
    assert.equal(g.tank.path, null, `${label}: the tank arrives at the ${goal.kind} base`);
    assert.ok(Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) < 0.3);
    out.push(steps / 30);
  }
  return out;
}

test('island_03: a tank drives base to base and back along every route, on drivable ground', async () => {
  const { level, nav } = await island();
  for (const route of ['north', 'centre', 'south']) {
    const s = drive(level, only(nav, [route]), `${route} route`);
    console.log(`# ${route} route: ${s.map((t) => t.toFixed(0)).join(' s and ')} s`);
    assert.ok(Math.abs(s[0] - s[1]) / Math.min(...s) <= 0.1, `${route} route: ${s[0].toFixed(0)} s out, ${s[1].toFixed(0)} s back`);
  }
  const s = drive(level, nav, 'all routes open');
  console.log(`# fastest: ${s.map((t) => t.toFixed(0)).join(' s and ')} s`);
});

test('island_03: every prop stands on the ground within 0.02 m (the bridge 5 cm above its strip)', async () => {
  const { level } = await island();
  for (const p of level.props) {
    const lift = p.kind === 'bridge_old' ? 0.05 : 0;
    const d = Math.abs(p.y - lift - sampleHeight(level, p.x, p.z));
    assert.ok(d < 0.02, `prop ${p.id} (${p.kind}) at y ${p.y}, ground ${sampleHeight(level, p.x, p.z)}`);
  }
});

test('island_03: no pine stands at the waterline, in mud, on a face or inside a rock or a hut', async () => {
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

test('island_03: the fisherman\'s hut stands on the bay\'s shore by the bay base', async () => {
  const { level } = await island();
  const fisher = level.props.filter((p) => p.kind === 'hut_fisher');
  assert.equal(fisher.length, 1);
  const bay = level.bases.find((b) => b.kind === 'bay');
  assert.ok(Math.hypot(fisher[0].x - bay.x, fisher[0].z - bay.z) < 50 && fisher[0].y > 0.5, 'the fisherman\'s hut near the bay base, dry');
});

test('island_03: no 20 x 20 m window of open land is empty (C4, 1 m step)', async () => {
  const { level } = await island();
  const { windows, empty } = emptyWindows(level);
  console.log(`# ${windows} open windows, ${empty.length} empty`);
  assert.ok(windows > 1000, `${windows} open windows: the scan sees the island`);
  assert.deepEqual(empty.slice(0, 20), [], `${empty.length} empty 20 x 20 m windows of open land`);
});

test('island_03: the shore map: the bay and the open sea read as sea, the stream and the gorge as land', async () => {
  const { level } = await island();
  const s = level.shore;
  const at = (x, z) => s.data[Math.round((z - level.minZ) / s.cell) * s.nx + Math.round((x - level.minX) / s.cell)];
  assert.ok(at(10, 10) < 128, 'the open sea is sea');
  assert.ok(sampleHeight(level, 63, 137) < -3 && at(63, 137) < 128, 'the bay is deep sea');
  let inland = 0, wrong = 0;
  for (const line of [STREAM.slice(0, 6), GORGE.slice(0, 6)]) {
    for (const p of dense(line)) {
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
        if (sampleHeight(level, p.x + dx, p.z + dz) >= -0.05) continue;
        inland++;
        if (at(p.x + dx, p.z + dz) < 128) wrong++;
      }
    }
  }
  assert.ok(inland > 100, `${inland} stream and gorge samples under the water`);
  assert.equal(wrong, 0, `${wrong} of ${inland} inland water samples read as sea`);
});
