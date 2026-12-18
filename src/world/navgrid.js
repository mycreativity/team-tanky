// The navigation grid: where the tank can drive and how fast, derived from a Level
// (src/world/level.js): its height grid, its ground paint and its props.
//
// One square cell of NAV_CELL metres per grid node, centred on that node, so a cell covers
// node +- NAV_CELL / 2 on both axes. Node (ix, iz) sits at (minX + ix * NAV_CELL, minZ + iz * NAV_CELL),
// nx = floor(width / NAV_CELL) + 1. The cell containing a point is the nearest node; every
// lookup goes through cellIndex() so the tank, the router and segmentClear always agree.
// The nodes fall on nodes of the 0.5 m height and ground grids.
//
// A cell is water when the ground at its node is lower than WATER_LEVEL (0.3 m). Water cells
// joined side to side form a body of water. A body that reaches the sea (any of its nodes lies
// on sea in the level's shore map, which counts only water joined to the open sea, so its wet
// beach just above the surface belongs to the sea too) is the sea. A cell of the sea is blocked
// where its ground lies more than MAX_SHORE_DEPTH (0.2 m) below the sea surface (0 m); the
// shore above that drives (issue #34, the owner: "a tank does not break when it touches a
// little water"): the wet beach between 0 and 0.3 m as its ground, the shallow water below
// 0 m like inland water at no more than waterSpeed(ground), in full mud. Before #34 every cell
// of the sea blocked, which closed island_03's beach strip south-west of the massif base
// (x 300-340, z 224-230): there the tor's obstacles reach the wet beach. Every other body is inland water and drivable, slowly where
// water shows (polish task 18; before it, inland water with ground below -0.25 m blocked
// whole). Water shows in a cell of a body that holds mud (a cell with a mud weight above
// WET_MUD, 127, somewhere: the ground shader draws standing water on mud), and in any cell
// whose ground lies below the sea surface (0 m; the water plane shows there). Such a cell
// drives at no more than waterSpeed(ground): STANDING_WATER_SPEED (2 m/s, below mud's 2.5) on
// ground at or above 0 m, falling linearly with depth to DEEP_WATER_SPEED (1.2 m/s) at
// FULL_DEPTH (0.5 m, the streams' beds) and below. It counts as full mud (mud weight 255), so
// a tank in it gets muddy, leaves wet tracks (drive.js) and throws spray. A cell of a body
// without mud whose ground is at or above 0 m shows no water and drives as its ground. On
// island_01 the mire's pools (lowest node 0.00 m) are standing water in mud, and its stream,
// gorge and the mire's deep pool (beds at -0.5 m) are fords at 1.2 m/s wherever their banks
// are not too steep. A body is judged as a whole for mud, so a pool's cells with little mud
// are as slow as the rest. Bodies join only side to side; an inland body that touches the
// sea's water only at a corner stays open, which leaks no crossing, since segmentClear refuses
// a segment through the corner of a blocked cell. waterBodies lists the bodies; the level
// check (level_check.js, inland-water) keeps every inland body SEA_GAP cells away from the
// sea's water, so a small edit of the height cannot join a stream to the sea and close it.
// The cap is on the ground's speed: a tank kind's speed factor applies on top (drive.js,
// rules.js), so a light tank (factor 1.3) does about 2.6 m/s in standing water, as it does
// 3.25 m/s in mud. Light tanks are meant to be faster everywhere.
//
// A cell is blocked (speed 0) when
//   - sea: it belongs to a body of water that reaches the sea and its ground lies below
//     -MAX_SHORE_DEPTH (above);
//   - too steep: the slope of the height smoothed with a 4 m box (the mean over the square
//     of +- 2 m around a point), by central differences 1 m either side of the node, is
//     steeper than MAX_SLOPE_TAN;
//   - rock: the rock weight of the ground texel at the node is above 127.
// Otherwise its speed is the mean of GROUND_SPEED weighted by the other seven weights of that
// texel (path 9, earth 8, grass 7, grass_dry 7, sand 5, sand_wet 5, mud 2.5 m/s), at most
// waterSpeed where water shows. Path is the fastest ground, so the router's estimate (9 m/s)
// never overestimates.
//
// Props: every prop with `blocks` set (trees and rock formations; see propBlocks in
// level.js) blocks every cell whose centre lies within radius + TANK_RADIUS of it, or for a
// rock pile with colliders within r + TANK_RADIUS of each collider circle (applyObstacles). Bushes, loose boulders, stones, tufts and rubble do not block.
//
// Buildings (src/sim/structures.js): every cell whose centre lies within TANK_RADIUS of a
// building's footprint (level.js baseDistance) is blocked when it is placed (blockBases), so
// tanks drive round it, on the page and the server alike.
//
// segmentClear checks every cell the segment touches, exactly (a cell touched only at a
// corner or along an edge counts, up to 1e-6 m). That is a strict superset of sampling
// every 0.5 m, so it never calls a segment clear that the sampled check would refuse.
// A tank moving along a clear segment therefore never enters a blocked cell.

