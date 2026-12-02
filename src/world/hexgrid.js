// The honeycomb of the debug grid overlay (?grid): hex maths and the blocked share per hex.
// A design and checking aid only, never part of the look. No Three.js, no DOM.
//
// Pointy-top hexes in axial coordinates (q, r), anchored at the world origin, HEX_FLAT metres
// across the flats (so the circumradius is HEX_FLAT / sqrt(3)). Hex (q, r) has its centre at
//   x = size * (sqrt(3) * q + sqrt(3) / 2 * r),  z = size * 1.5 * r.
// The fragment shader of the terrain (terrain_view.js, GRID_* chunks) repeats worldToHex in GLSL,
// so keep them the same.
//
// The shares come from the navigation grid (navgrid.js): a hex's share is the number of blocked
// 2 m cells whose centre lies in it over all of its cells, so the hex view and the exact cell
// view agree. navMask() is the exact view as texture data.

export const HEX_FLAT = 10; // metres across the flats
export const SHARE_PARTIAL = 0; // above this share a hex is partly blocked (amber); 0 or less is open (green)
export const SHARE_BLOCKED = 0.5; // from this share a hex is mostly blocked (red)

const SQRT3 = Math.sqrt(3);

/** Circumradius (centre to corner) of a hex that is `flat` metres across the flats. */
export function hexSize(flat = HEX_FLAT) { return flat / SQRT3; }

/** Axial {q, r} of the hex containing the world point (x, z). */
export function worldToHex(x, z, flat = HEX_FLAT) {
  const s = hexSize(flat);
  const fq = ((SQRT3 / 3) * x - z / 3) / s, fr = ((2 / 3) * z) / s;
  // cube rounding: round all three, then fix the one that moved most
  const fs = -fq - fr;
  let q = Math.round(fq), r = Math.round(fr), t = Math.round(fs);
  const dq = Math.abs(q - fq), dr = Math.abs(r - fr), dt = Math.abs(t - fs);
  if (dq > dr && dq > dt) q = -r - t;
  else if (dr > dt) r = -q - t;
  return { q: q + 0, r: r + 0 }; // + 0: no -0
}

/** World {x, z} of the centre of hex (q, r). */
export function hexCenter(q, r, flat = HEX_FLAT) {
  const s = hexSize(flat);
  return { x: s * (SQRT3 * q + (SQRT3 / 2) * r), z: s * 1.5 * r };
}

/** A string id of hex (q, r), for maps. */
export function hexId(q, r) { return `${q},${r}`; }

/**
 * The blocked share of every hex that holds nav cells. A cell is blocked when its speed is 0.
 * Returns {q0, r0, nq, nr, count, blocked, share(q, r), cells(q, r)}: tables of nq x nr hexes
 * from (q0, r0), row by row in r; `count` is the cells per hex and `blocked` the share 0-1
 * (0 where there are no cells). share() is NaN where a hex has no cells or lies outside the table.
 */
export function hexShares(nav, flat = HEX_FLAT) {
  const { nx, nz, cell, minX, minZ, speed } = nav;
  const hexes = new Int32Array(nx * nz * 2);
  let q0 = Infinity, q1 = -Infinity, r0 = Infinity, r1 = -Infinity;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const { q, r } = worldToHex(minX + ix * cell, minZ + iz * cell, flat);
    const o = (iz * nx + ix) * 2;
    hexes[o] = q; hexes[o + 1] = r;
    if (q < q0) q0 = q; if (q > q1) q1 = q;
    if (r < r0) r0 = r; if (r > r1) r1 = r;
  }
  const nq = q1 - q0 + 1, nr = r1 - r0 + 1;
  const count = new Int32Array(nq * nr), nBlocked = new Int32Array(nq * nr);
  for (let i = 0; i < nx * nz; i++) {
    const k = (hexes[i * 2 + 1] - r0) * nq + (hexes[i * 2] - q0);
    count[k]++;
    if (speed[i] === 0) nBlocked[k]++;
  }
  const blocked = new Float32Array(nq * nr);
  for (let k = 0; k < blocked.length; k++) blocked[k] = count[k] ? nBlocked[k] / count[k] : 0;
  const at = (q, r) => (q < q0 || q > q1 || r < r0 || r > r1 ? -1 : (r - r0) * nq + (q - q0));
  return {
    q0, r0, nq, nr, count, blocked,
    share(q, r) { const k = at(q, r); return k < 0 || !count[k] ? NaN : blocked[k]; },
    cells(q, r) { const k = at(q, r); return k < 0 ? 0 : count[k]; },
  };
}

/** 'open' (nothing blocked), 'partial', 'blocked' (mostly), or 'none' (no data). */
export function classifyShare(share) {
  if (!(share >= 0)) return 'none';
  if (share <= SHARE_PARTIAL) return 'open';
  return share >= SHARE_BLOCKED ? 'blocked' : 'partial';
}

/**
 * The exact 2 m view as RGBA texture data, one texel per nav cell (row by row in z):
 * R 255 where the cell is blocked, G the mud weight (0-255) of a drivable cell, else 0.
 */
export function navMask(nav) {
  const n = nav.nx * nav.nz, out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const blocked = nav.speed[i] === 0;
    out[i * 4] = blocked ? 255 : 0;
    out[i * 4 + 1] = blocked ? 0 : nav.mud[i];
    out[i * 4 + 3] = 255;
  }
  return out;
}
