// A uniform grid of bodies (issue #132): the live tanks and the wrecks of one step, so the drive
// (drive.js) and combat (combat.js) look only at the bodies in the cells near a point rather
// than at every body. Pure JavaScript, no randomness.
//
// The grid holds indices into the list it was filled from (`bodies`), never positions: a query
// returns the indices of every body in the cells that a square round the point touches, in
// ascending order, and the caller reads x and z live from the bodies and applies its own exact
// test. So a query gives a superset of the bodies within `radius` metres, in the order of the
// list, and a loop over it finds the same "first" and the same ties as a loop over the whole
// list. The caller's radius has to be a safe upper bound of the distance at which a body can
// still change its result.
//
// Cells are BODY_CELL metres, over the box round the bodies when the grid is filled; a body
// outside that box later counts in the nearest edge cell (clamped), and so does a query, so
// it is still found. A body that moves calls `move(i)` (stepMatch does after each tank drove),
// which puts it in its new cell. Per body the grid also keeps its radius (drive.js bodyRadius,
// read once per fill: ?admin may change RULES between steps) and whether it is a wreck (a kind
// but no hp, as drive.js reach counts it).
//
// BODY_GRID.on = false makes every query return the whole list (0 .. limit - 1): the brute
// force the tests compare the grid against (tests/body_grid.test.js).

import { bodyRadiusOf } from './rules.js';

export const BODY_CELL = 8; // metres per cell
export const BODY_GRID = { on: true };
const MAX_CELLS = 1 << 16; // a box this many cells or more gets bigger cells

/** An empty grid; fill it with fillBodyGrid. Reuse it: the arrays grow and are kept. */
export function createBodyGrid() {
  return {
    bodies: [], length: 0, tanks: 0, maxRad: 0, grid: null,
    rad: new Float64Array(64), wreck: new Uint8Array(64),
    minX: 0, minZ: 0, cell: BODY_CELL, nx: 1, nz: 1,
    head: new Int32Array(1), next: new Int32Array(64), prev: new Int32Array(64), at: new Int32Array(64),
    out: new Int32Array(64), mark: new Uint8Array(64),
    /** The view of the first `tanks` bodies only (the live tanks): what a salvage tank avoids. */
    tankView: null,
    move(i) { moveBody(this, i); },
    query(x, z, radius, limit = this.length) { return queryBodies(this, x, z, radius, limit); },
  };
}

/**
 * Fills `g` with `bodies`, of which the first `tanks` are the live tanks (the rest wrecks or
 * circles). Returns `g`. g.length is bodies.length, so `others.length` reads as for the list;
 * g.tankView ({grid, length: tanks}) stands for the first `tanks` bodies alone.
 */
export function fillBodyGrid(g, bodies, tanks = bodies.length) {
  const n = bodies.length;
  if (g.rad.length < n) {
    const cap = Math.max(n, g.rad.length * 2);
    g.rad = new Float64Array(cap); g.wreck = new Uint8Array(cap);
    g.next = new Int32Array(cap); g.prev = new Int32Array(cap); g.at = new Int32Array(cap); g.out = new Int32Array(cap); g.mark = new Uint8Array(cap);
  }
  g.bodies = bodies; g.length = n; g.tanks = tanks; g.grid = g; // the grid is its own view of all its bodies
  g.tankView = { grid: g, length: tanks };
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, maxRad = 0;
  for (let i = 0; i < n; i++) {
    const o = bodies[i];
    const r = o.r ?? bodyRadiusOf(o.kind);
    g.rad[i] = r; g.wreck[i] = o.kind !== undefined && o.hp === undefined ? 1 : 0;
    if (r > maxRad) maxRad = r;
    if (o.x < minX) minX = o.x;
    if (o.x > maxX) maxX = o.x;
    if (o.z < minZ) minZ = o.z;
    if (o.z > maxZ) maxZ = o.z;
  }
  g.maxRad = maxRad;
  let cell = BODY_CELL;
  if (n === 0) { minX = minZ = 0; maxX = maxZ = 0; }
  while ((Math.floor((maxX - minX) / cell) + 1) * (Math.floor((maxZ - minZ) / cell) + 1) >= MAX_CELLS) cell *= 2;
  g.cell = cell; g.minX = minX; g.minZ = minZ;
  g.nx = Math.floor((maxX - minX) / cell) + 1; g.nz = Math.floor((maxZ - minZ) / cell) + 1;
  const cells = g.nx * g.nz;
  if (g.head.length < cells) g.head = new Int32Array(Math.max(cells, g.head.length * 2));
  g.head.fill(-1, 0, cells);
  for (let i = 0; i < n; i++) link(g, i, cellAt(g, bodies[i].x, bodies[i].z));
  return g;
}

