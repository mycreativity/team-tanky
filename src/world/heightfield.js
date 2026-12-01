// The height of the world: a regular grid of heights derived from the hex map.
//
// Height at a point starts as the weighted mean h0 of the elevation of its hex and its six
// neighbours (weights in hexblend.js), as in the plan. Two documented sharpening steps turn
// that into `base` (see CLIFF_CLAMP and MAX_BASE_SLOPE below): far-off cliff neighbours
// are clamped so they cannot tilt a one-level crossing, and the steepest walls are capped
// near the plain mean's own steepest slope. `base` is continuous, exactly the hex height at
// a hex centre, and navigation measures slope on it: over seeds 0-49 every one-level
// crossing stays under slope 0.81 on the line between the centres, every cliff of two or
// more levels exceeds 1.2 somewhere on that line (MAX_SLOPE_TAN is 0.95).
// `data` adds the visible detail on top: gentle swells (target R1), small bumps per
// terrain type, and mud lying 0.4 m lower (target R4).
//
// Both are plain Float32Arrays indexed iz * nx + ix, so later steps can write craters
// into them and send them to the GPU again.

import { HEX_SIZE, HEX_SPACING, ROW_SPACING } from '../sim/hex.js';
import { fbm } from '../sim/rng.js';
import { TERRAIN } from '../sim/terrain.js';
import { createHexTable, blendAt } from './hexblend.js';

export const HF_CELL = 2; // metres between grid points
const SEA_MARGIN = 60; // metres of sea around the outermost hexes
const OUTSIDE_HEIGHT = -3;

// Per terrain number (SEA, SAND, GRASS, PATH, MUD, FOREST, ROCK).
const BUMP_AMPLITUDE = [0, 0.15, 0.35, 0.1, 0.1, 0.5, 1.2];
const ROLLING = [0, 1, 1, 0, 0, 1, 0]; // swells lie over sand, grass and forest
const ROLLING_AMPLITUDE = 0.6;
const MUD_DIP = 0.4;

/** All hexes plus 60 m of sea around them, rounded outwards to HF_CELL. */
export function worldBounds(map) {
  const down = (v) => Math.floor(v / HF_CELL) * HF_CELL;
  const up = (v) => Math.ceil(v / HF_CELL) * HF_CELL;
  return {
    minX: down(-HEX_SPACING / 2 - SEA_MARGIN),
    minZ: down(-HEX_SIZE - SEA_MARGIN),
    maxX: up(map.cols * HEX_SPACING + SEA_MARGIN),
    maxZ: up((map.rows - 1) * ROW_SPACING + HEX_SIZE + SEA_MARGIN),
  };
}

export function buildHeightfield(map) {
  const b = worldBounds(map);
  const cell = HF_CELL;
  const nx = (b.maxX - b.minX) / cell + 1, nz = (b.maxZ - b.minZ) / cell + 1;
  const data = new Float32Array(nx * nz), base = new Float32Array(nx * nz);
  const h = new Float64Array(nx * nz); // base before the slope cap
  const table = createHexTable(map);
  const seed = map.seed >>> 0;
  const idx = new Int32Array(7), wt = new Float64Array(7);
  for (let iz = 0; iz < nz; iz++) {
    const z = b.minZ + iz * cell;
    for (let ix = 0; ix < nx; ix++) {
      const x = b.minX + ix * cell;
      blendAt(table, x, z, idx, wt);
      let sw = 0, se = 0, sa = 0, sr = 0, sm = 0;
      for (let k = 0; k < 7; k++) {
        const w = wt[k];
        if (w === 0) continue;
        const i = idx[k], t = table.terr[i];
        sw += w;
        se += w * table.elev[i];
        sa += w * BUMP_AMPLITUDE[t];
        sr += w * ROLLING[t];
        if (t === TERRAIN.MUD) sm += w;
      }
      const o = iz * nx + ix;
      if (sw === 0) { h[o] = OUTSIDE_HEIGHT; continue; }
      h[o] = clampedMean(table, idx, wt, se / sw, sw);
      let detail = 0;
      if (sr > 0) detail += (fbm(seed + 1, x / 30, z / 30, 2) - 0.5) * 2 * ROLLING_AMPLITUDE * (sr / sw);
      if (sa > 0) detail += (fbm(seed, x / 9, z / 9) - 0.5) * 2 * (sa / sw);
      detail -= MUD_DIP * (sm / sw);
      data[o] = detail; // the base is added once the slope cap has run
    }
  }
  capSlope(h, nx, nz, MAX_BASE_SLOPE * cell);
  for (let o = 0; o < h.length; o++) {
    base[o] = h[o];
    data[o] += h[o];
  }
  return { minX: b.minX, minZ: b.minZ, cell, nx, nz, data, base };
}

/**
 * Cliff sharpening of the plain weighted mean h0 (documented deviation from the plan's
 * formula, interface unchanged). Each hex elevation is clamped to h0 +- CLIFF_CLAMP before
 * averaging again with the same weights. Clamping is relative to h0, which is continuous,
 * so the result is continuous too; at a hex centre only that hex weighs, so it still lies
 * exactly at the hex height.
 *
 * Why: a one-level crossing (4 m) never differs more than 4 m from the local mean, so it is
 * untouched and keeps its gentle profile (peak slope 2 * 4 / HEX_SPACING = 0.66). But where
 * a one-level crossing runs between a hex 3+ levels higher on one side and 3+ levels lower
 * on the other, the plain mean lets those far-off heights tilt the crossing sideways, up to
 * a slope of 1.03 on the line between the centres (over MAX_SLOPE_TAN 0.95). Clamping caps
 * how hard such a cliff neighbour can pull. Over seeds 0-49 this brings the worst slope on
 * any allowed crossing from 1.03 to 0.81, and raises the gentlest cliff from 1.23 to 1.42
 * (analytic slopes on the line between the centres; grid estimates in the Task 7 report).
 */
