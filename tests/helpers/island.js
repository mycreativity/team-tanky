// Shared checks for the hand-built island levels (tests/island_01.test.js,
// tests/island_02.test.js): navigation grid variants (gates across the island, closed boxes,
// regions), ground weights, plateau heights, woods as tree clusters and the C4 empty-window
// scan. Not a test file itself.

import { GROUND, GROUND_SPEED, propColliders, sampleHeight, sampleNormal } from '../../src/world/level.js';
import { MAX_SLOPE_TAN, WATER_LEVEL, applyObstacles, regionAt, relabelRegions } from '../../src/world/navgrid.js';

const SEA_BODY_DEPTH = -0.25; // the upcoming rule (feat/mud-driving): a body this deep anywhere is blocked

/** The height node nearest each nav cell's centre: (o) -> metres. */
function cellHeight(level, nav) {
  const h = level.height;
  return (o) => {
    const ix = o % nav.nx, iz = Math.floor(o / nav.nx);
    const hi = Math.min(h.nx - 1, Math.round((ix * nav.cell) / h.cell)), hj = Math.min(h.nz - 1, Math.round((iz * nav.cell) / h.cell));
    return h.data[hj * h.nx + hi];
  };
}

/** True when the shore map reads the cell's centre as sea. */
function cellSea(level, nav) {
  const s = level.shore;
  return (o) => {
    const x = nav.minX + (o % nav.nx) * nav.cell, z = nav.minZ + Math.floor(o / nav.nx) * nav.cell;
    const i = Math.min(s.nx - 1, Math.round((x - level.minX) / s.cell)), j = Math.min(s.nz - 1, Math.round((z - level.minZ) / s.cell));
    return s.data[j * s.nx + i] < 128;
  };
}

/**
 * Inland water bodies: the cells whose ground lies below the water level, joined side to
 * side. Returns [{cells, min, sea}]: the cell indices, the lowest ground and whether any cell
 * lies on the shore map's sea.
 */
export function waterBodies(level, nav) {
  const n = nav.nx * nav.nz, at = cellHeight(level, nav), sea = cellSea(level, nav);
  const label = new Int32Array(n).fill(-1), out = [];
  for (let s0 = 0; s0 < n; s0++) {
    if (label[s0] >= 0 || at(s0) >= WATER_LEVEL) continue;
    const body = { cells: [], min: Infinity, sea: false }, stack = [s0];
    label[s0] = out.length;
    while (stack.length) {
      const o = stack.pop();
      body.cells.push(o);
      body.min = Math.min(body.min, at(o));
      if (!body.sea && sea(o)) body.sea = true;
      const ix = o % nav.nx;
      for (const q of [ix > 0 ? o - 1 : -1, ix < nav.nx - 1 ? o + 1 : -1, o - nav.nx, o + nav.nx]) {
        if (q >= 0 && q < n && label[q] < 0 && at(q) < WATER_LEVEL) { label[q] = out.length; stack.push(q); }
      }
    }
    out.push(body);
  }
  return out;
}

/**
 * The grid under the shallow-water rule that is coming (feat/mud-driving): a water body that
 * touches the sea or dips below -0.25 m stays blocked; any other is driven at its ground's
 * speed (slow where it is mud), unless steep or rock. Blocking props are applied again.
 */
export function shallowWaterNav(level, nav) {
  const copy = { ...nav, speed: nav.speed.slice(), region: nav.region.slice() };
  const h = level.height, g = level.ground, r = 4, d = 2; // the 4 m smoothing box and 1 m differences, in nodes
  const box = (i, j) => {
    let sum = 0, k = 0;
    for (let jj = Math.max(0, j - r); jj <= Math.min(h.nz - 1, j + r); jj++) {
      for (let ii = Math.max(0, i - r); ii <= Math.min(h.nx - 1, i + r); ii++) { sum += h.data[jj * h.nx + ii]; k++; }
    }
    return sum / k;
  };
  const ROCK = GROUND.indexOf('rock');
  for (const body of waterBodies(level, nav)) {
    if (body.sea || body.min < SEA_BODY_DEPTH) continue;
    for (const o of body.cells) {
      const ix = o % nav.nx, iz = Math.floor(o / nav.nx);
      const hi = Math.min(h.nx - 1, Math.round((ix * nav.cell) / h.cell)), hj = Math.min(h.nz - 1, Math.round((iz * nav.cell) / h.cell));
      const i0 = Math.max(0, hi - d), i1 = Math.min(h.nx - 1, hi + d), j0 = Math.max(0, hj - d), j1 = Math.min(h.nz - 1, hj + d);
      const gx = (box(i1, hj) - box(i0, hj)) / ((i1 - i0) * h.cell), gz = (box(hi, j1) - box(hi, j0)) / ((j1 - j0) * h.cell);
      const t = (Math.min(g.nz - 1, hj) * g.nx + Math.min(g.nx - 1, hi)) * 8;
      if (Math.hypot(gx, gz) > MAX_SLOPE_TAN || g.data[t + ROCK] > 127) continue;
      let sum = 0, rest = 0;
      GROUND.forEach((k, c) => { if (c !== ROCK) { sum += g.data[t + c] * GROUND_SPEED[k]; rest += g.data[t + c]; } });
      copy.speed[o] = rest ? sum / rest : 0;
    }
  }
  return applyObstacles(copy, level.props);
}