import { GROUND, GROUND_SPEED, propColliders, baseDistance } from './level.js';

export const NAV_CELL = 2; // metres
export const TANK_RADIUS = 1.9; // metres, the tank as a circle for obstacles
export const MAX_SLOPE_TAN = 0.95; // steepest drivable smoothed slope (about 43 degrees)

export const WATER_LEVEL = 0.3; // ground lower than this is water
export const STANDING_WATER_SPEED = 2; // m/s, the most a tank does in water on ground at or above 0 m
export const DEEP_WATER_SPEED = 1.2; // m/s, the most a tank does in water FULL_DEPTH deep or deeper
export const MAX_SHORE_DEPTH = 0.2; // metres below the sea surface the shore still drives (issue #34); deeper sea blocks
export const FULL_DEPTH = 0.5; // metres of water (ground below 0 m) at which DEEP_WATER_SPEED applies
const ROCK_LIMIT = 127; // rock weight above this blocks
const SHORE_LINE = 128; // shore map bytes below this are sea (level.js)
const WET_MUD = 127; // a body of shallow water with a mud weight above this somewhere is in mud
const SMOOTH_HALF = 2; // metres, half the width of the smoothing box
const SLOPE_HALF = 1; // metres either side of the node for the central differences
const SPEEDS = GROUND.map((k) => GROUND_SPEED[k]);
const ROCK = GROUND.indexOf('rock'), MUD = GROUND.indexOf('mud');
const EPS = 1e-6; // cells within this distance of a segment count as under it

/**
 * Builds the navigation grid of a level, with its blocking props applied. `maxShoreDepth` (metres,
 * MAX_SHORE_DEPTH by default; -Infinity blocks the whole sea as before issue #34) is for tools and
 * tests that compare: the page and the server always build with the default, so their grids are equal.
 * Returns {minX, minZ, cell, nx, nz, speed, mud, sea, region, gx, gz, height}: sea 1 on the cells of the sea's water body
 * (blocked or its drivable shore; no building there), speed in m/s (0 is
 * blocked), mud weight 0-255 (255 in water), region numbers of connected drivable areas from 1
 * (0 for blocked cells), gx and gz the smoothed ground's slope at each node (rise per metre
 * along x and z, as the too-steep rule measures it; the router's uphill cost, navpath.js), and
 * the level's height grid (so sampleHeight(nav, x, z) works: the tank's uphill speed, drive.js).
 */