const clamp = (v, hi) => (v < 0 ? 0 : v > hi ? hi : v);

function cellAt(g, x, z) {
  const ix = clamp(Math.floor((x - g.minX) / g.cell), g.nx - 1), iz = clamp(Math.floor((z - g.minZ) / g.cell), g.nz - 1);
  return iz * g.nx + ix;
}

function link(g, i, c) {
  const h = g.head[c];
  g.next[i] = h; g.prev[i] = -1;
  if (h >= 0) g.prev[h] = i;
  g.head[c] = i; g.at[i] = c;
}

function unlink(g, i) {
  const p = g.prev[i], q = g.next[i];
  if (p >= 0) g.next[p] = q; else g.head[g.at[i]] = q;
  if (q >= 0) g.prev[q] = p;
}

/** Body `i` moved: into the cell it stands in now. */
function moveBody(g, i) {
  const o = g.bodies[i], c = cellAt(g, o.x, o.z);
  if (c === g.at[i]) return;
  unlink(g, i);
  link(g, i, c);
}

/**
 * The indices below `limit` of every body in the cells within `radius` metres of (x, z) (the
 * square round the circle), ascending, in g.out[0 .. count - 1]. Returns the count. The
 * array is reused by the next query.
 */
function queryBodies(g, x, z, radius, limit) {
  const out = g.out;
  let k = 0;
  if (!BODY_GRID.on || !(radius < Infinity)) {
    for (let i = 0; i < limit; i++) out[k++] = i;
    return k;
  }
  const ix0 = clamp(Math.floor((x - radius - g.minX) / g.cell), g.nx - 1), ix1 = clamp(Math.floor((x + radius - g.minX) / g.cell), g.nx - 1);
  const iz0 = clamp(Math.floor((z - radius - g.minZ) / g.cell), g.nz - 1), iz1 = clamp(Math.floor((z + radius - g.minZ) / g.cell), g.nz - 1);
  if (ix0 === 0 && iz0 === 0 && ix1 === g.nx - 1 && iz1 === g.nz - 1) { // every cell: the whole list
    for (let i = 0; i < limit; i++) out[k++] = i;
    return k;
  }
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let i = g.head[iz * g.nx + ix]; i >= 0; i = g.next[i]) if (i < limit) out[k++] = i;
    }
  }
  if (k > 24 && k * 8 > limit) { // many: mark them and read them back in order, cheaper than a sort
    const mark = g.mark;
    for (let j = 0; j < k; j++) mark[out[j]] = 1;
    k = 0;
    for (let i = 0; i < limit; i++) if (mark[i]) { mark[i] = 0; out[k++] = i; }
  } else if (k > 1) sortInts(out, k);
  return k;
}

/** Sorts a[0 .. k - 1] ascending: insertion sort for short runs, the typed array's own sort otherwise. */
function sortInts(a, k) {
  if (k > 24) { a.subarray(0, k).sort(); return; }
  for (let i = 1; i < k; i++) {
    const v = a[i];
    let j = i - 1;
    while (j >= 0 && a[j] > v) { a[j + 1] = a[j]; j--; }
    a[j + 1] = v;
  }
}
