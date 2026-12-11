// The level's camo tones (Task 12b, issue #111). Pure, no three.js.
//
// The units with camo (tanks.py CAMO_KINDS: the Bison, the Jackal, the Scorpion) paint three tones by the mask's R: the
// side scheme's base, second and third tone (src/ui/sides.js SIDES camo; tank_view.js uPaint, uCamo1, uCamo2). Since
// #111 every tone is a "green tank" tone and the sides are told apart by their logos (src/ui/logos.js), not by the hull,
// so the old rules that kept one side blue and the other red are gone. On a level the scheme:
//   - leans a little towards the level's ground (groundTones: the colours of its land, every STEP-th ground cell each
//     way whose height is above WATER_LEVEL; a cell's colour is its eight paint weights' mix of the terrain's flat
//     colours, terrain_view.js GROUND_COLORS, in linear light): each tone moves CAMO_LEAN.chroma of the way to the
//     ground's mean in OKLab hue and colourfulness (a, b) and CAMO_LEAN.light of the way in lightness;
//   - then keeps a contrast floor: the unit's area-weighted colour (AREA: base 45 %, second 35 %, third 20 %, mixed in
//     linear light) stays at least CONTRAST_FLOOR from the ground's mean in OKLab (contrastOf), so a unit never vanishes
//     into the ground (owner, #111: "only island_03 matters"; tests/camo_tones.test.js holds it there and on every
//     ground material). A scheme below the floor moves all three tones' lightness away from the ground's (darker on a
//     lighter ground) in steps of 0.005 until it holds.
// No land, or no ground data: the scheme as it is, SIDES[side].camo.

import { GROUND } from '../world/level.js';
import { WATER_LEVEL } from '../world/navgrid.js';
import { SIDES } from '../ui/sides.js';

/** Every STEP-th ground cell in x and z is read (island_01: 2201 x 1161 cells, about 160 000 read). */
export const STEP = 4;
/** How far the tones lean towards the ground's mean: OKLab hue and colourfulness, and lightness. */
export const CAMO_LEAN = { chroma: 0.12, light: 0.05 };
/** The share of a unit's painted area each tone covers (base, second, third; paint_mask.py CAMO shares). */
export const AREA = [0.45, 0.35, 0.2];
/** The smallest OKLab distance between a unit's area-weighted colour and the ground's mean. */
export const CONTRAST_FLOOR = 0.1;

const BINS = 256;

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** '#rrggbb' (sRGB) to linear [r, g, b] in 0..1. */
export function linearOf(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255));
}

/** Linear [r, g, b] to '#rrggbb' (sRGB, clamped). */
export function hexOf(rgb) {
  return `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, toSrgb(Math.max(0, c)))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** Linear [r, g, b] to OKLab [L, a, b]. */
export function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab [L, a, b] to linear [r, g, b]. */
export function linearFromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/**
 * The colours of a level's land: {mean, shade, light}, linear [r, g, b], or null when there is no land or
 * no ground. `level`: {minX, minZ, ground: {cell, nx, nz, data (8 weights per cell, GROUND order)},
 * height: {cell, nx, nz, data}} (the Level of world/level.js); `colours`: {channel name: '#rrggbb'};
 * `step`: read every step-th cell each way. The height is read at the ground cell's place (nearest node).
 */
export function groundTones(level, colours, step = STEP) {
  const g = level?.ground, h = level?.height;
  if (!g?.data || !h?.data) return null;
  const cols = GROUND.map((name) => linearOf(colours[name]));
  const sums = new Float64Array(BINS * 3), counts = new Float64Array(BINS);
  const all = [0, 0, 0];
  let n = 0;
  for (let j = 0; j < g.nz; j += step) {
    const hj = Math.min(h.nz - 1, Math.round((j * g.cell) / h.cell));
    for (let i = 0; i < g.nx; i += step) {
      const hi = Math.min(h.nx - 1, Math.round((i * g.cell) / h.cell));
      if (h.data[hj * h.nx + hi] <= WATER_LEVEL) continue;
      const o = (j * g.nx + i) * 8;
      let r = 0, gr = 0, b = 0;
      for (let k = 0; k < 8; k++) {
        const w = g.data[o + k];
        if (w === 0) continue;
        const c = cols[k];
        r += w * c[0]; gr += w * c[1]; b += w * c[2];
      }
      r /= 255; gr /= 255; b /= 255;
      const bin = Math.min(BINS - 1, Math.floor((0.2126 * r + 0.7152 * gr + 0.0722 * b) * BINS));
      sums[bin * 3] += r; sums[bin * 3 + 1] += gr; sums[bin * 3 + 2] += b; counts[bin]++;
      all[0] += r; all[1] += gr; all[2] += b; n++;
    }
  }
  if (n === 0) return null;
  // The darker half: the bins from the darkest up, the bin at the median split by its share.
  const shade = [0, 0, 0], light = [0, 0, 0];
  let left = n / 2;
  for (let bin = 0; bin < BINS; bin++) {
    const c = counts[bin];
    if (c === 0) continue;
    const dark = Math.min(c, left) / c;
    left -= dark * c;
    for (let k = 0; k < 3; k++) {
      shade[k] += dark * sums[bin * 3 + k];
      light[k] += (1 - dark) * sums[bin * 3 + k];
    }
  }
  return { mean: all.map((v) => v / n), shade: shade.map((v) => v / (n / 2)), light: light.map((v) => v / (n / 2)) };
}

/** OKLab distance between the area-weighted colour of `tones` ([base, second, third] as '#rrggbb') and `ground` (linear). */
export function contrastOf(tones, ground) {
  const mix = [0, 0, 0];
  tones.forEach((hex, k) => linearOf(hex).forEach((v, c) => { mix[c] += AREA[k] * v; }));
  const a = oklab(mix), g = oklab(ground);
  return Math.hypot(a[0] - g[0], a[1] - g[1], a[2] - g[2]);
}

/**
 * The camo scheme per side, [[base, second, third], [base, second, third]] as '#rrggbb', leaned towards the ground `env`
 * (groundTones) and kept CONTRAST_FLOOR from it; null gives the schemes as they are, SIDES[side].camo.
 */
export function camoTones(env, sides = SIDES, lean = CAMO_LEAN, floor = CONTRAST_FLOOR) {
  if (!env) return sides.map((s) => s.camo.slice());
  const g = oklab(env.mean);
  return sides.map((s) => {
    const leaned = s.camo.map((hex) => {
      const t = oklab(linearOf(hex));
      return [t[0] + (g[0] - t[0]) * lean.light, t[1] + (g[1] - t[1]) * lean.chroma, t[2] + (g[2] - t[2]) * lean.chroma];
    });
    const avgL = leaned.reduce((sum, t, k) => sum + AREA[k] * t[0], 0);
    const dir = avgL > g[0] ? 1 : -1; // away from the ground's lightness: darker on a lighter ground
    let tones;
    for (let shift = 0; ; shift += 0.005) {
      tones = leaned.map((t) => hexOf(linearFromOklab([t[0] + dir * shift, t[1], t[2]])));
      if (contrastOf(tones, env.mean) >= floor || shift >= 0.4) break;
    }
    return tones;
  });
}

/** camoTones of the level's own ground (groundTones with `colours`); the schemes as they are without a level or ground. */
export function levelCamoTones(level, colours, sides = SIDES) {
  return camoTones(groundTones(level, colours), sides);
}