export function buildNavGrid(level, { maxShoreDepth = MAX_SHORE_DEPTH } = {}) {
  const h = level.height, g = level.ground;
  const cell = NAV_CELL, minX = level.minX, minZ = level.minZ;
  const { nx, nz } = gridSize(level);
  const n = nx * nz;
  const nav = {
    minX, minZ, cell, nx, nz,
    speed: new Float32Array(n),
    mud: new Uint8Array(n),
    sea: new Uint8Array(n), // 1 on every cell of the sea's water body, its drivable shore too (issue #34): never build ground (structures.js canPlace)
    dry: new Float32Array(n), // water cells only: the ground speed before the water cap (a kind with a waterFactor reaches min(dry, cap x factor))
    region: new Int32Array(n),
    gx: new Float32Array(n), gz: new Float32Array(n),
    height: h,
  };
  const samples = waterSamples(level, nx, nz);
  const box = boxMean(h, Math.round(SMOOTH_HALF / h.cell));
  const d = Math.round(SLOPE_HALF / h.cell);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const o = iz * nx + ix;
    const x = ix * cell, z = iz * cell; // relative to (minX, minZ)
    const hi = Math.min(h.nx - 1, Math.round(x / h.cell)), hj = Math.min(h.nz - 1, Math.round(z / h.cell));
    const i0 = Math.max(0, hi - d), i1 = Math.min(h.nx - 1, hi + d);
    const j0 = Math.max(0, hj - d), j1 = Math.min(h.nz - 1, hj + d);
    const gx = (box(i1, hj) - box(i0, hj)) / ((i1 - i0) * h.cell);
    const gz = (box(hi, j1) - box(hi, j0)) / ((j1 - j0) * h.cell);
    nav.gx[o] = gx; nav.gz[o] = gz;
    const steep = Math.hypot(gx, gz) > MAX_SLOPE_TAN;
    const gi = Math.min(g.nx - 1, Math.round(x / g.cell)), gj = Math.min(g.nz - 1, Math.round(z / g.cell));
    const t = (gj * g.nx + gi) * 8;
    let sum = 0, rest = 0;
    for (let k = 0; k < 8; k++) {
      if (k === ROCK) continue;
      sum += g.data[t + k] * SPEEDS[k];
      rest += g.data[t + k];
    }
    nav.mud[o] = g.data[t + MUD];
    nav.speed[o] = steep || g.data[t + ROCK] > ROCK_LIMIT || rest === 0 ? 0 : sum / rest;
  }
  // Water (see the header): the sea blocks below -maxShoreDepth, its shore above drives; water is slow where it shows, and mud.
  for (const b of findWaterBodies(level, nx, nz, samples)) {
    for (const o of b.cells) {
      const ground = samples.ground[o];
      if (b.sea) nav.sea[o] = 1;
      if (b.sea && ground < -maxShoreDepth) nav.speed[o] = 0;
      else if (ground < 0 || (!b.sea && b.muddy)) { nav.dry[o] = nav.speed[o]; nav.speed[o] = Math.min(nav.speed[o], waterSpeed(ground)); nav.mud[o] = 255; }
    }
  }
  nav.bare = Float32Array.from(nav.speed); // the grid before the props (structures.js: what a felled tree gives back)
  applyObstacles(nav, level.props);
  nav.baseSpeed = Float32Array.from(nav.speed); // the grid before buildings: structures.js blocks them into it and copies it into speed
  return nav;
}

/** The most a tank does in water over ground `ground` metres high (see the header), m/s. */
export function waterSpeed(ground) {
  const depth = Math.min(FULL_DEPTH, Math.max(0, -ground));
  return STANDING_WATER_SPEED - (STANDING_WATER_SPEED - DEEP_WATER_SPEED) * (depth / FULL_DEPTH);
}

/** Blocks every cell within TANK_RADIUS of each building's footprint (see the header). Call relabelRegions after. */
export function blockBases(nav, sites, dist = baseDistance) { // dist: what of a site blocks (structures.js blockDistance: an open repair bay only its sides)
  for (const b of sites) {
    const reach = Math.hypot(b.length, b.width) / 2 + TANK_RADIUS;
    forEachCellInCircle(nav, b.x, b.z, reach, (o) => {
      const x = nav.minX + (o % nav.nx) * nav.cell, z = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
      if (dist(b, x, z) <= TANK_RADIUS) nav.speed[o] = 0;
      return true;
    });
  }
  return nav;
}

/** Nodes of the navigation grid of a level along x and z. */
function gridSize(level) {
  return { nx: Math.floor(level.width / NAV_CELL + 1e-9) + 1, nz: Math.floor(level.depth / NAV_CELL + 1e-9) + 1 };
}

/**
 * Per cell of the navigation grid: the ground at its node (height grid node), whether the
 * shore map puts the node on sea (without a shore map nothing is), and the mud weight of the
 * ground texel there. {ground: Float32Array, sea: Uint8Array, mud: Uint8Array}.
 */
function waterSamples(level, nx, nz) {
  const h = level.height, g = level.ground, s = level.shore;
  const out = { ground: new Float32Array(nx * nz), sea: new Uint8Array(nx * nz), mud: new Uint8Array(nx * nz) };
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const o = iz * nx + ix, x = ix * NAV_CELL, z = iz * NAV_CELL; // relative to the origin
    out.ground[o] = h.data[Math.min(h.nz - 1, Math.round(z / h.cell)) * h.nx + Math.min(h.nx - 1, Math.round(x / h.cell))];
    out.mud[o] = g.data[(Math.min(g.nz - 1, Math.round(z / g.cell)) * g.nx + Math.min(g.nx - 1, Math.round(x / g.cell))) * 8 + MUD];
    if (s) out.sea[o] = s.data[Math.min(s.nz - 1, Math.round(z / s.cell)) * s.nx + Math.min(s.nx - 1, Math.round(x / s.cell))] < SHORE_LINE ? 1 : 0;
  }
  return out;
}