const CLIFF_CLAMP = 5; // metres

function clampedMean(table, idx, wt, h0, sw) {
  const lo = h0 - CLIFF_CLAMP, hi = h0 + CLIFF_CLAMP;
  let s = 0;
  for (let k = 0; k < 7; k++) {
    if (wt[k] === 0) continue;
    const e = table.elev[idx[k]];
    s += wt[k] * (e < lo ? lo : e > hi ? hi : e);
  }
  return s / sw;
}

/**
 * Steepest base slope between neighbouring grid points. The clamp above makes the biggest
 * walls (3 and 4 levels) steeper than the plain mean (grid slope up to about 3.9 against
 * 2.4), which shows up as height jumps of up to 2 m per 0.5 m. Relaxing every neighbour
 * difference above this limit spreads those walls back out. 2.6 rather than 2.4: a
 * tighter cap widens a wall far enough to reach the line of a one-level crossing running
 * beside it. Only wall cells are touched: one-level slopes stay under 1, and every cliff
 * stays far above MAX_SLOPE_TAN. Converges in under 10 sweeps on generated maps.
 */
const MAX_BASE_SLOPE = 2.6;
const CAP_MAX_SWEEPS = 200;

/** Relaxes neighbour differences above maxDiff, moving both points halfway, in a fixed order. */
function capSlope(h, nx, nz, maxDiff) {
  for (let sweep = 0; sweep < CAP_MAX_SWEEPS; sweep++) {
    let changed = false;
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const o = iz * nx + ix;
      if (ix + 1 < nx) changed = relax(h, o, o + 1, maxDiff) || changed;
      if (iz + 1 < nz) changed = relax(h, o, o + nx, maxDiff) || changed;
    }
    if (!changed) return sweep;
  }
  return CAP_MAX_SWEEPS;
}

const CAP_TOLERANCE = 1e-4; // metres; stops endless sweeps over rounding-level excess

function relax(h, a, b, maxDiff) {
  const d = h[b] - h[a];
  if (Math.abs(d) <= maxDiff + CAP_TOLERANCE) return false;
  if (d > maxDiff) { const m = (d - maxDiff) / 2; h[a] += m; h[b] -= m; return true; }
  if (d < -maxDiff) { const m = (-d - maxDiff) / 2; h[a] -= m; h[b] += m; return true; }
  return false;
}

/** Bilinear height of `data` at (x, z); -3 outside the grid. */
export function sampleHeight(hf, x, z) {
  return bilinear(hf, hf.data, x, z);
}

function bilinear(hf, arr, x, z) {
  const fx = (x - hf.minX) / hf.cell, fz = (z - hf.minZ) / hf.cell;
  if (!(fx >= 0 && fz >= 0 && fx <= hf.nx - 1 && fz <= hf.nz - 1)) return OUTSIDE_HEIGHT;
  const ix = Math.min(Math.floor(fx), hf.nx - 2), iz = Math.min(Math.floor(fz), hf.nz - 2);
  const tx = fx - ix, tz = fz - iz, o = iz * hf.nx + ix;
  const a = arr[o], b = arr[o + 1], c = arr[o + hf.nx], d = arr[o + hf.nx + 1];
  return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
}

/** Unit surface normal of `data` at (x, z), from central differences one cell wide. */
export function sampleNormal(hf, x, z) {
  const e = hf.cell;
  const gx = (sampleHeight(hf, x + e, z) - sampleHeight(hf, x - e, z)) / (2 * e);
  const gz = (sampleHeight(hf, x, z + e) - sampleHeight(hf, x, z - e)) / (2 * e);
  const l = Math.hypot(gx, 1, gz);
  return { x: -gx / l, y: 1 / l, z: -gz / l };
}

const RAY_STEP = 2; // metres per march step
const BISECT_STEPS = 24;

/**
 * First point where the ray origin + t * dir (dir normalised, 0 <= t <= maxDist) meets the
 * terrain or the water surface at y = 0, whichever comes first. Null when neither is hit.
 * Marches in 2 m steps, then refines a terrain crossing by bisection. A water hit is
 * computed exactly, so its y is 0.
 */
export function raycastHeightfield(hf, origin, dir, maxDist) {
  const above = (t) => origin.y + dir.y * t - sampleHeight(hf, origin.x + dir.x * t, origin.z + dir.z * t);
  // The water plane only counts when the ray comes down onto it from above.
  const tWater = origin.y >= 0 && dir.y < 0 ? origin.y / -dir.y : Infinity;
  const end = Math.min(maxDist, tWater);
  let t0 = 0, f0 = above(0);
  if (f0 <= 0) return point(origin, dir, 0);
  while (t0 < end) {
    const t1 = Math.min(t0 + RAY_STEP, end);
    const f1 = above(t1);
    if (f1 <= 0) {
      let lo = t0, hi = t1;
      for (let i = 0; i < BISECT_STEPS; i++) {
        const mid = (lo + hi) / 2;
        if (above(mid) > 0) lo = mid; else hi = mid;
      }
      return point(origin, dir, hi);
    }
    t0 = t1;
  }
  if (tWater <= maxDist) {
    const p = point(origin, dir, tWater);
    p.y = 0;
    return p;
  }
  return null;
}

function point(o, d, t) {
  return { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t };
}
