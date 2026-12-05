// island_02, the small island (levels/island_02/build.py; the design in
// docs/superpowers/specs/2026-12-03-island-02-small-level-design.md): it loads, passes the level
// check, is about half island 01's length with a quarter of its props, three routes (north,
// centre, south) each join the bases alone, the north route crosses the gorge on the Old
// Bridge and the south route the stream at the Ford (the quicker ways: since polish task 18 a
// tank may also wade them slowly where the banks allow), the Tableland stands at 14 m and is
// reached only by its two ramps (16 % at most, entered at their feet and never up their sides),
// the bases are equally far (within 5 %) from the capture ring, the ramps and the crossings, the
// twins mirror about the centre, every wood is one tree family (Westwood tall pines, Eastwood
// round-crowned), the sites are where the design wants them, and a tank drives base to base
// along every route.
//
// Water is judged by body (navgrid.js waterBodies): a body that touches the sea blocks, any
// other is inland water, drivable, slowly (standing water in mud at 2 m/s, deeper water down to
// 1.2 m/s; polish task 18, before which a body dipping below -0.25 m blocked). The stream's and
// the gorge's beds and the mire's pools are still checked as the design built them.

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

const NAME = 'island_02';

// The level design (build.py says the same). Half-turn symmetry about CENTRE.
const CENTRE = { x: 320, z: 190 };
const twin = (p) => ({ x: 2 * CENTRE.x - p.x, z: 2 * CENTRE.z - p.z });
// The routes' gates: cross-sections of the island where the north, centre and south routes pass
// at about these z. x 200 lies between the bases' trunks and the crossings, x 320 at the
// Tableland; the east gate is the west gate turned (the north route's twin is the south route).
const WEST_GATE = { x: 200, north: 112, centre: 201, south: 266 };
const SECTIONS = [
  WEST_GATE,
  { x: 320, north: 110, centre: 192, south: 270 },
  { x: twin(WEST_GATE).x, north: 2 * CENTRE.z - WEST_GATE.south, centre: 2 * CENTRE.z - WEST_GATE.centre,
    south: 2 * CENTRE.z - WEST_GATE.north },
];
const GAP = 12;
const BRIDGE = { x: 400, z: 106, half: 11 }; // the Old Bridge's deck, along x
const FORD = { x: 240, z: 274 }; // its twin
const BRIDGE_BOX = { x0: BRIDGE.x - BRIDGE.half - 2, x1: BRIDGE.x + BRIDGE.half + 2, z0: BRIDGE.z - 5, z1: BRIDGE.z + 5 };
const FORD_BOX = { x0: FORD.x - 9, x1: FORD.x + 9, z0: FORD.z - 7, z1: FORD.z + 7 };
// Twin points on the near bank of each crossing (where the roads end), for fairness.
const BRIDGE_WEST = { x: 384, z: 106 }, FORD_EAST = twin(BRIDGE_WEST);
const FORD_WEST = { x: 224, z: 274 }, BRIDGE_EAST = twin(FORD_WEST);
// The stream from its spring under the Tableland's south face to the sea, and the gorge (its
// twin line) from inside the north rim to the sea (build.py STREAM, GORGE).
const STREAM = [[300, 236], [287, 244], [272, 250], [258, 254], [247, 260], [242, 267], [240, 274], [239, 284],
  [238, 298], [237, 312], [236, 328]].map(([x, z]) => ({ x, z }));