/**
 * The bodies of water of a level on its navigation grid (see the header), in scan order of
 * their first cell: [{cells: Int32Array of cell indices, minGround (metres, the lowest node),
 * sea (a node on sea: blocked), muddy (a mud weight above WET_MUD: water shows in every cell
 * when inland), x0, z0, x1, z1 (the nodes' bounds in metres)}]. buildNavGrid judges water by
 * exactly these; the level check reads them too.
 */
export function waterBodies(level) {
  const { nx, nz } = gridSize(level);
  return findWaterBodies(level, nx, nz, waterSamples(level, nx, nz));
}

/** Four-connected flood fill over the water cells (ground below WATER_LEVEL); see waterBodies. */
function findWaterBodies(level, nx, nz, { ground, sea, mud }) {
  const n = nx * nz, water = (o) => ground[o] < WATER_LEVEL;
  const seen = new Uint8Array(n), stack = new Int32Array(n), bodies = [];
  for (let start = 0; start < n; start++) {
    if (seen[start] || !water(start)) continue;
    let count = 0, minGround = Infinity, onSea = false, muddy = false;
    let ix0 = nx, ix1 = -1, iz0 = nz, iz1 = -1;
    seen[start] = 1;
    stack[count++] = start;
    for (let k = 0; k < count; k++) {
      const o = stack[k], ix = o % nx, iz = (o - ix) / nx;
      if (ground[o] < minGround) minGround = ground[o];
      if (sea[o]) onSea = true;
      if (mud[o] > WET_MUD) muddy = true;
      if (ix < ix0) ix0 = ix;
      if (ix > ix1) ix1 = ix;
      if (iz < iz0) iz0 = iz;
      if (iz > iz1) iz1 = iz;
      if (ix > 0 && !seen[o - 1] && water(o - 1)) { seen[o - 1] = 1; stack[count++] = o - 1; }
      if (ix < nx - 1 && !seen[o + 1] && water(o + 1)) { seen[o + 1] = 1; stack[count++] = o + 1; }
      if (iz > 0 && !seen[o - nx] && water(o - nx)) { seen[o - nx] = 1; stack[count++] = o - nx; }
      if (iz < nz - 1 && !seen[o + nx] && water(o + nx)) { seen[o + nx] = 1; stack[count++] = o + nx; }
    }
    bodies.push({
      cells: stack.slice(0, count), minGround, sea: onSea, muddy,
      x0: level.minX + ix0 * NAV_CELL, z0: level.minZ + iz0 * NAV_CELL, x1: level.minX + ix1 * NAV_CELL, z1: level.minZ + iz1 * NAV_CELL,
    });
  }
  return bodies;
}

/**
 * The height grid smoothed with a box: returns (i, j) -> mean of the nodes within r nodes
 * of node (i, j) on both axes, clipped to the grid. Uses a summed-area table.
 */
function boxMean(h, r) {
  const { nx, nz, data } = h, w = nx + 1;
  const sat = new Float64Array(w * (nz + 1));
  for (let j = 0; j < nz; j++) {
    let row = 0;
    for (let i = 0; i < nx; i++) {
      row += data[j * nx + i];
      sat[(j + 1) * w + i + 1] = sat[j * w + i + 1] + row;
    }
  }
  return (i, j) => {
    const a = Math.max(0, i - r), b = Math.min(nx - 1, i + r) + 1;
    const c = Math.max(0, j - r), e = Math.min(nz - 1, j + r) + 1;
    return (sat[e * w + b] - sat[c * w + b] - sat[e * w + a] + sat[c * w + a]) / ((b - a) * (e - c));
  };
}

/** Index of the cell containing (x, z), or -1 outside the grid. */
export function cellIndex(nav, x, z) {
  const ix = Math.floor((x - nav.minX) / nav.cell + 0.5);
  const iz = Math.floor((z - nav.minZ) / nav.cell + 0.5);
  if (!(ix >= 0 && iz >= 0 && ix < nav.nx && iz < nav.nz)) return -1;
  return iz * nav.nx + ix;
}

