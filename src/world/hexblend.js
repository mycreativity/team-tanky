// Shared blending of a point over its hex and the six neighbours. Used by the
// heightfield and the ground map, so both follow exactly the same weights.
//
// Each hex counts with weight (1 - min(d / HEX_SPACING, 1))^2, d being the distance
// from the point to the hex centre. Hexes two steps away are always at least 14 m from
// any point inside the centre hex, beyond HEX_SPACING, so they would weigh 0 anyway:
// the blend over "own hex + 6 neighbours" equals the blend over all hexes and is
// therefore continuous everywhere.

import { HEX_SPACING, hexCenter, worldToHex } from '../sim/hex.js';
import { terrainAt, elevationOf } from '../sim/hexmap.js';
import { TERRAIN } from '../sim/terrain.js';

/** Hexes of padding around the map; covers the 60 m sea margin of worldBounds with room to spare. */
const PAD = 8;

// Neighbour offsets as in hex.js (E, NE, NW, W, SW, SE), inlined to avoid allocating per sample.
const EVEN = [1, 0, 0, -1, -1, -1, -1, 0, -1, 1, 0, 1];
const ODD = [1, 0, 1, -1, 0, -1, -1, 0, 0, 1, 1, 1];

/**
 * Per-hex lookup arrays over the map plus PAD hexes of sea on each side.
 * `nearLand` is 1 when land lies within two hex steps (anything else is open sea whose
 * blend is pure sea, whatever small offset is applied to the point).
 */
export function createHexTable(map) {
  const w = map.cols + 2 * PAD, h = map.rows + 2 * PAD, n = w * h;
  const elev = new Float64Array(n), terr = new Uint8Array(n);
  const cx = new Float64Array(n), cz = new Float64Array(n);
  const land = new Uint8Array(n);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const i = r * w + c, col = c - PAD, row = r - PAD;
    terr[i] = terrainAt(map, col, row);
    elev[i] = elevationOf(map, col, row);
    const p = hexCenter(col, row);
    cx[i] = p.x; cz[i] = p.z;
    land[i] = terr[i] !== TERRAIN.SEA ? 1 : 0;
  }
  // Grow the land mask by two hex steps.
  let near = land;
  for (let step = 0; step < 2; step++) {
    const next = near.slice();
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      if (!near[r * w + c]) continue;
      const d = (r - PAD) & 1 ? ODD : EVEN;
      for (let k = 0; k < 12; k += 2) {
        const nc = c + d[k], nr = r + d[k + 1];
        if (nc >= 0 && nc < w && nr >= 0 && nr < h) next[nr * w + nc] = 1;
      }
    }
    near = next;
  }
  return { w, h, elev, terr, cx, cz, nearLand: near };
}

/**
 * Fills `idx` (table indices, -1 for hexes outside the table) and `wt` (weights) for the
 * hex containing (x, z) and its six neighbours. Returns the table index of the containing
 * hex, or -1 when the point lies outside the table (then all weight is deep sea).
 */
export function blendAt(table, x, z, idx, wt) {
  const hx = worldToHex(x, z);
  const c = hx.col + PAD, r = hx.row + PAD;
  const own = c >= 0 && c < table.w && r >= 0 && r < table.h ? r * table.w + c : -1;
  fill(table, x, z, 0, own, idx, wt);
  const d = hx.row & 1 ? ODD : EVEN;
  for (let k = 0; k < 6; k++) {
    const nc = c + d[2 * k], nr = r + d[2 * k + 1];
    const i = nc >= 0 && nc < table.w && nr >= 0 && nr < table.h ? nr * table.w + nc : -1;
    fill(table, x, z, k + 1, i, idx, wt);
  }
  return own;
}

function fill(table, x, z, slot, i, idx, wt) {
  idx[slot] = i;
  if (i < 0) { wt[slot] = 0; return; }
  const d = Math.hypot(x - table.cx[i], z - table.cz[i]);
  const t = 1 - Math.min(d / HEX_SPACING, 1);
  wt[slot] = t * t;
}
