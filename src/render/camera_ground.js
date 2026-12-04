// What the camera rig (camera_rig.js) needs to know about the level, as two questions it can
// ask every frame cheaply. Pure JavaScript, no Three.js.
//
//   height(x, z, r)   the ground (the sea surface over water) around (x, z), averaged over
//                     roughly r metres: the height the camera focuses on at close zoom.
//   ceiling(x, z, r)  at least the highest thing within r metres of (x, z): the ground or sea
//                     plus MOVER_HEIGHT (a tank standing there), and the top of every prop
//                     (a pine's crown, a rock tor, the ruin tower). The camera stays above it.
//   top               the highest thing on the whole level (ceiling never says more).
//
// Both change continuously with x, z and r, so panning across a cliff edge or into a wood
// moves the camera smoothly, never in a jump.
//
// height reads a pyramid of mean-ground grids (cells of BASE_CELL metres, each next level
// twice as coarse), bilinearly between cell centres and linearly between the two levels whose
// cells are about r wide.
//
// ceiling reads one grid of BASE_CELL cells, each holding the highest thing in it (every prop
// at its model's height profile: how high it reaches at each distance from its axis). A cell at distance s from (x, z) (0 when the point is
// inside it) counts with its value minus SLOPE x (s - r) beyond r, in full within r; the
// answer is the largest of these. Every cell that holds something within r counts in full, so
// it is an upper bound; and the camera rises at most SLOPE metres per metre it is panned or
// the radius changes, ahead of a wood or a cliff rather than when it is already over it.

import { sampleHeight } from '../world/level.js';

export const BASE_CELL = 4; // metres
export const MOVER_HEIGHT = 5; // metres above the ground: the tallest tank is 4.7 m
export const SLOPE = 0.5; // how fast a high thing beyond r stops counting, metres per metre

export const PROFILE_STEP = 0.25; // metres (at scale 1) between the radii of a model's height profile
const PROFILE_PIECE = 0.5; // metres: triangles are cut into pieces at most about this long for the profile

/**
 * A model's height profile around its vertical axis: heights[b] is at least the height of
 * every point of the model at b x PROFILE_STEP metres or more from the axis (at scale 1).
 * Built per triangle, cut into pieces of about PROFILE_PIECE: a piece's highest corner counts
 * out to its corner furthest from the axis, so it holds between the corners too (no point of
 * a triangle is higher than its highest corner or further out than its furthest). A pine is
 * high only near its trunk, a hut over its roof.
 * @param {Array<{positions: ArrayLike<number>, index?: ArrayLike<number> | null}>} parts
 *   each mesh's corner positions (x, y, z after its node transform) and triangle index
 *   (without one, every three corners are a triangle)
 * @returns {Float32Array | null} null for a model without triangles
 */
export function radialProfile(parts) {
  const tris = []; // [height, radius] per piece
  let rMax = 0;
  const piece = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    const r = Math.max(Math.hypot(ax, az), Math.hypot(bx, bz), Math.hypot(cx, cz));
    tris.push(Math.max(ay, by, cy), r);
    if (r > rMax) rMax = r;
  };
  for (const { positions: p, index } of parts) {
    const n = index ? index.length : p.length / 3;
    for (let t = 0; t + 2 < n; t += 3) {
      const a = (index ? index[t] : t) * 3, b = (index ? index[t + 1] : t + 1) * 3, c = (index ? index[t + 2] : t + 2) * 3;
      const edge = Math.max(dist3(p, a, b), dist3(p, b, c), dist3(p, c, a));
      const m = Math.min(16, Math.max(1, Math.ceil(edge / PROFILE_PIECE)));
      // The triangle in m x m pieces: corner (i, j) is a + (b - a) i / m + (c - a) j / m.
      const at = (i, j, k) => p[a + k] + (p[b + k] - p[a + k]) * i / m + (p[c + k] - p[a + k]) * j / m;
      for (let i = 0; i < m; i++) {
        for (let j = 0; i + j < m; j++) {
          piece(at(i, j, 0), at(i, j, 1), at(i, j, 2), at(i + 1, j, 0), at(i + 1, j, 1), at(i + 1, j, 2), at(i, j + 1, 0), at(i, j + 1, 1), at(i, j + 1, 2));
          if (i + j + 1 < m) piece(at(i + 1, j, 0), at(i + 1, j, 1), at(i + 1, j, 2), at(i + 1, j + 1, 0), at(i + 1, j + 1, 1), at(i + 1, j + 1, 2), at(i, j + 1, 0), at(i, j + 1, 1), at(i, j + 1, 2));
        }
      }
    }
  }
  if (!tris.length) return null;
  const heights = new Float32Array(Math.floor(rMax / PROFILE_STEP) + 1).fill(-Infinity);
  for (let i = 0; i < tris.length; i += 2) {
    const b = Math.floor(tris[i + 1] / PROFILE_STEP); // this triangle reaches out into bin b
    if (tris[i] > heights[b]) heights[b] = tris[i];
  }
  for (let b = heights.length - 2; b >= 0; b--) heights[b] = Math.max(heights[b], heights[b + 1]); // and counts at every smaller radius
  return heights;
}