/**
 * Calls fn(cellIndex) for every cell whose centre lies within `radius` of (x, z), clipped to
 * the grid. Stops and returns false as soon as fn returns false; true otherwise.
 * Works on anything with the grid fields {minX, minZ, cell, nx, nz} (a height grid too).
 */
export function forEachCellInCircle(nav, x, z, radius, fn) {
  const { minX, minZ, cell, nx, nz } = nav;
  const ix0 = Math.max(0, Math.ceil((x - radius - minX) / cell)), ix1 = Math.min(nx - 1, Math.floor((x + radius - minX) / cell));
  const iz0 = Math.max(0, Math.ceil((z - radius - minZ) / cell)), iz1 = Math.min(nz - 1, Math.floor((z + radius - minZ) / cell));
  const r2 = radius * radius;
  for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
    const dx = minX + ix * cell - x, dz = minZ + iz * cell - z;
    if (dx * dx + dz * dz <= r2 && !fn(iz * nx + ix)) return false;
  }
  return true;
}

// Per grid (keyed by its cell count's `bare` layer, shared by copies of the grid): a stamp per cell for cellsOnce.
const onceMarks = new WeakMap();

/**
 * A fresh "each cell once" test for `nav`: `once(o)` is true the first time it is asked for cell o, false after.
 * One stamp array per grid, reused, instead of a Set per call (#92: a blast in a wood must leave no garbage).
 */
export function cellsOnce(nav) {
  const key = nav.bare ?? nav.speed;
  let m = onceMarks.get(key);
  if (!m || m.stamp.length !== nav.nx * nav.nz) { m = { stamp: new Int32Array(nav.nx * nav.nz), round: 0 }; onceMarks.set(key, m); }
  if (++m.round === 0x7fffffff) { m.stamp.fill(0); m.round = 1; }
  const { stamp } = m, round = m.round;
  return (o) => (stamp[o] === round ? false : ((stamp[o] = round), true));
}

/** Blocks every cell whose centre lies within `radius` of (x, z). Call relabelRegions after. */
export function blockCircle(nav, x, z, radius) {
  const speed = nav.speed;
  forEachCellInCircle(nav, x, z, radius, (o) => { speed[o] = 0; return true; });
}

/**
 * Makes props obstacles: blocks every cell within radius + TANK_RADIUS of each prop with
 * `blocks` set (trees and rock formations), or for a prop with colliders (a rock pile)
 * within r + TANK_RADIUS of each of its collider circles; then relabels the regions. The tank's centre can
 * then pass between two loose trees whose obstacles do not overlap, and a forest whose
 * obstacles close up cannot be entered.
 */
export function applyObstacles(nav, props) {
  for (const p of props) {
    if (!p.blocks) continue;
    for (const c of propColliders(p)) blockCircle(nav, c.x, c.z, c.r + TANK_RADIUS);
  }
  relabelRegions(nav);
  return nav;
}

/**
 * Recomputes `region`: four-connected flood fill over drivable cells, numbered from 1 in scan order. A grid with a
 * fellable-pine layer (nav.fellTree, src/sim/trees.js) also gets the regions of the kinds that fell pines: the same fill
 * with those cells counted drivable (fellRegions).
 */
export function relabelRegions(nav) {
  const { nx, nz, speed, region } = nav;
  const stack = new Int32Array(nx * nz);
  const next = fill(nx, nz, region, stack, (o) => speed[o] > 0);
  if (nav.fellTree) {
    let f = fellRegionMaps.get(region);
    if (!f || f.length !== region.length) { f = new Int32Array(region.length); fellRegionMaps.set(region, f); }
    const fell = nav.fellTree;
    fill(nx, nz, f, stack, (o) => speed[o] > 0 || fell[o] > 0);
  }
  return next;
}

// The felling kinds' regions per grid, keyed by its `region` array (a copy of a grid, { ...nav, region: new }, has its own).
const fellRegionMaps = new WeakMap();

// Per label array (fill and grow keep it): how many regions it holds and each region's first cell in scan order
// ({count, first}, first[id]), so growing needs no scan to find the highest id or to know the numbering still holds.
const labelInfo = new WeakMap();

