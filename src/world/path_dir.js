// The path-direction map (path_dir.png, optional in a level folder): which way the worn paths
// run, so the ground shader can turn the path texture's streaks (painted top to bottom of the
// image, a kind of ruts) along each path instead of along a fixed world axis. Pure
// JavaScript; terrain_view.js does the same in GLSL.
//
// One texel per PATH_DIR_CELL metres, RGBA:
//   R, G  the path's orientation as a doubled-angle vector (cos 2a, sin 2a), 128 + 127 * c,
//         where a is the angle of the path's direction in the x-z plane (x = cos a,
//         z = sin a). The doubled angle makes a and a + pi the same (a rut has no front and
//         back), so the vectors of two stretches or two paths average without cancelling and
//         the GPU's linear filtering between texels stays meaningful. Where paths meet at an
//         angle the vector is shorter (less certain).
//   B     weight, 0 off the paths to 255 on and a few metres around them.
//   A     unused (255).
// Where the weight is 0 (and in a level without the map) the texture keeps its own
// orientation: a = pi / 2, streaks along world z.
//
// The shader cannot turn the texture by a different angle per pixel (u = R(a(x)) x smears
// far from the origin wherever a changes), so it turns it by the two nearest of PATH_BINS
// fixed angles over 180 degrees and blends the two fetches (pathBins). Bin k always turns by
// k * pi / PATH_BINS, also when reached from bin PATH_BINS - 1, so the blend has no seam.

import { PATH_DIR_CELL } from './level.js';

export { PATH_DIR_CELL };
export const PATH_BINS = 12;
const DEFAULT_ANGLE = Math.PI / 2; // the texture as painted: streaks along world z

/** The texel bytes for a path direction (x, z) and weight (0..1); for tests and tools. */
export function encodePathDir(x, z, weight) {
  const l = Math.hypot(x, z);
  const c = l > 0 ? (x * x - z * z) / (l * l) : 0, s = l > 0 ? (2 * x * z) / (l * l) : 0;
  const w = Math.max(0, Math.min(1, weight));
  return [Math.round(128 + 127 * c), Math.round(128 + 127 * s), Math.round(255 * w)];
}

/**
 * Decodes texel bytes (or bilinearly filtered values, 0..255) into {angle, strength}:
 * angle in [0, pi) of the path's direction (x = cos, z = sin), strength 0..1. With weight 0
 * the angle is pi / 2 (the texture as painted); in between the doubled-angle vector is mixed
 * towards that default, as the shader does.
 */
export function decodePathDir(r, g, b) {
  const w = Math.max(0, Math.min(1, b / 255));
  const dx = (r - 128) / 127, dz = (g - 128) / 127;
  let ex = -1 + (dx + 1) * w, ez = dz * w; // mix((-1, 0), d, w); (-1, 0) is the doubled pi / 2
  if (ex * ex + ez * ez < 1e-12) { ex = -1; ez = 0; }
  let angle = 0.5 * Math.atan2(ez, ex);
  if (angle < 0) angle += Math.PI;
  if (angle >= Math.PI) angle -= Math.PI;
  return { angle, strength: w * Math.min(1, Math.hypot(dx, dz)) };
}

/**
 * The map at world (x, z), bilinear between texels like the GPU's linear filter (clamped at
 * the edges): {angle, strength}. A level without the map gives the default.
 */
export function samplePathDir(level, x, z) {
  const m = level.pathDir;
  if (!m) return { angle: DEFAULT_ANGLE, strength: 0 };
  const u = Math.max(0, Math.min(m.nx - 1, (x - level.minX) / m.cell));
  const v = Math.max(0, Math.min(m.nz - 1, (z - level.minZ) / m.cell));
  const i = Math.min(m.nx - 2, Math.floor(u)), j = Math.min(m.nz - 2, Math.floor(v));
  const fu = u - i, fv = v - j, d = m.data;
  const at = (ii, jj, c) => d[(jj * m.nx + ii) * 4 + c];
  const ch = (c) => {
    const top = at(i, j, c) + (at(i + 1, j, c) - at(i, j, c)) * fu;
    const bottom = at(i, j + 1, c) + (at(i + 1, j + 1, c) - at(i, j + 1, c)) * fu;
    return top + (bottom - top) * fv;
  };
  return decodePathDir(ch(0), ch(1), ch(2));
}

/**
 * The two fixed turns the shader blends for a path angle: {phi0, phi1, t}, the texture turned
 * by phi0 with weight 1 - t and by phi1 with weight t. Bin indices wrap (bin PATH_BINS is
 * bin 0, angle 0), so the result is continuous in the angle modulo pi.
 */
export function pathBins(angle, bins = PATH_BINS) {
  const step = Math.PI / bins;
  let a = angle % Math.PI;
  if (a < 0) a += Math.PI;
  const f = a / step;
  const k0 = Math.min(bins - 1, Math.floor(f));
  return { phi0: k0 * step, phi1: ((k0 + 1) % bins) * step, t: f - k0 };
}

/**
 * Texture coordinates of a ground point (px, pz) (metres, in the shader's view projection)
 * with the texture turned so its v axis (the streaks) runs along the direction at angle phi:
 * [u, v] = [px sin phi - pz cos phi, px cos phi + pz sin phi]. phi = pi / 2 leaves (px, pz)
 * as it is; the direction (cos phi, sin phi) itself maps to (0, 1).
 */
export function pathUv(px, pz, phi) {
  const c = Math.cos(phi), s = Math.sin(phi);
  return [px * s - pz * c, px * c + pz * s];
}