/**
 * Every prop with its model's height profile: [{x, z, foot, scale, profile}].
 * @param {Array<{kind, x, y, z, scale}>} props level.props
 * @param {(kind: string) => (Float32Array | null)} profileOf the kind's radialProfile, or
 *   null for a kind without a model
 */
export function propShapes(props, profileOf) {
  const out = [];
  for (const p of props) {
    const profile = profileOf(p.kind);
    if (profile) out.push({ x: p.x, z: p.z, foot: p.y, scale: p.scale, profile });
  }
  return out;
}

/** The highest a prop shape reaches at s metres from its axis (-Infinity beyond its reach). */
export function shapeHeightAt(shape, s) {
  const b = Math.floor(Math.max(0, s) / shape.scale / PROFILE_STEP);
  return b < shape.profile.length ? shape.foot + shape.scale * shape.profile[b] : -Infinity;
}

/**
 * @param {object} level the Level (height grid, minX, minZ, width, depth)
 * @param {Array<{x, z, foot, scale, profile}>} [shapes] the props (propShapes)
 * @returns {{height(x, z, r): number, ceiling(x, z, r): number, top: number}}
 */
export function createCameraGround(level, shapes = []) {
  const h = level.height;
  const nx = Math.max(1, Math.ceil(level.width / BASE_CELL));
  const nz = Math.max(1, Math.ceil(level.depth / BASE_CELL));
  const sum = new Float64Array(nx * nz), count = new Uint32Array(nx * nz);
  const high = new Float32Array(nx * nz).fill(MOVER_HEIGHT); // the sea with a tank on it, at least
  const perCell = BASE_CELL / h.cell;
  for (let iz = 0; iz < h.nz; iz++) {
    const cz = Math.min(nz - 1, Math.floor(iz / perCell));
    for (let ix = 0; ix < h.nx; ix++) {
      const c = cz * nx + Math.min(nx - 1, Math.floor(ix / perCell));
      const v = Math.max(0, h.data[iz * h.nx + ix]);
      sum[c] += v; count[c]++;
      if (v + MOVER_HEIGHT > high[c]) high[c] = v + MOVER_HEIGHT;
    }
  }
  // A grid node on a cell's edge belongs to one cell only, but the ground between nodes is a
  // blend of both sides: give every cell the highest of its edge neighbours' nodes too.
  const own = high.slice();
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      let m = own[j * nx + i];
      if (i + 1 < nx) m = Math.max(m, own[j * nx + i + 1]);
      if (j + 1 < nz) m = Math.max(m, own[(j + 1) * nx + i]);
      if (i + 1 < nx && j + 1 < nz) m = Math.max(m, own[(j + 1) * nx + i + 1]);
      high[j * nx + i] = m;
    }
  }
  // Each prop raises the cells it reaches to its height at the cell's nearest point. Its foot
  // is never taken below the ground there (the views sink models a little, never raise them).
  for (const sh of shapes) {
    const t = { ...sh, foot: Math.max(sh.foot, sampleHeight(level, sh.x, sh.z)) };
    const r = t.profile.length * PROFILE_STEP * t.scale;
    const u = (t.x - level.minX) / BASE_CELL, v = (t.z - level.minZ) / BASE_CELL;
    const i0 = clampInt(Math.floor(u - r / BASE_CELL), nx), i1 = clampInt(Math.floor(u + r / BASE_CELL), nx);
    const j0 = clampInt(Math.floor(v - r / BASE_CELL), nz), j1 = clampInt(Math.floor(v + r / BASE_CELL), nz);
    for (let j = j0; j <= j1; j++) {
      const dz = cellDistance(v, j, nz) * BASE_CELL;
      for (let i = i0; i <= i1; i++) {
        const dx = cellDistance(u, i, nx) * BASE_CELL;
        const top = shapeHeightAt(t, Math.hypot(dx, dz));
        if (top > high[j * nx + i]) high[j * nx + i] = top;
      }
    }
  }
  let top = MOVER_HEIGHT;
  for (const v of high) if (v > top) top = v;

  // The mean-ground pyramid: level 0 is BASE_CELL, each next one twice as coarse, down to one cell.
  const mean = [];
  let lv = { nx, nz, cell: BASE_CELL, sum, count };
  for (;;) {
    const m = new Float32Array(lv.nx * lv.nz);
    for (let i = 0; i < m.length; i++) m[i] = lv.count[i] ? lv.sum[i] / lv.count[i] : 0;
    mean.push({ nx: lv.nx, nz: lv.nz, cell: lv.cell, data: m });
    if (lv.nx === 1 && lv.nz === 1) break;
    const n2x = Math.ceil(lv.nx / 2), n2z = Math.ceil(lv.nz / 2);
    const s2 = new Float64Array(n2x * n2z), c2 = new Uint32Array(n2x * n2z);
    for (let j = 0; j < lv.nz; j++) {
      for (let i = 0; i < lv.nx; i++) {
        const a = j * lv.nx + i, b = (j >> 1) * n2x + (i >> 1);
        s2[b] += lv.sum[a]; c2[b] += lv.count[a];
      }
    }
    lv = { nx: n2x, nz: n2z, cell: lv.cell * 2, sum: s2, count: c2 };
  }
  const last = mean.length - 1;

  /** Bilinear read between cell centres; outside the grid the edge cells continue. */
  const read = (g, x, z) => {
    const u = clampF((x - level.minX) / g.cell - 0.5, g.nx - 1), v = clampF((z - level.minZ) / g.cell - 0.5, g.nz - 1);
    const i = Math.min(Math.max(0, g.nx - 2), Math.floor(u)), j = Math.min(Math.max(0, g.nz - 2), Math.floor(v));
    const i1 = Math.min(g.nx - 1, i + 1), j1 = Math.min(g.nz - 1, j + 1);
    const fu = u - i, fv = v - j, d = g.data;
    const a = d[j * g.nx + i] + (d[j * g.nx + i1] - d[j * g.nx + i]) * fu;
    const b = d[j1 * g.nx + i] + (d[j1 * g.nx + i1] - d[j1 * g.nx + i]) * fu;
    return a + (b - a) * fv;
  };

  return {
    top,
    height(x, z, r) {
      const l = Math.log2(Math.max(r, BASE_CELL) / BASE_CELL); // the level whose cell is about r
      const k = Math.min(last, Math.floor(l)), f = l - Math.floor(l);
      const a = read(mean[k], x, z);
      return k >= last || f <= 0 ? a : a + (read(mean[k + 1], x, z) - a) * f;
    },
    ceiling(x, z, r) {
      const u = (x - level.minX) / BASE_CELL, v = (z - level.minZ) / BASE_CELL;
      // The cell under the point counts in full; nothing further than r + (top - that) / SLOPE can beat it.
      let best = high[clampInt(Math.floor(v), nz) * nx + clampInt(Math.floor(u), nx)];
      const reach = (r + (top - best) / SLOPE) / BASE_CELL;
      const i0 = clampInt(Math.floor(u - reach), nx), i1 = clampInt(Math.floor(u + reach), nx);
      const j0 = clampInt(Math.floor(v - reach), nz), j1 = clampInt(Math.floor(v + reach), nz);
      for (let j = j0; j <= j1; j++) {
        const dz = cellDistance(v, j, nz) * BASE_CELL;
        for (let i = i0; i <= i1; i++) {
          const val = high[j * nx + i];
          if (val <= best) continue;
          const dx = cellDistance(u, i, nx) * BASE_CELL;
          const beyond = Math.hypot(dx, dz) - r;
          const c = beyond > 0 ? val - SLOPE * beyond : val;
          if (c > best) best = c;
        }
      }
      return best;
    },
  };
}

/**
 * Distance, in cells, from grid coordinate u to cell i along one axis (0 inside it). The edge
 * cells reach on outwards: a prop beyond the level's edge counts in the edge cell.
 */
function cellDistance(u, i, n) {
  const lo = i === 0 ? -Infinity : i, hi = i === n - 1 ? Infinity : i + 1;
  return Math.max(0, lo - u, u - hi);
}

function dist3(p, a, b) {
  return Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
}

function clampInt(i, n) { return i < 0 ? 0 : i >= n ? n - 1 : i; }
function clampF(u, hi) { return u > 0 ? (u < hi ? u : hi) : 0; }