/** labelInfo's entry for `region`, its first-cell array at least `size` long. */
function infoFor(region, size) {
  let info = labelInfo.get(region);
  if (!info) { info = { count: 0, first: new Int32Array(Math.max(64, size)) }; labelInfo.set(region, info); }
  else if (info.first.length < size) { const g = new Int32Array(size * 2); g.set(info.first); info.first = g; }
  return info;
}

/**
 * relabelRegions after cells opened (#92), without flooding the grid: the same `region` and fell-layer regions as a full
 * relabel, cell for cell. `cells` lists every cell whose passability may have changed since the labels were last
 * right (a cell may be listed twice); every other cell must be as it was. Opened cells merge their neighbours'
 * regions (union-find). When they only join regions without merging two, making one or moving a region's first cell
 * before another's, the numbers stand and only the opened cells are written; otherwise the regions are renumbered in
 * scan order, as the fill numbers them, in one plain pass over the labels instead of a flood. A listed cell that closed
 * may split a region: that layer is flooded in full, as are labels this grid never had.
 */
export function relabelRegionsAfterOpening(nav, cells) {
  const { nx, nz, speed, region } = nav;
  if (!grow(nx, region, cells, speed, null)) fill(nx, nz, region, new Int32Array(nx * nz), (o) => speed[o] > 0);
  if (!nav.fellTree) return;
  const fell = nav.fellTree;
  let f = fellRegionMaps.get(region);
  if (!f || f.length !== region.length) { f = new Int32Array(region.length); fellRegionMaps.set(region, f); }
  else if (grow(nx, f, cells, speed, fell)) return;
  fill(nx, nz, f, new Int32Array(nx * nz), (o) => speed[o] > 0 || fell[o] > 0);
}

/** Pushes to `changed` every cell drivable in one of the speed layers `before` and `after` and not in the other. */
export function passChanges(before, after, changed) {
  for (let o = 0; o < after.length; o++) if ((before[o] > 0) !== (after[o] > 0)) changed.push(o);
}

// Scratch for grow, grown as needed and kept: a blast must not leave garbage behind (GC pauses show in its p99).
let opened = new Int32Array(256), parent = new Int32Array(256), newId = new Int32Array(256), idOf = new Int32Array(256);

/**
 * The labels `region` (four-connected regions of the passable cells: speed > 0, or fell > 0 when `fell` is given)
 * brought up to date after the cells `cells` changed, when none of them closed: true. False, labels untouched, when
 * one closed or the labels' region count is unknown.
 */
function grow(nx, region, cells, speed, fell) {
  const info = labelInfo.get(region);
  if (!info) return false;
  const regions = info.count;
  let count = 0;
  for (const o of cells) {
    const pass = speed[o] > 0 || (fell !== null && fell[o] > 0);
    if (region[o] !== 0) { if (region[o] > 0 && !pass) return false; continue; } // (-1: listed before; a false return is followed by a fill)
    if (!pass) continue;
    if (count === opened.length) { const g = new Int32Array(count * 2); g.set(opened); opened = g; }
    opened[count++] = o;
    region[o] = -1; // listed twice: counted once
  }
  if (!count) return true;
  const ids = regions + count + 1, n = region.length;
  if (parent.length < ids) { parent = new Int32Array(ids * 2); newId = new Int32Array(ids * 2); idOf = new Int32Array(ids * 2); }
  for (let i = 1; i < ids; i++) parent[i] = i;
  let merged = false; // two old regions became one
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const union = (a, b) => {
    a = find(a); b = find(b);
    if (a === b) return;
    if (a <= regions && b <= regions) merged = true;
    if (a < b) parent[b] = a; else parent[a] = b; // an old id always wins over an opened cell's: the old numbers survive
  };
  for (let i = 0; i < count; i++) region[opened[i]] = regions + 1 + i; // each opened cell its own region first
  for (let i = 0; i < count; i++) {
    const o = opened[i], ix = o % nx, id = region[o];
    if (ix > 0 && region[o - 1] > 0) union(id, region[o - 1]);
    if (ix < nx - 1 && region[o + 1] > 0) union(id, region[o + 1]);
    if (o >= nx && region[o - nx] > 0) union(id, region[o - nx]);
    if (o + nx < n && region[o + nx] > 0) union(id, region[o + nx]);
  }
  const first = infoFor(region, ids).first;
  let keep = !merged; // the numbers stand: every opened cell joined an old region and the first cells keep their order
  for (let i = 0; keep && i < count; i++) {
    const root = find(region[opened[i]]);
    if (root > regions) keep = false; // a region of opened cells alone: a new number in the middle
    else if (opened[i] < first[root]) first[root] = opened[i];
  }
  for (let i = 0; keep && i < count; i++) {
    const root = find(region[opened[i]]);
    if (root > 1 && first[root] < first[root - 1]) keep = false; // its first cell moved before the one numbered before it
  }
  if (keep) {
    for (let i = 0; i < count; i++) region[opened[i]] = find(region[opened[i]]);
    return true;
  }
  for (let i = 1; i < ids; i++) { newId[i] = 0; idOf[i] = 0; }
  let next = 0;
  for (let o = 0; o < n; o++) { // renumber in scan order: a region's number is the order of its first cell, as in fill
    const r = region[o];
    if (!r) continue;
    let v = idOf[r]; // each old id resolved once, not once per cell
    if (!v) {
      const root = find(r);
      v = newId[root];
      if (!v) { v = newId[root] = ++next; first[v] = o; }
      idOf[r] = v;
    }
    region[o] = v;
  }
  info.count = next;
  return true;
}

