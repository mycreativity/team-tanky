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

// Bends (issue #351): bendRoute gives a found route gentle bends that differ per unit; drive.js calls it on every route it plans.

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

// Search buffers per navigation grid, reused between calls (about 4.6 MB on a 550 x 326 grid, 0.8 MB on island_03;
// allocating them per route would churn the garbage collector on phones). A cell's g and
// prev are valid only when seen[cell] equals the current search number, so nothing needs
// clearing between searches.
const buffers = new WeakMap();

function searchBuffers(nav) {
  const n = nav.nx * nav.nz;
  let b = buffers.get(nav);
  if (!b || b.g.length !== n) {
    b = { g: new Float64Array(n), prev: new Int32Array(n), seen: new Uint32Array(n), done: new Uint32Array(n), run: 0, heap: new CellHeap(n) };
    buffers.set(nav, b);
  }
  if (++b.run === 0xffffffff) { b.seen.fill(0); b.done.fill(0); b.run = 1; }
  b.heap.size = 0; b.heap.count = 0;
  return b;
}

// The two searches below are written for speed (issue #115: a group order runs one per tank at once): the cell speed,
// uphill factor and estimate are inlined and a cell found cheaper again moves up in the heap (CellHeap.lower) instead
// of being pushed once more, but every number is computed with the same operations in the same order as the plain
// version (tests/helpers/navpath_old.js), and the cells come out of the heap in the same order, so the cells, the
// route and its cost stay the same to the last bit (tests/navpath_reference.test.js). Keep it that way: no reciprocal
// multiplies, no Math.hypot replaced by a square root.

