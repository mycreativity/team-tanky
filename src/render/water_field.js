// Standing water in mud (G4), without Three.js (so Node tests can check it): a field over the
// height grid that tells the ground shader where water stands and how wet the ground is.
//
// Water stands in the low spots of muddy ground: the field holds how far the ground lies
// below the muddy ground around it (the height of the mud nodes only, blurred over a few
// metres by two box blurs: rims and banks outside the mud do not count). The ground shader
// adds a large-scale noise to that and draws water where the sum is above zero, so the
// water forms large irregular sheets that prefer the dips and the lower parts of a low,
// with outlines that follow the terrain's contours.
// Puddle decals (kind puddle_*) mark where a level wants water: they add depth inside their
// ellipse, so the water is there even in a shallow dip; the decals themselves are not drawn.
//
// The field has one texel per height node (0.5 m), two bytes:
//   R: depth below the muddy ground around, 128 + depth / DEPTH_UNIT (1 mm per step, about
//      -127 to +127 mm); off the mud at most 128 - DRY_STEPS (never water)
//   G: wetness, the mud weight blurred over a few metres (0..255): darker, glossier ground
//      around mud, and moss instead of bright grass inside a muddy low.

export const DEPTH_UNIT = 0.001; // metres per step of R
const BLUR_CELLS = 6; // box radius in height cells; applied twice
const MUD_CHANNEL = 4; // GROUND order: grass, grass_dry, earth, path, mud, ...
const MUD_MIN = 0.45; // mud weight below which no water stands
const DRY_STEPS = 20; // off the mud the field says at least 20 mm dry
const PUDDLE_DEPTH = 0.035; // metres added at a puddle decal's centre

/** Box blur of a nx x nz grid (Float32Array) with radius r, in place over x then z, edges clamped. */
function boxBlur(src, nx, nz, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const n = 2 * r + 1;
  for (let j = 0; j < nz; j++) {
    const o = j * nx;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += src[o + Math.min(nx - 1, Math.max(0, k))];
    for (let i = 0; i < nx; i++) {
      tmp[o + i] = sum / n;
      sum += src[o + Math.min(nx - 1, i + r + 1)] - src[o + Math.max(0, i - r)];
    }
  }
  for (let i = 0; i < nx; i++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[Math.min(nz - 1, Math.max(0, k)) * nx + i];
    for (let j = 0; j < nz; j++) {
      out[j * nx + i] = sum / n;
      sum += tmp[Math.min(nz - 1, j + r + 1) * nx + i] - tmp[Math.max(0, j - r) * nx + i];
    }
  }
  return out;
}

/**
 * @param {object} level the Level (height, ground on the same 0.5 m grid, decals)
 * @returns {{nx: number, nz: number, data: Uint8Array (nx * nz * 2), depth: Float32Array}}
 *   `depth` is the water depth in metres before encoding (negative: dry), for tests
 */
export function buildWaterField(level) {
  const h = level.height, g = level.ground, nx = h.nx, nz = h.nz, n = nx * nz;
  if (g.nx !== nx || g.nz !== nz) throw new Error('buildWaterField: the ground and height grids differ');
  const mud = new Float32Array(n);
  for (let i = 0; i < n; i++) mud[i] = g.data[i * 8 + MUD_CHANNEL] / 255;
  const wet = boxBlur(boxBlur(mud, nx, nz, BLUR_CELLS), nx, nz, BLUR_CELLS);
  // Height of the muddy ground around each node: blur(h * mud) / blur(mud), mud nodes only.
  const weight = new Float32Array(n), weighted = new Float32Array(n);
  for (let i = 0; i < n; i++) { weight[i] = mud[i] >= MUD_MIN ? 1 : 0; weighted[i] = weight[i] * h.data[i]; }
  const bw = boxBlur(boxBlur(weight, nx, nz, BLUR_CELLS), nx, nz, BLUR_CELLS);
  const bh = boxBlur(boxBlur(weighted, nx, nz, BLUR_CELLS), nx, nz, BLUR_CELLS);
  const depth = new Float32Array(n);
  for (let i = 0; i < n; i++) depth[i] = bw[i] > 1e-6 ? bh[i] / bw[i] - h.data[i] : -1;

  for (const d of level.decals) {
    if (!/^puddle_\d+$/.test(d.kind)) continue;
    const c = Math.cos(d.rot), s = Math.sin(d.rot), a = d.w / 2, b = d.d / 2;
    const ext = Math.max(a, b);
    const i0 = Math.max(0, Math.floor((d.x - ext - level.minX) / h.cell)), i1 = Math.min(nx - 1, Math.ceil((d.x + ext - level.minX) / h.cell));
    const j0 = Math.max(0, Math.floor((d.z - ext - level.minZ) / h.cell)), j1 = Math.min(nz - 1, Math.ceil((d.z + ext - level.minZ) / h.cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = level.minX + i * h.cell - d.x, dz = level.minZ + j * h.cell - d.z;
        const lx = dx * c - dz * s, lz = dx * s + dz * c; // the decal frame (decal_grid.js)
        const r2 = (lx / a) ** 2 + (lz / b) ** 2;
        if (r2 < 1) {
          const k = j * nx + i;
          depth[k] += PUDDLE_DEPTH * (1 - r2);
          mud[k] = Math.max(mud[k], 1);
        }
      }
    }
  }

  const data = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    // Off the mud the depth is capped at -DRY (never water) instead of a far-off marker, so
    // the filtered field crosses zero smoothly at the mud's edge (no 0.5 m stair-steps).
    const r = Math.max(0, Math.min(255, Math.round(128 + depth[i] / DEPTH_UNIT)));
    data[i * 2] = mud[i] < MUD_MIN ? Math.min(r, 128 - DRY_STEPS) : r;
    data[i * 2 + 1] = Math.round(Math.min(1, wet[i]) * 255);
  }
  return { nx, nz, data, depth };
}
