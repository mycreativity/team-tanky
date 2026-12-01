// The navigation grid: where the tank can drive and how fast, derived from the landscape.
//
// One square cell per heightfield node, centred on that node, so a cell covers
// node +- NAV_CELL / 2 on both axes. The cell containing a point is the nearest node; every
// lookup goes through cellIndex() so the tank, the router and segmentClear always agree.
//
// A cell is blocked (speed 0) when
//   - water: the visible ground `hf.data` at the node is lower than 0.3 m;
//   - too steep: the slope of the smooth base surface `hf.base` at the node, by central
//     differences over one cell on each side (a 4 m stencil), is steeper than MAX_SLOPE_TAN;
//   - rock: the rock weight of the ground-map texel at the cell centre is above 127.
// Otherwise its speed is the weighted mean of earth 9, grass 7, sand 5 and mud 2.5 m/s,
// with the weights of that same texel (rock does not count towards the mean).
//
// Why these estimators (Task 7 report, seeds 0-49): with the node estimator one-level
// crossings peak at slope 0.935 and cliffs of two or more levels never stay below 1.096.
// Wider stencils reach the triple corners off the line and are steeper. Rock at the
// cell-centre texel peaks at 120 along allowed crossings; a max over all texels of a cell
// would block 22 crossings. Both margins are thin, so the guarantee below does not rely
// on them.
//
// Guarantee: every crossing the hex map allows (canCross) can be driven in a straight
// line between the two hex centres. After the landscape rules, every cell under such a
// line that is blocked by slope or rock is opened again. Cells under water stay blocked.
// Those lines only run through the two land hexes they join (within 1.5 m of the line no
// third hex is reached), so sea, rock and forest hexes and cliffs between two other hexes
// are never opened. `forced` marks the opened cells. Over seeds 0-49 it opens one cell
// (seed 28, slope 0.996 on a cell the line touches near its edge); the Task 6 report has
// the numbers.
//
// segmentClear checks every cell the segment touches, exactly (a cell touched only at a
// corner or along an edge counts, up to 1e-6 m). That is a strict superset of sampling
// every 0.5 m, so it never calls a segment clear that the sampled check would refuse.
// A tank moving along a clear segment therefore never enters a blocked cell.
//
// Trees, bushes and rocks become obstacles via applyObstacles (blockCircle with the tank
// radius added); scatter.js keeps them off the crossing lines.

import { hexCenter, neighbors } from '../sim/hex.js';
import { canCross } from '../sim/hexmap.js';

export const NAV_CELL = 2; // metres, the same grid as the heightfield
export const TANK_RADIUS = 1.9; // metres, the tank as a circle for obstacles
export const MAX_SLOPE_TAN = 0.95; // steepest drivable base slope (about 43 degrees)

const WATER_LEVEL = 0.3; // ground lower than this is water
const ROCK_LIMIT = 127; // rock weight above this blocks
const EARTH_SPEED = 9, GRASS_SPEED = 7, SAND_SPEED = 5, MUD_SPEED = 2.5;
const EPS = 1e-6; // cells within this distance of a segment count as under it

/**
 * Builds the navigation grid from the map, its heightfield and its ground map.
 * Returns {minX, minZ, cell, nx, nz, speed, mud, region, forced}:
 * speed in m/s (0 is blocked), mud weight 0-255, region numbers of connected drivable
 * areas from 1 (0 for blocked cells), forced is 1 where the crossing guarantee opened a cell.
 */
export function buildNavGrid(map, hf, groundMap) {
  const { nx, nz, minX, minZ, cell } = hf;
  const n = nx * nz;
  const nav = {
    minX, minZ, cell, nx, nz,
    speed: new Float32Array(n),
    mud: new Uint8Array(n),
    region: new Int32Array(n),
    forced: new Uint8Array(n),
  };
  const ground = new Float32Array(n); // ground speed ignoring every block
  const water = new Uint8Array(n);
  const gm = groundMap;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const o = iz * nx + ix;
    const x = minX + ix * cell, z = minZ + iz * cell;
    const t = texel(gm, x, z);
    const earth = gm.data[t], mud = gm.data[t + 1], rock = gm.data[t + 2], sand = gm.data[t + 3];
    const grass = 255 - earth - mud - rock - sand;
    const rest = earth + mud + sand + grass;
    ground[o] = rest > 0 ? (earth * EARTH_SPEED + grass * GRASS_SPEED + sand * SAND_SPEED + mud * MUD_SPEED) / rest : MUD_SPEED;
    nav.mud[o] = mud;
    water[o] = hf.data[o] < WATER_LEVEL ? 1 : 0;
    const steep = baseSlope(hf, ix, iz) > MAX_SLOPE_TAN;
    nav.speed[o] = water[o] || steep || rock > ROCK_LIMIT ? 0 : ground[o];
  }
  keepCrossingsOpen(map, nav, ground, water);
  relabelRegions(nav);
  return nav;
}

/** Index into the RGBA ground map of the texel at the world point (x, z), clamped to it. */
function texel(gm, x, z) {
  const i = Math.min(gm.width - 1, Math.max(0, Math.round((x - gm.minX) / gm.texel)));
  const j = Math.min(gm.height - 1, Math.max(0, Math.round((z - gm.minZ) / gm.texel)));
  return (j * gm.width + i) * 4;
}