/** A* over cells. Returns the cell indices from start to goal inclusive, or null. */
function searchCells(nav, start, goal, k) {
  if (k.fell && nav.fellTree) return searchFelling(nav, start, goal, k);
  const { nx, nz, cell, speed, gx: sx, gz: sz } = nav;
  const slopes = !!sx && k.uphillK > 0, uk = k.uphillK, umin = RULES.uphillMin;
  const wf = k.waterFactor === undefined ? 1 : k.waterFactor, dry = nav.dry, water = wf !== 1 && !!dry; // cellSpeed
  const { g, prev, seen, done, run, heap } = searchBuffers(nav);
  const gx = goal % nx, gz = Math.floor(goal / nx);
  g[start] = 0; prev[start] = -1; seen[start] = run;
  heap.push((Math.hypot(start % nx - gx, Math.floor(start / nx) - gz) * cell) / MAX_SPEED, start);
  while (heap.size) {
    const o = heap.pop();
    done[o] = run;
    if (o === goal) break;
    const ix = o % nx, iz = (o - ix) / nx, go = g[o];
    let so = speed[o];
    if (water && dry[o] > 0 && so > 0) so = Math.min(dry[o], so * wf);
    for (let n = 0; n < 8; n++) {
      const dx = DX[n], dz = DZ[n], jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const p = jz * nx + jx;
      let sp = speed[p];
      if (water && dry[p] > 0 && sp > 0) sp = Math.min(dry[p], sp * wf);
      if (sp === 0 || done[p] === run) continue;
      // diagonal: both orthogonal cells beside the step must be drivable
      if (n >= 4 && (speed[iz * nx + jx] === 0 || speed[jz * nx + ix] === 0)) continue;
      let s = (so + sp) / 2;
      if (slopes) {
        // The grade along the step: the mean slope of the two cells along its direction (uphillFactor, inlined).
        const grade = ((sx[o] + sx[p]) * dx + (sz[o] + sz[p]) * dz) / (n >= 4 ? 2 * SQRT2 : 2);
        s *= grade > 0 ? Math.max(umin, 1 - uk * grade) : 1;
      }
      const cost = go + ((n >= 4 ? SQRT2 : 1) * cell) / s;
      if (seen[p] !== run) {
        g[p] = cost;
        prev[p] = o;
        seen[p] = run;
        heap.push(cost + (Math.hypot(jx - gx, jz - gz) * cell) / MAX_SPEED, p);
      } else if (cost < g[p]) { // still in the heap (not done)
        g[p] = cost;
        prev[p] = o;
        heap.lower(cost + (Math.hypot(jx - gx, jz - gz) * cell) / MAX_SPEED, p);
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
  const slopes = !!sx && k.uphillK > 0, uk = k.uphillK, umin = RULES.uphillMin, penalty = fellPenalty();
  const wf = k.waterFactor === undefined ? 1 : k.waterFactor, dry = nav.dry, water = wf !== 1 && !!dry; // cellSpeed
  const { g, prev, seen, done, run, heap } = searchBuffers(nav);
  const gx = goal % nx, gz = Math.floor(goal / nx);
  g[start] = 0; prev[start] = -1; seen[start] = run;
  heap.push((Math.hypot(start % nx - gx, Math.floor(start / nx) - gz) * cell) / MAX_SPEED, start);
  while (heap.size) {
    const o = heap.pop();
    done[o] = run;
    if (o === goal) break;
    const ix = o % nx, iz = (o - ix) / nx, go = g[o];
    // speedOf(o) and tree(o): a pine's cell is blocked in nav.speed and drivable at nav.bare's speed
    let so = speed[o], to = 0;
    if (so === 0) { to = fell[o]; so = to > 0 ? bare[o] : 0; } else if (water && dry[o] > 0) so = Math.min(dry[o], so * wf);
    for (let n = 0; n < 8; n++) {
      const dx = DX[n], dz = DZ[n], jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const p = jz * nx + jx;
      let sp = speed[p], tp = 0;
      if (sp === 0) { tp = fell[p]; sp = tp > 0 ? bare[p] : 0; } else if (water && dry[p] > 0) sp = Math.min(dry[p], sp * wf);
      if (sp === 0 || done[p] === run) continue;
      // diagonal: both orthogonal cells beside the step must be passable; a pine's cell beside it only when the step
      // fells that pine anyway (it is in o or p), so a corner cut never knocks over a pine the route did not pay for
      if (n >= 4) {
        const sa = iz * nx + jx, sb = jz * nx + ix;
        let ssa = speed[sa], ta = 0, ssb = speed[sb], tb = 0; // speedOf and tree of the two cells beside the step
        if (ssa === 0) { ta = fell[sa]; ssa = ta > 0 ? bare[sa] : 0; } else if (water && dry[sa] > 0) ssa = Math.min(dry[sa], ssa * wf);
        if (ssb === 0) { tb = fell[sb]; ssb = tb > 0 ? bare[sb] : 0; } else if (water && dry[sb] > 0) ssb = Math.min(dry[sb], ssb * wf);
        if (ssa === 0 || ssb === 0) continue;
        if ((ta > 0 && ta !== to && ta !== tp) || (tb > 0 && tb !== to && tb !== tp)) continue;
      }
      let s = (so + sp) / 2;
      if (slopes) {
        const grade = ((sx[o] + sx[p]) * dx + (sz[o] + sz[p]) * dz) / (n >= 4 ? 2 * SQRT2 : 2);
        s *= grade > 0 ? Math.max(umin, 1 - uk * grade) : 1;
      }
      const cost = go + ((n >= 4 ? SQRT2 : 1) * cell) / s + (tp > 0 && tp !== to ? penalty : 0);
      if (seen[p] !== run) {
        g[p] = cost;
        prev[p] = o;
        seen[p] = run;
        heap.push(cost + (Math.hypot(jx - gx, jz - gz) * cell) / MAX_SPEED, p);
      } else if (cost < g[p]) { // still in the heap (not done)
        g[p] = cost;
        prev[p] = o;
        heap.lower(cost + (Math.hypot(jx - gx, jz - gz) * cell) / MAX_SPEED, p);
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

// Bends (bendRoute).
const BEND_STEP = 7; // metres between the points of a bent route (well above drive.js LOOKAHEAD)
const BEND_WIDTH = 4.5; // metres a route swings out at most, either side
const BEND_FADE = 25; // metres from either end over which the swing grows
const BEND_SLOWER = 0.95; // a point never moves to ground slower than this share of the speed under the route
const BEND_COST = 1.05; // a bent route takes at most this much longer
const BEND_ROOM = 6; // metres of clear ground wanted either side of the route, two points on and back as well
const BEND_TRIES = [1, 0.6, 0.3];

/** How far (-1..1) unit `id` swings out at (x, z): slow waves over the ground, so planning again on the way keeps the same line. */
function swing(id, x, z) {
  const a = id * 2.399963, b = id * 1.7; // the golden angle: neighbouring ids get unlike waves
  return 0.6 * Math.sin((x * Math.cos(a) + z * Math.sin(a)) / 13 + b) + 0.4 * Math.sin((x * Math.cos(a + 2) + z * Math.sin(a + 2)) / 7.5 + 2 * b);
}

/**
 * The route `points` (findNavPath) with gentle bends of its own for unit `id`, and its corners rounded: a point every BEND_STEP
 * metres, swung out sideways where the ground allows. The ends stay; every leg stays clear and on ground about as fast. The same
 * route when it is short or the bends would cost too much time.
 */
export function bendRoute(nav, points, id, k = DEFAULT_PROFILE) {
  const base = [points[0]], along = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.round(len / BEND_STEP));
    for (let j = 1; j <= n; j++) {
      base.push(j === n ? b : { x: a.x + ((b.x - a.x) * j) / n, z: a.z + ((b.z - a.z) * j) / n });
      along.push(along[along.length - 1] + len / n);
    }
  }
  const total = along[along.length - 1];
  if (total < 2 * BEND_STEP) return points;
  const wf = k.waterFactor, speed = (p) => { const o = cellIndex(nav, p.x, p.z); return o < 0 ? 0 : cellSpeed(nav, o, wf); };
  // Near a choke (a bridge, a gap) every unit keeps to the route itself: groups pass it in file.
  const wide = base.map((p, i) => {
    const q = base[Math.max(0, i - 1)], r = base[Math.min(base.length - 1, i + 1)], len = Math.hypot(r.x - q.x, r.z - q.z) || 1;
    const nx = (-(r.z - q.z) / len) * BEND_ROOM, nz = ((r.x - q.x) / len) * BEND_ROOM;
    return segmentClear(nav, p, { x: p.x + nx, z: p.z + nz }) && segmentClear(nav, p, { x: p.x - nx, z: p.z - nz });
  });
  const roomy = (i) => { for (let j = Math.max(0, i - 2); j <= Math.min(base.length - 1, i + 2); j++) if (!wide[j]) return false; return true; };
  const out = [base[0]];
  for (let i = 1; i < base.length - 1; i++) {
    if (!roomy(i)) { out.push(base[i]); continue; }
    const p = base[i], q = base[i - 1], r = base[i + 1], last = out[out.length - 1];
    const tx = r.x - q.x, tz = r.z - q.z, len = Math.hypot(tx, tz) || 1;
    const w = BEND_WIDTH * swing(id, p.x, p.z) * Math.min(1, along[i] / BEND_FADE, (total - along[i]) / BEND_FADE);
    // Half way to the middle of its neighbours (a corner is cut), plus the swing across the way.
    const dx = ((q.x + r.x) / 2 - p.x) / 2 - (tz / len) * w, dz = ((q.z + r.z) / 2 - p.z) / 2 + (tx / len) * w;
    const least = speed(p) * BEND_SLOWER;
    let best = p; // always clear from the last point: that one was chosen with p in sight
    for (const s of BEND_TRIES) {
      const c = { x: p.x + dx * s, z: p.z + dz * s };
      if (speed(c) >= least && segmentClear(nav, last, c) && segmentClear(nav, c, r)) { best = c; break; }
    }
    out.push(best);
  }
  out.push(base[base.length - 1]);
  const time = (route) => { let t = 0; for (let i = 1; i < route.length; i++) t += segmentTime(nav, route[i - 1], route[i], k); return t; };
  return time(out) <= time(points) * BEND_COST ? out : points;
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

/**
 * Binary min-heap of the cells of one search by priority, equal priorities first-in first: the order the plain heap
 * (tests/helpers/navpath_old.js: a cell pushed again each time it gets cheaper, stale entries skipped when they pop)
 * takes the cells out in. Here a cell is in the heap once, under the least (priority, push number) of all the pushes
 * the plain heap would hold for it: lower() gives it a new number only when its priority really drops, and keeps the
 * old one when the sum rounds to the same priority (the plain heap's older entry pops first then). The key and the
 * position in the heap live per cell, so a cell moves up without a search for it.
 */
export class CellHeap {
  constructor(n) {
    this.pri = new Float64Array(n); // per cell: its key, priority then push number
    this.ord = new Float64Array(n);
    this.pos = new Int32Array(n); // per cell in the heap: its slot
    this.id = new Int32Array(n); // per slot: the cell
    this.size = 0;
    this.count = 0;
  }
  /** A cell not in the heap. */
  push(priority, cell) {
    this.pri[cell] = priority; this.ord[cell] = this.count++;
    this.up(this.size++, cell);
  }
  /** A cell in the heap found at `priority`, never above its own. */
  lower(priority, cell) {
    if (!(priority < this.pri[cell])) { this.count++; return; } // the same priority: the older push stays first
    this.pri[cell] = priority; this.ord[cell] = this.count++;
    this.up(this.pos[cell], cell);
  }
  up(i, cell) {
    const pri = this.pri, ord = this.ord, pos = this.pos, ids = this.id;
    const xp = pri[cell], xo = ord[cell];
    while (i > 0) {
      const p = (i - 1) >> 1, c = ids[p], cp = pri[c];
      if (!(xp < cp || (xp === cp && xo < ord[c]))) break;
      ids[i] = c; pos[c] = i;
      i = p;
    }
    ids[i] = cell; pos[cell] = i;
  }
  pop() {
    const pri = this.pri, ord = this.ord, pos = this.pos, ids = this.id;
    const top = ids[0];
    const last = --this.size;
    if (last > 0) {
      const x = ids[last], xp = pri[x], xo = ord[x];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= last) break;
        let m = ids[l], mp = pri[m], mi = l;
        const r = l + 1;
        if (r < last) { const c = ids[r], cp = pri[c]; if (cp < mp || (cp === mp && ord[c] < ord[m])) { m = c; mp = cp; mi = r; } }
        if (!(mp < xp || (mp === xp && ord[m] < xo))) break;
        ids[i] = m; pos[m] = i;
        i = mi;
      }
      ids[i] = x; pos[x] = i;
    }
    return top;
  }
}
