// Fastest route for the tank over the navigation grid (src/world/navgrid.js).
//
// A* over the cells with eight neighbours. A diagonal step is allowed only when both
// orthogonal cells beside it are drivable, so a route never cuts past a blocked corner.
// Step cost is the distance divided by the mean speed of the two cells; the estimate is the
// straight-line distance divided by 9 m/s, the fastest ground, so it never overestimates.
//
// The cell route is then smoothed: a run of points becomes one straight segment when
// segmentClear holds and the straight segment is not slower than the run (travel time
// sampled every metre with speedAt). That repeats until nothing changes, so on open ground
// a route is a single straight line.

import { cellIndex, segmentClear, speedAt } from '../world/navgrid.js';

const MAX_SPEED = 9; // m/s, the fastest ground (worn trail)
const TIME_STEP = 1; // metres between speed samples when timing a segment
const SQRT2 = Math.SQRT2;

/**
 * Fastest route from `from` to `to` ({x, z} in metres).
 * Returns {points, cost}: points start at `from` and end at `to` exactly, cost is the travel
 * time in seconds. Null when either end is blocked or outside the grid, or the two ends lie
 * in different regions.
 */
export function findNavPath(nav, from, to) {
  const start = cellIndex(nav, from.x, from.z), goal = cellIndex(nav, to.x, to.z);
  if (start < 0 || goal < 0 || nav.speed[start] === 0 || nav.speed[goal] === 0) return null;
  if (nav.region[start] !== nav.region[goal]) return null;
  const a = { x: from.x, z: from.z }, b = { x: to.x, z: to.z };
  if (start === goal) return finish(nav, [a, b]);
  const cells = searchCells(nav, start, goal);
  if (!cells) return null;
  // The start and goal cells are represented by the exact end points. Each segment between
  // successive points stays inside two neighbouring cells (plus, for a diagonal step, the
  // two drivable cells beside it), so the raw route is clear before smoothing.
  const points = [a];
  for (let k = 1; k < cells.length - 1; k++) points.push(centreOf(nav, cells[k]));
  points.push(b);
  return finish(nav, smooth(nav, points));
}

function centreOf(nav, o) {
  return { x: nav.minX + (o % nav.nx) * nav.cell, z: nav.minZ + Math.floor(o / nav.nx) * nav.cell };
}

function finish(nav, points) {
  let cost = 0;
  for (let i = 1; i < points.length; i++) cost += segmentTime(nav, points[i - 1], points[i]);
  return { points, cost };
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
function searchCells(nav, start, goal) {
  const { nx, nz, cell, speed } = nav;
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
    const ix = o % nx, iz = (o - ix) / nx, so = speed[o], go = g[o];
    for (let k = 0; k < 8; k++) {
      const jx = ix + DX[k], jz = iz + DZ[k];
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const p = jz * nx + jx, sp = speed[p];
      if (sp === 0 || done[p] === run) continue;
      // diagonal: both orthogonal cells beside the step must be drivable
      if (k >= 4 && (speed[iz * nx + jx] === 0 || speed[jz * nx + ix] === 0)) continue;
      const cost = go + ((k >= 4 ? SQRT2 : 1) * cell) / ((so + sp) / 2);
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

/** Travel time in seconds along the straight segment a-b, speed sampled every metre. */
export function segmentTime(nav, a, b) {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len === 0) return 0;
  const steps = Math.max(1, Math.ceil(len / TIME_STEP)), ds = len / steps;
  let t = 0;
  for (let i = 0; i < steps; i++) {
    const f = (i + 0.5) / steps;
    const s = speedAt(nav, a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f);
    if (s === 0) return Infinity;
    t += ds / s;
  }
  return t;
}

/** Greedy string pulling with a travel-time check, repeated until nothing changes. */
function smooth(nav, points) {
  for (;;) {
    const time = new Float64Array(points.length); // time[k]: run time from point 0 to point k
    for (let k = 1; k < points.length; k++) time[k] = time[k - 1] + segmentTime(nav, points[k - 1], points[k]);
    const out = [points[0]];
    let i = 0;
    while (i < points.length - 1) {
      let best = i + 1;
      for (let j = i + 2; j < points.length; j++) {
        if (!segmentClear(nav, points[i], points[j])) break;
        if (segmentTime(nav, points[i], points[j]) > time[j] - time[i] + 1e-9) break;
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
