// Fastest route for the tank over the navigation grid (src/world/navgrid.js).
//
// A* over the cells with eight neighbours. A diagonal step is allowed only when both
// orthogonal cells beside it are drivable, so a route never cuts past a blocked corner.
// Step cost is the distance divided by the mean speed of the two cells times the uphill factor
// of the step (uphillFactor: the grade along the step from the two cells' smoothed slope,
// navgrid.js gx and gz, with the tank kind's uphillK; downhill and flat 1), so a route over a
// hill costs more than one around it when that is quicker. The estimate is the straight-line
// distance divided by 9 m/s, the fastest ground; the factor is never above 1, so it never
// overestimates.
//
// The cell route is then smoothed: a run of points becomes one straight segment when
// segmentClear holds and the straight segment is not slower than the run (travel time
// sampled every metre with speedAt and the uphill factor along the segment). That repeats
// until nothing changes, so on open ground a route is a single straight line.
//
// A kind that fells pines (route profile `fell`: kinds.js `fells`, the Bison; issue #33, src/sim/trees.js) may also
// cross the cells of nav.fellTree: at the ground's own speed there (nav.bare), plus RULES.trees.fellCost +
// RULES.trees.fallTime seconds each time a step enters another pine's cells (the pine it must knock over and wait
// for), so it goes round unless the detour costs more. Its ends must lie in the same felling region (fellRegions).
// Smoothing never pulls a segment across such cells (segmentClear refuses them): the route keeps its cell centres
// through the pine. Every other profile searches exactly as before.

import { cellIndex, cellSpeed, fellRegions, forEachCellOnSegment, segmentClear, speedAt } from '../world/navgrid.js';
import { RULES } from './rules.js';

const MAX_SPEED = 9; // m/s, the fastest ground (worn trail)
const TIME_STEP = 1; // metres between speed samples when timing a segment
const SQRT2 = Math.SQRT2;

/**
 * The speed factor of a tank on a `grade` (rise per metre along its way): uphill
 * max(RULES.uphillMin, 1 - k * grade), flat ground and downhill 1. `k` is the kind's uphillK.
 */
// The route profile of the light tank: what findNavPath and segmentTime use when no kind is given.
const DEFAULT_PROFILE = { uphillK: RULES.light.uphillK, waterFactor: 1 };

export function uphillFactor(grade, k) {
  return grade > 0 ? Math.max(RULES.uphillMin, 1 - k * grade) : 1;
}

/**
 * Fastest route from `from` to `to` ({x, z} in metres) for a kind's route profile `k` ({uphillK, waterFactor}:
 * the light tank's by default; planRoute passes the tank's, drive.js routeProfile).
 * Returns {points, cost, fells}: fells is the number of pines a felling kind's route knocks over; points start at `from` and end at `to` exactly, cost is the travel
 * time in seconds. Null when either end is blocked or outside the grid, or the two ends lie
 * in different regions.
 */
export function findNavPath(nav, from, to, k = DEFAULT_PROFILE) {
  const start = cellIndex(nav, from.x, from.z), goal = cellIndex(nav, to.x, to.z);
  if (start < 0 || goal < 0 || nav.speed[start] === 0 || nav.speed[goal] === 0) return null;
  const regions = k.fell && nav.fellTree ? fellRegions(nav) : nav.region;
  if (regions[start] !== regions[goal]) return null;
  const a = { x: from.x, z: from.z }, b = { x: to.x, z: to.z };
  if (start === goal) return finish(nav, [a, b], k);
  const cells = searchCells(nav, start, goal, k);
  if (!cells) return null;
  // The start and goal cells are represented by the exact end points. Each segment between
  // successive points stays inside two neighbouring cells (plus, for a diagonal step, the
  // two drivable cells beside it), so the raw route is clear before smoothing.
  const points = [a];
  for (let k = 1; k < cells.length - 1; k++) points.push(centreOf(nav, cells[k]));
  points.push(b);
  return finish(nav, smooth(nav, points, k), k);
}

function centreOf(nav, o) {
  return { x: nav.minX + (o % nav.nx) * nav.cell, z: nav.minZ + Math.floor(o / nav.nx) * nav.cell };
}

function finish(nav, points, k) {
  let cost = 0;
  for (let i = 1; i < points.length; i++) cost += segmentTime(nav, points[i - 1], points[i], k);
  const fells = k.fell && nav.fellTree ? fellCount(nav, points) : 0; // pines this route knocks over
  cost += fells * fellPenalty();
  return { points, cost, fells };
}

/** Seconds a felling kind's route counts for each pine it knocks over (see the header). */
const fellPenalty = () => RULES.trees.fellCost + RULES.trees.fallTime;

/** The number of times the route `points` enters another fellable pine's cells (see the header). */
function fellCount(nav, points) {
  const fell = nav.fellTree, speed = nav.speed;
  let n = 0, last = 0;
  for (let i = 1; i < points.length; i++) {
    forEachCellOnSegment(nav, points[i - 1], points[i], (o) => {
      const key = speed[o] === 0 ? fell[o] : 0;
      if (key > 0 && key !== last) n++;
      last = key;
      return true;
    });
  }
  return n;
}