/** The regions of a kind that fells pines (see relabelRegions): fellable cells count as drivable. `region` itself without the layer. */
export function fellRegions(nav) {
  return fellRegionMaps.get(nav.region) ?? nav.region;
}

/** Four-connected flood fill into `region` over the cells where `pass(o)`, numbered from 1 in scan order; returns the count. */
function fill(nx, nz, region, stack, pass) {
  region.fill(0);
  let next = 0;
  for (let start = 0; start < nx * nz; start++) {
    if (region[start] || !pass(start)) continue;
    const id = ++next;
    firsts = growFirsts(firsts, id);
    firsts[id] = start;
    let top = 0;
    stack[top++] = start;
    region[start] = id;
    while (top) {
      const o = stack[--top];
      const ix = o % nx;
      if (ix > 0 && !region[o - 1] && pass(o - 1)) { region[o - 1] = id; stack[top++] = o - 1; }
      if (ix < nx - 1 && !region[o + 1] && pass(o + 1)) { region[o + 1] = id; stack[top++] = o + 1; }
      if (o >= nx && !region[o - nx] && pass(o - nx)) { region[o - nx] = id; stack[top++] = o - nx; }
      if (o < nx * (nz - 1) && !region[o + nx] && pass(o + nx)) { region[o + nx] = id; stack[top++] = o + nx; }
    }
  }
  const info = infoFor(region, next + 1);
  info.first.set(firsts.subarray(0, next + 1));
  info.count = next;
  return next;
}

// fill's first cells while it runs (copied into labelInfo at the end), kept between calls.
let firsts = new Int32Array(256);
const growFirsts = (a, id) => { if (id < a.length) return a; const g = new Int32Array(a.length * 2); g.set(a); return g; };

/** Speed in m/s at (x, z); 0 when blocked or outside the grid. */
export function speedAt(nav, x, z, waterFactor = 1) {
  const o = cellIndex(nav, x, z);
  return o < 0 ? 0 : cellSpeed(nav, o, waterFactor);
}

/** Speed of cell `o` for a kind whose water speed cap is `waterFactor` times as high: in water min(dry ground speed, cap x factor). */
export function cellSpeed(nav, o, waterFactor = 1) {
  const s = nav.speed[o];
  return waterFactor !== 1 && nav.dry?.[o] > 0 && s > 0 ? Math.min(nav.dry[o], s * waterFactor) : s;
}

/** Mud weight (0 to 255) at (x, z); 0 outside the grid. */
export function mudAt(nav, x, z) {
  const o = cellIndex(nav, x, z);
  return o < 0 ? 0 : nav.mud[o];
}

/** Region number at (x, z); 0 when blocked or outside the grid. `regions`: another numbering of the cells (fellRegions). */
export function regionAt(nav, x, z, regions = nav.region) {
  const o = cellIndex(nav, x, z);
  return o < 0 ? 0 : regions[o];
}

/** The region most drivable cells within `r` metres of (x, z) belong to (a tie: the first met in scan order), 0 when none drives. */
export function mainRegion(nav, x, z, r) {
  const count = new Map();
  let best = 0, most = 0;
  forEachCellInCircle(nav, x, z, r, (o) => {
    const k = nav.region[o];
    if (k) count.set(k, (count.get(k) ?? 0) + 1);
    return true;
  });
  for (const [k, n] of count) if (n > most) { best = k; most = n; }
  return best;
}