/** Slope (tangent) of hf.base at node (ix, iz): central differences, one-sided at the border. */
function baseSlope(hf, ix, iz) {
  const { nx, nz, base, cell } = hf;
  const at = (i, j) => base[j * nx + i];
  const x0 = Math.max(0, ix - 1), x1 = Math.min(nx - 1, ix + 1);
  const z0 = Math.max(0, iz - 1), z1 = Math.min(nz - 1, iz + 1);
  const gx = (at(x1, iz) - at(x0, iz)) / ((x1 - x0) * cell);
  const gz = (at(ix, z1) - at(ix, z0)) / ((z1 - z0) * cell);
  return Math.hypot(gx, gz);
}

/** Opens every non-water cell under the straight line of each crossing canCross allows. */
function keepCrossingsOpen(map, nav, ground, water) {
  for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) {
    const a = { col, row }, pa = hexCenter(col, row);
    for (const b of neighbors(col, row)) {
      if (b.row < row || (b.row === row && b.col < col)) continue; // each pair once
      if (!canCross(map, a, b)) continue;
      forEachCellOnSegment(nav, pa, hexCenter(b.col, b.row), (o) => {
        if (nav.speed[o] === 0 && !water[o]) { nav.speed[o] = ground[o]; nav.forced[o] = 1; }
        return true;
      });
    }
  }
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
 * Works on anything with the grid fields {minX, minZ, cell, nx, nz} (a heightfield too).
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

/** Blocks every cell whose centre lies within `radius` of (x, z). Call relabelRegions after. */
export function blockCircle(nav, x, z, radius) {
  const speed = nav.speed;
  forEachCellInCircle(nav, x, z, radius, (o) => { speed[o] = 0; return true; });
}

/**
 * Makes trees, bushes and rocks obstacles: blocks every cell within radius + TANK_RADIUS of
 * each prop with `blocks` set (loose stones do not block), then relabels the regions.
 * The tank's centre can then pass between two loose trees whose obstacles do not overlap,
 * and a forest whose obstacles close up cannot be entered. scatterProps keeps every
 * blocking prop off the cells of the crossing lines (see scatter.js), so the crossing
 * guarantee above still holds afterwards.
 */
export function applyObstacles(nav, props) {
  for (const p of props) if (p.blocks) blockCircle(nav, p.x, p.z, p.radius + TANK_RADIUS);
  relabelRegions(nav);
  return nav;
}

/** Recomputes `region`: four-connected flood fill over drivable cells, numbered from 1 in scan order. */
export function relabelRegions(nav) {
  const { nx, nz, speed, region } = nav;
  region.fill(0);
  const stack = new Int32Array(nx * nz);
  let next = 0;
  for (let start = 0; start < nx * nz; start++) {
    if (region[start] || speed[start] === 0) continue;
    const id = ++next;
    let top = 0;
    stack[top++] = start;
    region[start] = id;
    while (top) {
      const o = stack[--top];
      const ix = o % nx;
      if (ix > 0 && !region[o - 1] && speed[o - 1] > 0) { region[o - 1] = id; stack[top++] = o - 1; }
      if (ix < nx - 1 && !region[o + 1] && speed[o + 1] > 0) { region[o + 1] = id; stack[top++] = o + 1; }
      if (o >= nx && !region[o - nx] && speed[o - nx] > 0) { region[o - nx] = id; stack[top++] = o - nx; }
      if (o < nx * (nz - 1) && !region[o + nx] && speed[o + nx] > 0) { region[o + nx] = id; stack[top++] = o + nx; }
    }
  }
  return next;
}

/** Speed in m/s at (x, z); 0 when blocked or outside the grid. */
export function speedAt(nav, x, z) {
  const o = cellIndex(nav, x, z);
  return o < 0 ? 0 : nav.speed[o];
}

/** Mud weight (0 to 255) at (x, z); 0 outside the grid. */
export function mudAt(nav, x, z) {
  const o = cellIndex(nav, x, z);
  return o < 0 ? 0 : nav.mud[o];
}

/** Region number at (x, z); 0 when blocked or outside the grid. */
export function regionAt(nav, x, z) {
  const o = cellIndex(nav, x, z);
  return o < 0 ? 0 : nav.region[o];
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

/**
 * Centre of the drivable cell closest to (x, z), within maxDist metres, or null.
 * With `region` set, only cells of that region count. Ties go to the first cell in scan order.
 */
export function nearestDrivable(nav, x, z, maxDist, region = 0) {
  const { minX, minZ, cell, nx, nz, speed } = nav;
  const ix0 = Math.max(0, Math.ceil((x - maxDist - minX) / cell)), ix1 = Math.min(nx - 1, Math.floor((x + maxDist - minX) / cell));
  const iz0 = Math.max(0, Math.ceil((z - maxDist - minZ) / cell)), iz1 = Math.min(nz - 1, Math.floor((z + maxDist - minZ) / cell));
  let best = null, bestD2 = maxDist * maxDist;
  for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
    const o = iz * nx + ix;
    if (speed[o] === 0 || (region && nav.region[o] !== region)) continue;
    const cx = minX + ix * cell, cz = minZ + iz * cell;
    const d2 = (cx - x) * (cx - x) + (cz - z) * (cz - z);
    if (d2 <= bestD2 && (best === null || d2 < bestD2)) { best = { x: cx, z: cz }; bestD2 = d2; }
  }
  return best;
}