// Neighbour offsets: four orthogonal, then four diagonal (each with its two orthogonals).
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];

// Search buffers per navigation grid, reused between calls (about 2.3 MB on a 550 x 326 grid;
// allocating them per route would churn the garbage collector on phones). A cell's g and
// prev are valid only when seen[cell] equals the current search number, so nothing needs
// clearing between searches.
const buffers = new WeakMap();

function searchBuffers(nav) {
  const n = nav.nx * nav.nz;
  let b = buffers.get(nav);
  if (!b || b.g.length !== n) {
    b = { g: new Float64Array(n), prev: new Int32Array(n), seen: new Uint32Array(n), done: new Uint32Array(n), run: 0, heap: new CellHeap() };
    buffers.set(nav, b);
  }
  if (++b.run === 0xffffffff) { b.seen.fill(0); b.done.fill(0); b.run = 1; }
  b.heap.size = 0;
  return b;
}

/** A* over cells. Returns the cell indices from start to goal inclusive, or null. */
function searchCells(nav, start, goal, k) {
  if (k.fell && nav.fellTree) return searchFelling(nav, start, goal, k);
  const { nx, nz, cell, speed, gx: sx, gz: sz } = nav;
  const slopes = !!sx && k.uphillK > 0, wf = k.waterFactor;
  const { g, prev, seen, done, run, heap } = searchBuffers(nav);
  const gx = goal % nx, gz = Math.floor(goal / nx);
  const estimate = (ix, iz) => (Math.hypot(ix - gx, iz - gz) * cell) / MAX_SPEED;
  g[start] = 0; prev[start] = -1; seen[start] = run;
  heap.push(estimate(start % nx, Math.floor(start / nx)), start);
  while (heap.size) {
    const o = heap.pop();
    if (done[o] === run) continue;
    done[o] = run;
    if (o === goal) break;
    const ix = o % nx, iz = (o - ix) / nx, so = cellSpeed(nav, o, wf), go = g[o];
    for (let n = 0; n < 8; n++) {
      const jx = ix + DX[n], jz = iz + DZ[n];
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const p = jz * nx + jx, sp = cellSpeed(nav, p, wf);
      if (sp === 0 || done[p] === run) continue;
      // diagonal: both orthogonal cells beside the step must be drivable
      if (n >= 4 && (speed[iz * nx + jx] === 0 || speed[jz * nx + ix] === 0)) continue;
      let s = (so + sp) / 2;
      if (slopes) {
        // The grade along the step: the mean slope of the two cells along its direction.
        const grade = ((sx[o] + sx[p]) * DX[n] + (sz[o] + sz[p]) * DZ[n]) / (n >= 4 ? 2 * SQRT2 : 2);
        s *= uphillFactor(grade, k.uphillK);
      }
      const cost = go + ((n >= 4 ? SQRT2 : 1) * cell) / s;
      if (seen[p] !== run || cost < g[p]) {
        g[p] = cost;
        prev[p] = o;
        seen[p] = run;
        heap.push(cost + estimate(jx, jz), p);
      }
    }
  }
  if (done[goal] !== run) return null;
  const cells = [];
  for (let o = goal; o !== -1; o = prev[o]) cells.push(o);
  return cells.reverse();
}

/**
 * searchCells for a kind that fells pines (see the header): a fellable cell (nav.fellTree, blocked in nav.speed) counts
 * as drivable at nav.bare's speed, and entering another pine's cells costs fellPenalty() more. Kept apart from
 * searchCells so every other kind's search stays exactly as it was.
 */
