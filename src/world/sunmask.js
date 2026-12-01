// Where the terrain shades itself from the sun: one value per heightfield node, 255 in
// full sun and 0 in the shadow of a hill. The terrain shader multiplies the sunlight by
// it at every zoom, so relief keeps its cast shadows in the overview too, where the
// shadow map is off. The shadow map still handles objects near the focus.
//
// For every node a ray goes towards the sun over `hf.data` in steps of one cell. A node
// is in shadow where some terrain towards the sun rises above the sun's elevation as seen
// from the node. Within SOFT_ANGLE below that elevation the node darkens gradually, which
// gives soft edges that widen with the distance to the occluder, like a large sun. A
// later step can rebake a region after the heightfield changes (craters) by passing
// `region` and the mask to update.

const SOFT_ANGLE = 0.1; // softness, as a difference in slope (tangent), about 6 degrees
const UNDER_WATER = -1; // nodes deeper than this are left lit: the sea covers them

/**
 * @param {{minX, minZ, cell, nx, nz, data: Float32Array}} hf
 * @param {{x, y, z}} sunDir direction towards the sun (any length, y > 0)
 * @param {{ix0, iz0, ix1, iz1}} [region] inclusive node range to (re)bake; default all
 * @param {Uint8Array} [out] mask to write into (nx * nz); a new one when omitted
 * @returns {Uint8Array} the mask, indexed iz * nx + ix like the heightfield
 */
export function bakeSunMask(hf, sunDir, region, out) {
  const { nx, nz, cell, data } = hf;
  const mask = out ?? new Uint8Array(nx * nz);
  const horiz = Math.hypot(sunDir.x, sunDir.z);
  const rise = sunDir.y / horiz; // metres up per metre towards the sun
  const sx = sunDir.x / horiz, sz = sunDir.z / horiz; // unit step towards the sun, in metres
  let top = -Infinity;
  for (let i = 0; i < data.length; i++) if (data[i] > top) top = data[i];
  const r = region ?? { ix0: 0, iz0: 0, ix1: nx - 1, iz1: nz - 1 };
  for (let iz = Math.max(0, r.iz0); iz <= Math.min(nz - 1, r.iz1); iz++) {
    for (let ix = Math.max(0, r.ix0); ix <= Math.min(nx - 1, r.ix1); ix++) {
      const h0 = data[iz * nx + ix];
      if (h0 < UNDER_WATER) { mask[iz * nx + ix] = 255; continue; } // hidden by the sea
      // Beyond this the softened ray is above every hill.
      const maxDist = (top - h0) / Math.max(1e-3, rise - SOFT_ANGLE);
      let lit = 1;
      for (let d = cell; d <= maxDist && lit > 0; d += cell) {
        const fx = ix + (sx * d) / cell, fz = iz + (sz * d) / cell;
        if (fx < 0 || fz < 0 || fx > nx - 1 || fz > nz - 1) break;
        const v = (rise - (bilinear(data, nx, fx, fz) - h0) / d) / SOFT_ANGLE;
        if (v < lit) lit = v;
      }
      mask[iz * nx + ix] = Math.round(255 * Math.max(0, Math.min(1, lit)));
    }
  }
  return mask;
}

function bilinear(arr, nx, fx, fz) {
  const ix = Math.min(Math.floor(fx), nx - 2), iz = Math.floor(fz);
  const tx = fx - ix, tz = fz - iz, o = iz * nx + ix;
  const a = arr[o], b = arr[o + 1];
  const c = tz > 0 ? arr[o + nx] : a, d = tz > 0 ? arr[o + nx + 1] : b;
  return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
}
