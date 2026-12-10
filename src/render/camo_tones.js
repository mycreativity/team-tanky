// The level's camo tones (Task 12b, owner 2026-12-10: "from blue and red-brown towards the level's
// surroundings, so the camouflage, besides being cool, also does a little of its job"). Pure, no three.js.
//
// The units with camo (tanks.py CAMO_KINDS: Bison, Jackal, Scorpion) paint three tones by the mask's R: the
// side paint, and the second and third tone (tank_view.js uCamo1, uCamo2). The paint stays the side's own
// (recognition); the second and third tone lean from it towards the level's ground:
//   - groundTones: the colours of the level's land (every STEP-th ground cell each way whose height is above
//     WATER_LEVEL; a cell's colour is its eight paint weights' mix of the terrain's flat colours,
//     terrain_view.js GROUND_COLORS, in linear light). `mean` is all land by area, `shade` the darker half
//     and `light` the lighter half (by luminance). Ground only: the trees and rocks are not counted.
//   - camoTones: in OKLab, tone k (0 the second, darker tone, 1 the third, lighter one) takes
//       hue and colourfulness (a, b): the side paint's, moved CAMO_LEAN.chroma[side][k] of the way to the
//         ground's (shade for tone 0, light for tone 1);
//       lightness (L): the fallback tone's (SIDES camo[k]), moved CAMO_LEAN.light of the way to the ground's.
//     The lightness stays near the fallback's because the ground's shade and light are close in lightness
//     (an olive island: about #79743c and #958452), so a plain mix of paint and ground would give two tones
//     of nearly one lightness and the camo would fade into one flat colour. A tone that would lose its side's
//     lean (side 0 blue above red by SIDE_LEAN in sRGB, side 1 red above blue) or come nearer the other
//     side's paint than its own (chroma) leans less, in steps of 0.02, so an owner-edited level of any
//     ground keeps the sides apart (tests/camo_tones.test.js holds the rules on every material). A tone is
//     never further from the ground in hue than its fallback: where the fallback's hue is the nearer (side 1's
//     sandy ochre on olive or dry grass), it keeps that hue with the level's lightness.
// No land, or no ground data: the fallback, SIDES[side].camo.

import { GROUND } from '../world/level.js';
import { WATER_LEVEL } from '../world/navgrid.js';
import { SIDES } from '../ui/sides.js';

/** Every STEP-th ground cell in x and z is read (island_01: 2201 x 1161 cells, about 160 000 read). */
export const STEP = 4;
/** How far the tones lean towards the ground: chroma per side [tone 0, tone 1], lightness for all. */
export const CAMO_LEAN = { chroma: [[0.48, 0.48], [0.48, 0.48]], light: 0.2 };
/** sRGB counts by which a side-0 tone keeps blue above red, a side-1 tone red above blue. */
export const SIDE_LEAN = 4;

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

const chromaDistance = (x, y) => Math.hypot(x[1] - y[1], x[2] - y[2]);

/** Whether side `side`'s tone (hex) keeps its side: its sRGB lean, and nearer its own paint than the other's (chroma). */
function keepsSide(hex, side, paints) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, b = n & 255;
  if (side === 0 ? b < r + SIDE_LEAN : r < b + SIDE_LEAN) return false;
  const t = oklab(linearOf(hex));
  return chromaDistance(t, paints[side]) < chromaDistance(t, paints[1 - side]);
}

/**
 * The second and third camo tone per side, [[tone0, tone1], [tone0, tone1]] as '#rrggbb', leaning towards
 * the ground `env` (groundTones); null gives the fallback, SIDES[side].camo.
 */
export function camoTones(env, sides = SIDES, lean = CAMO_LEAN) {
  if (!env) return sides.map((s) => s.camo.slice());
  const paints = sides.map((s) => oklab(linearOf(s.paint)));
  return sides.map((s, side) => s.camo.map((fallback, k) => {
    const e = oklab(k === 0 ? env.shade : env.light), p = paints[side];
    const L = oklab(linearOf(fallback))[0];
    const lightness = L + (e[0] - L) * lean.light;
    let tone;
    for (let a = lean.chroma[side][k]; ; a = Math.max(0, a - 0.02)) {
      tone = hexOf(linearFromOklab([lightness, p[1] + (e[1] - p[1]) * a, p[2] + (e[2] - p[2]) * a]));
      if (a === 0 || keepsSide(tone, side, paints)) break;
    }
    // Never further from the ground in hue than the fallback: where the fallback's own hue is nearer (side 1's
    // sandy ochre on olive grass), it keeps that hue, with the level's lightness, if that keeps the side.
    const f = oklab(linearOf(fallback));
    const kept = hexOf(linearFromOklab([lightness, f[1], f[2]]));
    if (chromaDistance(f, e) < chromaDistance(oklab(linearOf(tone)), e) && keepsSide(kept, side, paints)) return kept;
    return tone;
  }));
}

/** camoTones of the level's own ground (groundTones with `colours`); the fallback without a level or ground. */
export function levelCamoTones(level, colours, sides = SIDES) {
  return camoTones(groundTones(level, colours), sides);
}