const GORGE = STREAM.map(twin);
const MIRE = { x: 292, z: 253, rx: 34, rz: 13 };
const SPRING = 14; // metres from a line's start to its first deep water (the face or rim above it)
const TABLELAND = { x: 320, z: 190, top: { x0: 292, x1: 348, z0: 170, z1: 212 }, ring: [72, 88] };
// Where closing a RAMP_CUT circle cuts each ramp (high up, where the spur turns onto the top),
// each ramp's foot, and the ramps' centre lines (build.py RAMP_W and its twin).
const RAMP_W = [[255, 236], [262, 209], [266, 185], [270, 167], [277, 158], [288, 162], [298, 170]].map(([x, z]) => ({ x, z }));
const RAMPS = [RAMP_W, RAMP_W.map(twin)];
const RAMP_CUTS = [{ x: 278, z: 160 }, twin({ x: 278, z: 160 })];
const RAMP_CUT = 12;
const RAMP_FEET = [RAMP_W[0], twin(RAMP_W[0])];
// The built treads (build.py's table["ramps"], every 4th node, about 4 m apart; the east tread
// lies up to 1.2 m off the west one's twin). Along each tread, from where it stands RAMP_SIDE_RISE
// above its foot to the bend onto the top (RAMP_BEND), closing the tread with a RAMP_SIDE_CUT
// circle cuts the top off: nothing climbs onto a ramp from its sides. Past the bend the tread
// widens into the top's mouth, which the RAMP_CUTS close.
const TREADS = [
  [[255, 236], [256.1, 232.2], [257.3, 228.4], [258.4, 224.6], [259.4, 220.7], [260.4, 216.9], [261.4, 213], [262.3, 209.2],
    [263, 205.2], [263.5, 201.3], [263.9, 197.3], [264.3, 193.4], [264.8, 189.4], [265.7, 185.5], [266.9, 181.7], [268, 177.9],
    [268.8, 174], [269.7, 170.2], [271, 166.6], [272.7, 163.1], [274.8, 160], [277.9, 157.9]],
  [[385, 144], [383.9, 147.8], [382.7, 151.6], [381.7, 155.4], [380.7, 159.3], [379.7, 163.1], [379, 167.1], [378.5, 171],
    [377.9, 174.9], [377.2, 178.8], [376.5, 182.7], [375.7, 186.6], [374.8, 190.5], [374.1, 194.4], [373.7, 198.4], [373.3, 202.3],
    [372.7, 206.3], [371.7, 210.2], [370.4, 214], [368.6, 217.7], [366, 220.9], [362, 222.4]],
].map((line) => line.map(([x, z]) => ({ x, z })));
const RAMP_BEND = 19;
const RAMP_SIDE_RISE = 3;
const RAMP_SIDE_CUT = 6;
const WOODS = { westwood: { x: 168, z: 252, family: 'pine_tall_' }, eastwood: { x: 472, z: 128, family: 'pine_dense_' } };
const CAPTURE = { x: 320, z: 192 };

let cached = null;
/**
 * The level and its grid, read once. `navs` lists the grids the route, crossing and fairness
 * tests run on: the one grid now that the water rule is in navgrid.js (before it, a stand-in
 * for the coming rule ran beside it).
 */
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

test('island_02: the level folder loads and names two bases, a bay and a massif', async () => {
  const { meta, level } = await island();
  assert.equal(meta.name, NAME);
  assert.deepEqual(meta.size, [640, 380]);
  assert.deepEqual(level.bases.map((b) => b.kind).sort(), ['bay', 'massif']);
  assert.ok(level.view && level.view.width === 130, 'an opening view, at the default width');
});

test('island_02: passes the level check', async () => {
  const { level, nav } = await island();
  assert.deepEqual(checkLevel(level, nav), []);
});

test('island_02: about 550 x 290 m of land, the bay base at one end and the massif base at the other', async () => {
  const { level } = await island();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, cells = 0;
  for (let z = level.minZ; z <= level.minZ + level.depth; z += 2) {
    for (let x = level.minX; x <= level.minX + level.width; x += 2) {
      if (sampleHeight(level, x, z) > 0) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); cells++; }
    }
  }
  const length = maxX - minX, depth = maxZ - minZ;
  console.log(`# land ${length} x ${depth} m, ${cells * 4} m2`);
  assert.ok(length >= 500 && length <= 600, `the land is ${length} m long`);
  assert.ok(depth >= 260 && depth <= 320, `the land is ${depth} m deep`);
  const bay = level.bases.find((b) => b.kind === 'bay'), massif = level.bases.find((b) => b.kind === 'massif');
  assert.ok(bay.x < minX + 0.2 * length && massif.x > maxX - 0.2 * length, `bases at x ${bay.x} and ${massif.x}`);
});

