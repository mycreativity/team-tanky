// What the ground is made of, per square metre: a plain RGBA byte array over the same
// worldBounds as the heightfield, one texel per metre. R is earth, G mud, B rock,
// A sand; grass is whatever remains up to 255. Texel (i, j) holds the ground at the point
// (minX + i, minZ + j), for the inclusive range minX..maxX by minZ..maxZ of worldBounds, so
// width = maxX - minX + 1 and height = maxZ - minZ + 1; data index (j * width + i) * 4.
// Later steps can paint into it (craters, scorched earth) and send it to the GPU again.
//
// Each texel first moves sideways by smooth noise (up to 3.5 m, wavelength about 15 m),
// then takes the share of each terrain type from the same hex weights as the heightfield,
// sharpened (every share cubed, then normalised). The noise offset is what keeps borders
// from following straight hex edges and 120 degree corners.

import { fbm } from '../sim/rng.js';
import { TERRAIN } from '../sim/terrain.js';
import { worldBounds } from './heightfield.js';
import { createHexTable, blendAt } from './hexblend.js';

const WARP = 3.5; // metres, maximum sideways offset per axis
const WARP_WAVELENGTH = 15; // metres
const WARP_OCTAVES = 3;
// Note: fbm rarely leaves 0.3..0.7, so in practice the offset averages about 1.2 m (max
// about 4 m). A stronger warp hides hex edges better but pushes rock (weight > 127 blocks
// navigation) onto the straight line of allowed crossings beside a rock hex; see the Task 7
// report before changing it.
const FOREST_EARTH = 0.45; // forest floor: 45% earth, 55% grass

export function buildGroundMap(map) {
  const b = worldBounds(map);
  const width = b.maxX - b.minX + 1, height = b.maxZ - b.minZ + 1;
  const data = new Uint8Array(width * height * 4);
  const table = createHexTable(map);
  const seed = map.seed >>> 0;
  const idx = new Int32Array(7), wt = new Float64Array(7);
  const share = new Float64Array(7);
  for (let j = 0; j < height; j++) {
    const z = b.minZ + j;
    for (let i = 0; i < width; i++) {
      const x = b.minX + i;
      const o = (j * width + i) * 4;
      // Open sea far from land: pure sand under the water, no noise needed.
      const own = blendAt(table, x, z, idx, wt);
      if (own < 0 || !table.nearLand[own]) { data[o + 3] = 255; continue; }
      const dx = (fbm(seed + 17, x / WARP_WAVELENGTH, z / WARP_WAVELENGTH, WARP_OCTAVES) - 0.5) * 2 * WARP;
      const dz = (fbm(seed + 29, x / WARP_WAVELENGTH, z / WARP_WAVELENGTH, WARP_OCTAVES) - 0.5) * 2 * WARP;
      blendAt(table, x + dx, z + dz, idx, wt);
      share.fill(0);
      for (let k = 0; k < 7; k++) if (wt[k] > 0) share[table.terr[idx[k]]] += wt[k];
      let sum = 0;
      for (let t = 0; t < 7; t++) { share[t] = share[t] ** 3; sum += share[t]; }
      if (sum === 0) { data[o + 3] = 255; continue; }
      const f = share[TERRAIN.FOREST] / sum;
      const earth = share[TERRAIN.PATH] / sum + FOREST_EARTH * f;
      const mud = share[TERRAIN.MUD] / sum;
      const rock = share[TERRAIN.ROCK] / sum;
      const sand = (share[TERRAIN.SAND] + share[TERRAIN.SEA]) / sum;
      // Cumulative rounding: the four channels never add up to more than 255.
      const c1 = Math.round(255 * earth), c2 = Math.round(255 * (earth + mud));
      const c3 = Math.round(255 * (earth + mud + rock)), c4 = Math.min(255, Math.round(255 * (earth + mud + rock + sand)));
      data[o] = c1;
      data[o + 1] = c2 - c1;
      data[o + 2] = c3 - c2;
      data[o + 3] = c4 - c3;
    }
  }
  return { minX: b.minX, minZ: b.minZ, texel: 1, width, height, data };
}