/**
 * Calls fn(cellIndex) for every cell the segment a-b touches (see the header). Stops and
 * returns false as soon as fn returns false or the segment leaves the grid; true otherwise.
 */
export function forEachCellOnSegment(nav, a, b, fn) {
  const { minX, minZ, cell, nx, nz } = nav;
  // Grid units in which cell i covers [i, i + 1).
  const u0 = (a.x - minX) / cell + 0.5, v0 = (a.z - minZ) / cell + 0.5;
  const u1 = (b.x - minX) / cell + 0.5, v1 = (b.z - minZ) / cell + 0.5;
  if (!(Number.isFinite(u0) && Number.isFinite(v0) && Number.isFinite(u1) && Number.isFinite(v1))) return false;
  const e = EPS / cell;
  const uLo = Math.min(u0, u1), uHi = Math.max(u0, u1);
  const iu0 = Math.floor(uLo - e), iu1 = Math.floor(uHi + e);
  if (iu0 < 0 || iu1 >= nx) return false;
  const du = u1 - u0, dv = v1 - v0;
  for (let iu = iu0; iu <= iu1; iu++) {
    // The part of the segment inside this column, widened by e.
    const ua = Math.max(uLo, iu - e), ub = Math.min(uHi, iu + 1 + e);
    let va, vb;
    if (Math.abs(du) < 1e-12) { va = v0; vb = v1; } else {
      va = v0 + ((ua - u0) / du) * dv;
      vb = v0 + ((ub - u0) / du) * dv;
    }
    const jv0 = Math.floor(Math.min(va, vb) - e), jv1 = Math.floor(Math.max(va, vb) + e);
    if (jv0 < 0 || jv1 >= nz) return false;
    for (let jv = jv0; jv <= jv1; jv++) if (!fn(jv * nx + iu)) return false;
  }
  return true;
}

/** True when every cell under the segment a-b is drivable (see the header). */
export function segmentClear(nav, a, b) {
  const speed = nav.speed;
  return forEachCellOnSegment(nav, a, b, (o) => speed[o] > 0);
}

/** True when every cell under the segment a-b is drivable or a fellable pine's (nav.fellTree, src/sim/trees.js): the way of a kind that fells. */
export function segmentPassable(nav, a, b) {
  const speed = nav.speed, fell = nav.fellTree;
  if (!fell) return segmentClear(nav, a, b);
  return forEachCellOnSegment(nav, a, b, (o) => speed[o] > 0 || fell[o] > 0);
}

/**
 * Centre of the drivable cell closest to (x, z), within maxDist metres, or null.
 * With `region` set, only cells of that region count (in `regions`, nav.region by default). Ties go to the first cell in scan order.
 */
export function nearestDrivable(nav, x, z, maxDist, region = 0, regions = nav.region) {
  const { minX, minZ, cell, nx, nz, speed } = nav;
  const ix0 = Math.max(0, Math.ceil((x - maxDist - minX) / cell)), ix1 = Math.min(nx - 1, Math.floor((x + maxDist - minX) / cell));
  const iz0 = Math.max(0, Math.ceil((z - maxDist - minZ) / cell)), iz1 = Math.min(nz - 1, Math.floor((z + maxDist - minZ) / cell));
  let best = null, bestD2 = maxDist * maxDist;
  for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
    const o = iz * nx + ix;
    if (speed[o] === 0 || (region && regions[o] !== region)) continue;
    const cx = minX + ix * cell, cz = minZ + iz * cell;
    const d2 = (cx - x) * (cx - x) + (cz - z) * (cz - z);
    if (d2 <= bestD2 && (best === null || d2 < bestD2)) { best = { x: cx, z: cz }; bestD2 = d2; }
  }
  return best;
}

/**
 * The exact 2 m view as RGBA texture data, one texel per nav cell (row by row in z):
 * R 255 where the cell is blocked, G the mud weight (0-255) of a drivable cell, else 0.
 */
export function navMask(nav) {
  const n = nav.nx * nav.nz, out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const blocked = nav.speed[i] === 0;
    out[i * 4] = blocked ? 255 : 0;
    out[i * 4 + 1] = blocked ? 0 : nav.mud[i];
    out[i * 4 + 3] = 255;
  }
  return out;
}