/** Ground weight 0..1 of channel c (GROUND order) at the nearest texel to (x, z). */
export function weight(level, c, x, z) {
  const g = level.ground;
  const ix = Math.min(g.nx - 1, Math.max(0, Math.round((x - level.minX) / g.cell)));
  const iz = Math.min(g.nz - 1, Math.max(0, Math.round((z - level.minZ) / g.cell)));
  return g.data[(iz * g.nx + ix) * 8 + c] / 255;
}

/** A copy of the grid with its own speeds; `change` edits it, then regions are relabelled. */
export function variant(nav, change) {
  const copy = { ...nav, speed: nav.speed.slice(), region: nav.region.slice() };
  change(copy);
  relabelRegions(copy);
  return copy;
}

/** Calls fn(index, x, z) for every cell centre of the grid. */
export function forEachCell(nav, fn) {
  for (let iz = 0; iz < nav.nz; iz++) {
    for (let ix = 0; ix < nav.nx; ix++) fn(iz * nav.nx + ix, nav.minX + ix * nav.cell, nav.minZ + iz * nav.cell);
  }
}

/**
 * Closes every section (a cross-section {x, <route>: z, ...} of the island, 6 m thick) except
 * a `gap` round each listed route's crossing.
 */
export function onlyRoutes(nav, sections, routes, gap) {
  forEachCell(nav, (o, cx, cz) => {
    for (const sec of sections) {
      if (Math.abs(cx - sec.x) < 3 && routes.every((r) => Math.abs(cz - sec[r]) > gap)) nav.speed[o] = 0;
    }
  });
}

/** Closes every cell within the box {x0, x1, z0, z1}. */
export function closeBox(nav, box) {
  forEachCell(nav, (o, cx, cz) => {
    if (cx >= box.x0 && cx <= box.x1 && cz >= box.z0 && cz <= box.z1) nav.speed[o] = 0;
  });
}

/** True when the level's two bases lie in one drivable region. */
export function joined(nav, level) {
  const [a, b] = level.bases;
  const ra = regionAt(nav, a.x, a.z);
  return ra > 0 && ra === regionAt(nav, b.x, b.z);
}

export function median(values) {
  const v = values.slice().sort((p, q) => p - q);
  return v[Math.floor(v.length / 2)];
}

/**
 * The plateau's top (median of its inner box `top`), the ground round its foot (median of an
 * elliptical ring `ring` [r0, r1] about (x, z), heights between 0.5 m and `ringMax`) and the
 * rise between them.
 */
export function plateauRise(level, pl, ringMax = 12) {
  const top = [], ring = [];
  for (let z = pl.top.z0; z <= pl.top.z1; z += 2) for (let x = pl.top.x0; x <= pl.top.x1; x += 2) top.push(sampleHeight(level, x, z));
  for (let a = 0; a < 2 * Math.PI; a += Math.PI / 48) {
    for (let r = pl.ring[0]; r <= pl.ring[1]; r += 4) {
      const x = pl.x + r * Math.cos(a), z = pl.z + 0.75 * r * Math.sin(a), h = sampleHeight(level, x, z);
      if (h > 0.5 && h < ringMax) ring.push(h); // land round it, not the sea or another plateau
    }
  }
  return { top: median(top), foot: median(ring), rise: median(top) - median(ring) };
}

/** Centre of the high ground in a box: the mean of points above `h`. */
export function centroidAbove(level, box, h) {
  let sx = 0, sz = 0, n = 0;
  for (let z = box.z0; z <= box.z1; z += 2) for (let x = box.x0; x <= box.x1; x += 2) {
    if (sampleHeight(level, x, z) > h) { sx += x; sz += z; n++; }
  }
  return { x: sx / n, z: sz / n };
}

/** Pines grouped into woods: clusters linked within `link` metres. */
export function woods(level, link = 12) {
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

export const centre = (ps) => ({ x: ps.reduce((a, p) => a + p.x, 0) / ps.length, z: ps.reduce((a, p) => a + p.z, 0) / ps.length });

/**
 * C4: the 20 x 20 m windows of open land (sampled on a 1 m grid) that hold no prop. Returns
 * {windows, empty}: the number of open windows scanned and the corners of the empty ones.
 */
export function emptyWindows(level) {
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
  return { windows, empty };
}