function searchFelling(nav, start, goal, k) {
  const { nx, nz, cell, speed, gx: sx, gz: sz, fellTree: fell, bare } = nav;
  const slopes = !!sx && k.uphillK > 0, wf = k.waterFactor, penalty = fellPenalty();
  const { g, prev, seen, done, run, heap } = searchBuffers(nav);
  const gx = goal % nx, gz = Math.floor(goal / nx);
  const estimate = (ix, iz) => (Math.hypot(ix - gx, iz - gz) * cell) / MAX_SPEED;
  const tree = (o) => (speed[o] === 0 ? fell[o] : 0); // the pine to fell in cell o, 0 for none
  const speedOf = (o) => (speed[o] === 0 ? (fell[o] > 0 ? bare[o] : 0) : cellSpeed(nav, o, wf));
  g[start] = 0; prev[start] = -1; seen[start] = run;
  heap.push(estimate(start % nx, Math.floor(start / nx)), start);
  while (heap.size) {
    const o = heap.pop();
    if (done[o] === run) continue;
    done[o] = run;
    if (o === goal) break;
    const ix = o % nx, iz = (o - ix) / nx, so = speedOf(o), go = g[o], to = tree(o);
    for (let n = 0; n < 8; n++) {
      const jx = ix + DX[n], jz = iz + DZ[n];
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const p = jz * nx + jx, sp = speedOf(p);
      if (sp === 0 || done[p] === run) continue;
      const tp = tree(p);
      // diagonal: both orthogonal cells beside the step must be passable; a pine's cell beside it only when the step
      // fells that pine anyway (it is in o or p), so a corner cut never knocks over a pine the route did not pay for
      if (n >= 4) {
        const sa = iz * nx + jx, sb = jz * nx + ix, ta = tree(sa), tb = tree(sb);
        if (speedOf(sa) === 0 || speedOf(sb) === 0) continue;
        if ((ta > 0 && ta !== to && ta !== tp) || (tb > 0 && tb !== to && tb !== tp)) continue;
      }
      let s = (so + sp) / 2;
      if (slopes) {
        const grade = ((sx[o] + sx[p]) * DX[n] + (sz[o] + sz[p]) * DZ[n]) / (n >= 4 ? 2 * SQRT2 : 2);
        s *= uphillFactor(grade, k.uphillK);
      }
      const cost = go + ((n >= 4 ? SQRT2 : 1) * cell) / s + (tp > 0 && tp !== to ? penalty : 0);
      if (seen[p] !== run || cost < g[p]) {
        g[p] = cost;
        prev[p] = o;
        seen[p] = run;
        heap.push(cost + estimate(jx, jz), p);
      }
    }
  }
  if (done[goal] !== run) return null;
  const cells = [];
  for (let o = goal; o !== -1; o = prev[o]) cells.push(o);
  return cells.reverse();
}

/**
 * Travel time in seconds along the straight segment a-b, speed sampled every metre, each
 * sample times the uphill factor of its cell's slope along the segment (uphillK `k`).
 */
export function segmentTime(nav, a, b, k = DEFAULT_PROFILE) {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len === 0) return 0;
  const steps = Math.max(1, Math.ceil(len / TIME_STEP)), ds = len / steps;
  const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len, slopes = !!nav.gx && k.uphillK > 0;
  let t = 0;
  for (let i = 0; i < steps; i++) {
    const f = (i + 0.5) / steps;
    const o = cellIndex(nav, a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f);
    let s = o < 0 ? 0 : cellSpeed(nav, o, k.waterFactor);
    if (s === 0 && o >= 0 && k.fell && nav.fellTree?.[o] > 0) s = nav.bare[o]; // a pine the felling kind knocks over (see the header)
    if (s === 0) return Infinity;
    t += ds / (slopes ? s * uphillFactor(nav.gx[o] * ux + nav.gz[o] * uz, k.uphillK) : s);
  }
  return t;
}

/** Greedy string pulling with a travel-time check, repeated until nothing changes. */
function smooth(nav, points, k) {
  for (;;) {
    const time = new Float64Array(points.length); // time[i]: run time from point 0 to point i
    for (let i = 1; i < points.length; i++) time[i] = time[i - 1] + segmentTime(nav, points[i - 1], points[i], k);
    const out = [points[0]];
    let i = 0;
    while (i < points.length - 1) {
      let best = i + 1;
      for (let j = i + 2; j < points.length; j++) {
        if (!segmentClear(nav, points[i], points[j])) break;
        if (segmentTime(nav, points[i], points[j], k) > time[j] - time[i] + 1e-9) break;
        best = j;
      }
      out.push(points[best]);
      i = best;
    }
    if (out.length === points.length) return out;
    points = out;
  }
}

/** Binary min-heap of cell indices by priority, in typed arrays; equal priorities pop first-in first. */
class CellHeap {
  constructor() {
    this.pri = new Float64Array(1024);
    this.ord = new Float64Array(1024);
    this.id = new Int32Array(1024);
    this.size = 0;
    this.count = 0;
  }
  less(i, j) {
    return this.pri[i] < this.pri[j] || (this.pri[i] === this.pri[j] && this.ord[i] < this.ord[j]);
  }
  swap(i, j) {
    const p = this.pri[i], q = this.ord[i], d = this.id[i];
    this.pri[i] = this.pri[j]; this.ord[i] = this.ord[j]; this.id[i] = this.id[j];
    this.pri[j] = p; this.ord[j] = q; this.id[j] = d;
  }
  push(priority, id) {
    if (this.size === this.pri.length) {
      const grow = (arr) => { const b = new arr.constructor(arr.length * 2); b.set(arr); return b; };
      this.pri = grow(this.pri); this.ord = grow(this.ord); this.id = grow(this.id);
    }
    let i = this.size++;
    this.pri[i] = priority; this.ord[i] = this.count++; this.id[i] = id;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop() {
    const top = this.id[0];
    const last = --this.size;
    if (last > 0) {
      this.pri[0] = this.pri[last]; this.ord[0] = this.ord[last]; this.id[0] = this.id[last];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < last && this.less(l, m)) m = l;
        if (r < last && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
}