test('island_02: island 01\'s density on less land: at most 45 % of its props, about 600 trees', async () => {
  const { level } = await island();
  const pines = level.props.filter((p) => p.kind.startsWith('pine_'));
  console.log(`# ${level.props.length} props, ${pines.length} pines (${pines.filter((p) => p.kind.startsWith('pine_tall_')).length} tall)`);
  // The land is about 40 % of island 01's (130,000 m2 against about 330,000), and the detail
  // (tufts, stones, pebbles) keeps island 01's density, so the props scale with the land.
  assert.ok(level.props.length >= 3000 && level.props.length <= 0.45 * 12953, `${level.props.length} props`);
  assert.ok(pines.length >= 500 && pines.length <= 700, `${pines.length} pines`);
});

test('island_02: three routes: with the island closed at its three gates except a gap round one route, each route alone joins the bases', async () => {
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

test('island_02: the north route crosses the gorge at the Old Bridge, the quicker way', async () => {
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

test('island_02: the south route crosses the stream at the Ford, the quicker way, a shallow crossing at mud speed', async () => {
  const { level, navs } = await island();
  const crest = [];
  for (let dx = -3; dx <= 3; dx += 1) crest.push(sampleHeight(level, FORD.x + dx, FORD.z));
  const mid = median(crest);
  assert.ok(mid > WATER_LEVEL + 0.05 && mid < 0.7, `the ford's crest at ${mid.toFixed(2)} m, above the water level`);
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

test('island_02: the stream and the gorge stay deep from their first water to the sea; the mire is shallow, slow and stands apart', async () => {
  const { level, nav } = await island();
  // The beds: from SPRING metres below the line's start (the stream's spring under the
  // Tableland's face, the gorge's head in the rim) to the sea, except at the crossings.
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
    assert.ok(checked > 60, `${checked} m of the ${name} checked`);
    // Every body of water along it (the spring's pool too) is deep somewhere or joins the sea:
    // inland, a tank wades it at the deep water's speed (polish task 18; before, it blocked).
    for (const k of touched) {
      assert.ok(bodies[k].sea || bodies[k].minGround <= -0.45, `a body of water along the ${name} only ${bodies[k].minGround.toFixed(2)} m deep`);
    }
  }
  // Every water body in the mire (away from the stream's channel) is shallow, inland and not
  // joined to the stream.
  const inMire = (x, z) => Math.hypot((x - MIRE.x) / MIRE.rx, (z - MIRE.z) / MIRE.rz) < 1.3;
  const stream = dense(STREAM);
  const nearStream = (x, z, r) => stream.some((p) => Math.hypot(p.x - x, p.z - z) < r);
  let pools = 0, lowest = Infinity;
  for (const body of bodies) {
    const pts = Array.from(body.cells, (o) => ({ x: nav.minX + (o % nav.nx) * nav.cell, z: nav.minZ + Math.floor(o / nav.nx) * nav.cell }));
    if (!pts.some((p) => inMire(p.x, p.z) && !nearStream(p.x, p.z, 8))) continue;
    pools++;
    lowest = Math.min(lowest, body.minGround);
    assert.ok(!body.sea, 'a mire pool joined to the sea');
    assert.ok(body.minGround >= -0.1, `a mire pool dips to ${body.minGround.toFixed(2)} m`);
    assert.ok(!pts.some((p) => nearStream(p.x, p.z, 3)), 'a mire pool joined to the stream');
  }
  console.log(`# ${pools} standing pools in the mire, the deepest to ${lowest.toFixed(2)} m`);
  // The mire itself is drivable and slow (mud).
  const { navs } = await island();
  for (const [name, g] of navs) {
    const speeds = [];
    for (let z = MIRE.z - MIRE.rz; z <= MIRE.z + MIRE.rz; z += 2) for (let x = MIRE.x - MIRE.rx; x <= MIRE.x + MIRE.rx; x += 2) {
      if (Math.hypot((x - MIRE.x) / MIRE.rx, (z - MIRE.z) / MIRE.rz) < 0.6 && !nearStream(x, z, 6)) speeds.push(speedAt(g, x, z));
    }
    const open = speeds.filter((v) => v > 0);
    console.log(`# ${name}: the mire ${open.length} of ${speeds.length} cells drivable, median ${median(open).toFixed(2)} m/s`);
    assert.ok(open.length >= 0.8 * speeds.length, `${name}: ${open.length} of ${speeds.length} mire cells drivable`);
    assert.ok(median(open) <= 5.5, `${name}: the mire is slow (median ${median(open).toFixed(2)} m/s)`);
  }
});

test('island_02: the Tableland stands 14 m high and is reached only by its two ramps, each 16 % at most', async () => {
  const { level, navs } = await island();
  const t = plateauRise(level, TABLELAND, 8);
  console.log(`# the Tableland's top ${t.top.toFixed(1)} m, ${t.rise.toFixed(1)} m above its foot`);
  assert.ok(t.top >= 12.5 && t.top <= 15.5, `the top's median is ${t.top.toFixed(1)} m`);
  assert.ok(t.rise >= 9, `the top stands ${t.rise.toFixed(1)} m above its foot`);
  for (const [name, nav] of navs) {
    const top = regionAt(nav, TABLELAND.x, TABLELAND.z);
    assert.ok(top > 0 && top === regionAt(nav, level.bases[0].x, level.bases[0].z), `${name}: the top is reached from the bases`);
    const cut = variant(nav, (c) => { for (const r of RAMP_CUTS) blockCircle(c, r.x, r.z, RAMP_CUT); });
    const alone = regionAt(cut, TABLELAND.x, TABLELAND.z);
    assert.ok(alone > 0, 'the top itself stays drivable');
    for (const b of level.bases) assert.notEqual(alone, regionAt(cut, b.x, b.z), `${name}: with the ramps closed the top is cut off from the ${b.kind} base`);
    let cells = 0;
    for (const r of cut.region) if (r === alone) cells++;
    assert.ok(cells * cut.cell ** 2 > 3000, `${name}: the cut-off top is the whole top (${cells * cut.cell ** 2} m2)`);
    for (let i = 0; i < RAMP_CUTS.length; i++) {
      const one = variant(nav, (c) => RAMP_CUTS.forEach((r, k) => { if (k !== i) blockCircle(c, r.x, r.z, RAMP_CUT); }));
      assert.equal(regionAt(one, TABLELAND.x, TABLELAND.z), regionAt(one, RAMP_FEET[i].x, RAMP_FEET[i].z), `${name}: ramp ${i} alone joins its foot to the top`);
      assert.equal(regionAt(one, TABLELAND.x, TABLELAND.z), regionAt(one, level.bases[i].x, level.bases[i].z), `${name}: and its base`);
    }
  }
  // Access along the whole climb of each ramp, not only at its mouth: with the other ramp's
  // mouth closed, closing this tread at any point of its climb cuts the top off.
  for (const [name, nav] of navs) {
    for (let i = 0; i < TREADS.length; i++) {
      const foot = sampleHeight(level, TREADS[i][0].x, TREADS[i][0].z);
      const other = RAMP_CUTS[1 - i];
      let cuts = 0;
      for (let k = 0; k <= RAMP_BEND; k++) {
        const p = TREADS[i][k];
        if (sampleHeight(level, p.x, p.z) - foot < RAMP_SIDE_RISE) continue;
        const v = variant(nav, (c) => { blockCircle(c, other.x, other.z, RAMP_CUT); blockCircle(c, p.x, p.z, RAMP_SIDE_CUT); });
        const high = regionAt(v, TABLELAND.x, TABLELAND.z);
        for (const b of level.bases) {
          assert.notEqual(high, regionAt(v, b.x, b.z), `${name}: ramp ${i} closed at (${p.x}, ${p.z}) still lets the ${b.kind} base onto the top: a way up its side`);
        }
        cuts++;
      }
      assert.ok(cuts >= 10, `${name}: ramp ${i}'s climb was closed at ${cuts} points`);
    }
  }
  // The ramps' grade over 4 m along their centre lines.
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

test('island_02: twins mirror about (320, 190) within 15 m', async () => {
  const { level } = await island();
  const pairs = [];
  // Each wood: the trees of its family within 40 m of the design point.
  const wood = (w) => level.props.filter((p) => p.kind.startsWith(w.family) && Math.hypot(p.x - w.x, p.z - w.z) < 40);
  const ww = wood(WOODS.westwood), ew = wood(WOODS.eastwood);
  console.log(`# Westwood ${ww.length} trees, Eastwood ${ew.length}`);
  assert.ok(ww.length >= 60 && ew.length >= 60 && Math.max(ww.length, ew.length) / Math.min(ww.length, ew.length) < 1.25,
    `Westwood ${ww.length} and Eastwood ${ew.length} trees`);
  pairs.push(['Westwood / Eastwood', centre(ww), centre(ew)]);
  pairs.push(['Ford / Old Bridge', FORD, level.props.find((p) => p.kind === 'bridge_old')]);
  const box = { x0: 250, x1: 390, z0: 130, z1: 250 };
  const hi = centroidAbove(level, box, 11);
  pairs.push(['the Tableland about itself', hi, hi]); // its high ground's centre lies on the centre
  const huts = level.props.filter((p) => p.kind === 'hut_woodcutter');
  pairs.push(["woodcutter's huts", huts[0], huts[1]]);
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
    assert.ok(d <= 15, `${name}: the twin of (${a.x.toFixed(0)}, ${a.z.toFixed(0)}) lies ${d.toFixed(1)} m from (${b.x.toFixed(0)}, ${b.z.toFixed(0)})`);
  }
});

test('island_02: trees by family: every wood is at least 90% one family, Westwood tall pines, Eastwood round-crowned', async () => {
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
  assert.ok(counted >= 6, `${counted} woods`);
  assert.deepEqual(bad, [], 'mixed woods');
  for (const [name, w] of Object.entries(WOODS)) {
    const near = level.props.filter((p) => p.kind.startsWith('pine_') && Math.hypot(p.x - w.x, p.z - w.z) < 35);
    const own = near.filter((p) => p.kind.startsWith(w.family)).length;
    assert.ok(near.length >= 40, `${near.length} trees in ${name}`);
    assert.ok(own / near.length >= 0.95, `${name}: ${own} of ${near.length} trees are ${w.family}`);
  }
});

test('island_02: sites by role: 2 build pads per base, the capture ring at the tower on the Tableland, a resource site by each wood and at each of the Tableland\'s feet', async () => {
  const { level } = await island();
  const kinds = (k) => level.sites.filter((s) => s.kind === k);
  assert.equal(level.sites.length, 9, 'the 9 sites of the design');
  for (const b of level.bases) {
    const near = kinds('build_pad').filter((s) => level.bases.every((o) => Math.hypot(s.x - b.x, s.z - b.z) <= Math.hypot(s.x - o.x, s.z - o.z)));
    assert.equal(near.length, 2, `2 build pads by the ${b.kind} base`);
    for (const s of near) assert.ok(Math.hypot(s.x - b.x, s.z - b.z) < 80 && s.r >= 7 && s.r <= 9, `build pad (${s.x}, ${s.z}) r ${s.r} near its base`);
  }
  const cap = kinds('capture');
  assert.equal(cap.length, 1);
  assert.equal(cap[0].r, 12.5);
  const tower = level.props.filter((p) => p.kind === 'ruin_tower');
  assert.equal(tower.length, 1, 'one signal tower ruin');
  assert.ok(Math.hypot(tower[0].x - cap[0].x, tower[0].z - cap[0].z) < cap[0].r + 8, 'the capture ring lies at the tower');
  assert.ok(sampleHeight(level, cap[0].x, cap[0].z) > 12, 'the capture ring lies on the Tableland');
  const res = kinds('resource');
  assert.equal(res.length, 4);
  const used = new Set();
  const take = (what, ok) => {
    const s = res.find((q) => !used.has(q) && ok(q));
    assert.ok(s, `a resource site ${what}`);
    used.add(s);
  };
  for (const [name, w] of Object.entries(WOODS)) take(`by ${name}`, (q) => Math.hypot(q.x - w.x, q.z - w.z) < 50);
  for (const k of [1, 2]) {
    take(`at the Tableland's foot (${k})`, (q) => {
      const d = Math.hypot(q.x - TABLELAND.x, q.z - TABLELAND.z);
      return d > 70 && d < 110 && sampleHeight(level, q.x, q.z) < 7;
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

test('island_02: no site or base hides behind the Tableland', async () => {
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

test('island_02: a tank drives base to base and back along every route, on drivable ground', async () => {
  const { level, nav } = await island();
  const deckY = level.props.find((p) => p.kind === 'bridge_old').y;
  for (const route of ['north', 'centre', 'south']) {
    const s = drive(level, only(nav, [route]), `${route} route`);
    console.log(`# ${route} route: ${s.map((t) => t.toFixed(0)).join(' s and ')} s`);
  }
  const s = drive(level, nav, 'all routes open');
  console.log(`# fastest: ${s.map((t) => t.toFixed(0)).join(' s and ')} s`);
  assert.ok(deckY > 0);
});

test('island_02: every prop stands on the ground within 0.02 m (the bridge 5 cm above its strip)', async () => {
  const { level } = await island();
  for (const p of level.props) {
    const lift = p.kind === 'bridge_old' ? 0.05 : 0;
    const d = Math.abs(p.y - lift - sampleHeight(level, p.x, p.z));
    assert.ok(d < 0.02, `prop ${p.id} (${p.kind}) at y ${p.y}, ground ${sampleHeight(level, p.x, p.z)}`);
  }
});

test('island_02: no pine stands at the waterline, in mud, on a face or inside a rock or a hut', async () => {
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

test('island_02: a woodcutter\'s hut stands in a clearing in each wood, the fisherman\'s hut on the bay\'s shore', async () => {
  const { level } = await island();
  const huts = level.props.filter((p) => p.kind === 'hut_woodcutter');
  assert.equal(huts.length, 2);
  for (const [name, w] of Object.entries(WOODS)) {
    const h = huts.find((q) => Math.hypot(q.x - w.x, q.z - w.z) < 40);
    assert.ok(h, `a woodcutter's hut in ${name}`);
    assert.equal(h.blocks, true);
    assert.ok(level.bases.every((b) => Math.hypot(h.x - b.x, h.z - b.z) > 50), 'away from the bases');
    assert.equal(level.props.filter((p) => p.kind.startsWith('pine_') && Math.hypot(p.x - h.x, p.z - h.z) < 9).length, 0, 'a clearing round the hut');
    const wood = level.props.filter((p) => p.kind.startsWith('pine_') && Math.hypot(p.x - h.x, p.z - h.z) < 30);
    assert.ok(wood.length >= 10, `${wood.length} pines round the hut in ${name}`);
    assert.ok(wood.every((p) => p.kind.startsWith(w.family)), `${name}'s hut stands among ${w.family}`);
  }
  const fisher = level.props.filter((p) => p.kind === 'hut_fisher');
  assert.equal(fisher.length, 1);
  const bay = level.bases.find((b) => b.kind === 'bay');
  assert.ok(Math.hypot(fisher[0].x - bay.x, fisher[0].z - bay.z) < 60 && fisher[0].y > 0.5, 'the fisherman\'s hut near the bay base, dry');
});

test('island_02: no 20 x 20 m window of open land is empty (C4, 1 m step)', async () => {
  const { level } = await island();
  const { windows, empty } = emptyWindows(level);
  console.log(`# ${windows} open windows, ${empty.length} empty`);
  assert.ok(windows > 2500, `${windows} open windows: the scan sees the island`);
  assert.deepEqual(empty.slice(0, 20), [], `${empty.length} empty 20 x 20 m windows of open land`);
});

test('island_02: the shore map: the bay and the open sea read as sea, the stream and the gorge as land', async () => {
  const { level } = await island();
  const s = level.shore;
  const at = (x, z) => s.data[Math.round((z - level.minZ) / s.cell) * s.nx + Math.round((x - level.minX) / s.cell)];
  assert.ok(at(10, 10) < 128, 'the open sea is sea');
  assert.ok(sampleHeight(level, 58, 188) < -3 && at(58, 188) < 128, 'the bay is deep sea');
  let inland = 0, wrong = 0;
  for (const line of [STREAM.slice(0, 8), GORGE.slice(0, 8)]) {
    for (const p of dense(line)) {
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
        if (sampleHeight(level, p.x + dx, p.z + dz) >= -0.05) continue;
        inland++;
        if (at(p.x + dx, p.z + dz) < 128) wrong++;
      }
    }
  }
  assert.ok(inland > 150, `${inland} stream and gorge samples under the water`);
  assert.equal(wrong, 0, `${wrong} of ${inland} inland water samples read as sea`);
});
