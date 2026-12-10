// The level's camo tones (src/render/camo_tones.js): the second and third camo tone of the units with camo
// (Bison, Jackal, Scorpion) lean from the side paint towards the colours of the level's own ground, so the
// camouflage does a little of its job; the sides stay apart (owner, 2026-12-10, Task 12b).
//
// Side recognition is judged in OKLab's chroma plane (a, b: hue and colourfulness), not by the full OKLab
// distance: the camo tones are a dark and a light tone by design, and by lightness alone even the fallback
// tones (SIDES camo) sit nearer the other side's paint. Lightness is kept apart by the area-weighted
// luminance ratio of sides.test.js (at least 1.6), applied to the level tones.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIDES } from '../src/ui/sides.js';
import { GROUND } from '../src/world/level.js';
import { WATER_LEVEL } from '../src/world/navgrid.js';
import { groundTones, camoTones, levelCamoTones, oklab, linearOf, hexOf } from '../src/render/camo_tones.js';
import { loadLevelFolder } from './helpers/level_folder.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { GROUND_COLORS } = await import('../src/render/terrain_view.js');

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb8 = (hex) => [16, 8, 0].map((k) => (parseInt(hex.slice(1), 16) >> k) & 255);
const luminance = (hex) => { const [r, g, b] = rgb8(hex).map((v) => lin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const lab = (hex) => oklab(linearOf(hex));
const chroma = (x, y) => Math.hypot(x[1] - y[1], x[2] - y[2]);
const full = (x, y) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);

/** A level of nx * nz ground cells (cell 1 m), every cell `weights(i, j)` (8 bytes summing to 255), height `h(i, j)`. */
function synthetic(nx, nz, weights, h = () => 5, hcell = 1) {
  const data = new Uint8Array(nx * nz * 8);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) data.set(weights(i, j), (j * nx + i) * 8);
  const hx = Math.floor((nx - 1) / hcell) + 1, hz = Math.floor((nz - 1) / hcell) + 1;
  const height = new Float32Array(hx * hz);
  for (let j = 0; j < hz; j++) for (let i = 0; i < hx; i++) height[j * hx + i] = h(i * hcell, j * hcell);
  return { minX: 0, minZ: 0, ground: { cell: 1, nx, nz, data }, height: { cell: hcell, nx: hx, nz: hz, data: height } };
}
const only = (name) => { const w = new Array(8).fill(0); w[GROUND.indexOf(name)] = 255; return w; };
const close = (a, b, eps = 1e-6) => a.every((v, k) => Math.abs(v - b[k]) < eps);

/** The side-recognition rules for one set of tones against the environment `env` (groundTones). */
function assertRecognised(tones, env, where, shipped = false) {
  const paint = SIDES.map((s) => lab(s.paint));
  for (const side of [0, 1]) {
    const other = 1 - side;
    tones[side].forEach((hex, k) => {
      assert.match(hex, /^#[0-9a-f]{6}$/, `${where}: side ${side} tone ${k}`);
      const t = lab(hex), e = oklab(k === 0 ? env.shade : env.light);
      const msg = `${where}: side ${side} tone ${k} ${hex}`;
      // nearer its own paint than the other side's paint and the other side's tones (chroma plane)
      assert.ok(chroma(t, paint[side]) < chroma(t, paint[other]), `${msg} nearer the other paint`);
      for (const o of tones[other]) assert.ok(chroma(t, paint[side]) < chroma(t, lab(o)), `${msg} nearer the other side's tone ${o}`);
      // and nearer its own paint than the environment (the blue side stays bluish, the red-brown red-brown), or
      // at least no further from its paint than the fallback tone is (side 1's sandy ochre is already near grass)
      const fb = lab(SIDES[side].camo[k]);
      assert.ok(chroma(t, paint[side]) < chroma(t, e) || chroma(t, paint[side]) <= chroma(fb, paint[side]) + 1e-3, `${msg} nearer the environment than its paint`);
      const [r, , b] = rgb8(hex);
      assert.ok(side === 0 ? b >= r + 4 : r >= b + 4, `${msg} leans ${side === 0 ? 'blue' : 'red'} (r ${r}, b ${b})`);
      // it leans towards the environment: nearer it than the side paint is (chroma)
      assert.ok(chroma(t, e) < chroma(paint[side], e) - 1e-4, `${msg} does not lean towards the environment`);
      // never further from it in hue than the fallback tone (chroma), and on the shipped islands nearer it than the
      // fallback in full OKLab too: the camo hides at least as well as before
      assert.ok(chroma(t, e) <= chroma(fb, e) + 1e-3, `${msg} further from the environment in hue than the fallback ${SIDES[side].camo[k]}`);
      if (shipped) assert.ok(full(t, e) < full(fb, e), `${msg} not nearer the environment than the fallback ${SIDES[side].camo[k]}`);
    });
  }
  // lightness: the area-weighted luminance (paint 50 %, tone 0 30 %, tone 1 20 %) keeps side 1 at least 1.6 above side 0
  const avg = (s) => 0.5 * luminance(SIDES[s].paint) + 0.3 * luminance(tones[s][0]) + 0.2 * luminance(tones[s][1]);
  const ratio = (avg(1) + 0.05) / (avg(0) + 0.05);
  assert.ok(ratio >= 1.6, `${where}: camo-averaged luminance ratio ${ratio.toFixed(2)}`);
  // the dark tone stays darker than the light one (the two patches stay two)
  for (const side of [0, 1]) assert.ok(luminance(tones[side][0]) < luminance(tones[side][1]) * 0.75, `${where}: side ${side} tones ${tones[side]}`);
}

test('camo tones: colour helpers round-trip (sRGB hex, linear, OKLab)', () => {
  for (const hex of ['#375a66', '#b85c3c', '#000000', '#ffffff', '#85827c']) assert.equal(hexOf(linearOf(hex)), hex);
  const w = oklab(linearOf('#ffffff'));
  assert.ok(Math.abs(w[0] - 1) < 1e-3 && Math.abs(w[1]) < 1e-3 && Math.abs(w[2]) < 1e-3);
});

test('ground tones: one material on all land gives that colour as mean, shade and light', () => {
  const env = groundTones(synthetic(40, 30, () => only('grass')), GROUND_COLORS);
  const grass = linearOf(GROUND_COLORS.grass);
  for (const k of ['mean', 'shade', 'light']) assert.ok(close(env[k], grass), `${k} ${hexOf(env[k])}`);
});

test('ground tones: sea cells (height at or below WATER_LEVEL) do not count', () => {
  // west half sand under water, east half rock on land
  const lvl = synthetic(40, 30, (i) => only(i < 20 ? 'sand' : 'rock'), (x) => (x < 20 ? WATER_LEVEL - 1 : 4));
  const env = groundTones(lvl, GROUND_COLORS, 1);
  assert.ok(close(env.mean, linearOf(GROUND_COLORS.rock)), hexOf(env.mean));
});

test('ground tones: the height is read at the ground cell\'s place, also on a coarser height grid', () => {
  // ground cell i sits on height node round(i / 2) (x = i m); node x <= 20 is sea, so cells up to 20 are sea
  const lvl = synthetic(41, 21, (i) => only(i <= 20 ? 'sand' : 'rock'), (x) => (x <= 20 ? -2 : 4), 2);
  const env = groundTones(lvl, GROUND_COLORS, 1);
  assert.ok(close(env.mean, linearOf(GROUND_COLORS.rock)), hexOf(env.mean));
});

test('ground tones: shade is the darker half of the land, light the lighter half, mean all of it (linear, by area)', () => {
  // three quarters grass, one quarter sand
  const lvl = synthetic(40, 40, (i) => only(i < 30 ? 'grass' : 'sand'));
  const env = groundTones(lvl, GROUND_COLORS, 1);
  const g = linearOf(GROUND_COLORS.grass), s = linearOf(GROUND_COLORS.sand);
  assert.ok(close(env.shade, g), `shade ${hexOf(env.shade)}`);
  assert.ok(close(env.mean, g.map((v, k) => 0.75 * v + 0.25 * s[k]), 1e-4), `mean ${hexOf(env.mean)}`);
  assert.ok(close(env.light, g.map((v, k) => 0.5 * v + 0.5 * s[k]), 1e-4), `light ${hexOf(env.light)}`);
  // a mixed cell is its weights' mix
  const half = new Array(8).fill(0);
  half[GROUND.indexOf('grass')] = 128; half[GROUND.indexOf('rock')] = 127;
  const m = groundTones(synthetic(10, 10, () => half), GROUND_COLORS).mean;
  const r = linearOf(GROUND_COLORS.rock);
  assert.ok(close(m, g.map((v, k) => (128 * v + 127 * r[k]) / 255), 1e-6), hexOf(m));
});

test('ground tones: no land at all gives null; camoTones(null) is the fallback, SIDES camo', () => {
  assert.equal(groundTones(synthetic(10, 10, () => only('sand'), () => -3), GROUND_COLORS), null);
  assert.deepEqual(camoTones(null), SIDES.map((s) => s.camo));
  assert.deepEqual(levelCamoTones(null, GROUND_COLORS), SIDES.map((s) => s.camo));
  assert.deepEqual(levelCamoTones({ minX: 0, minZ: 0 }, GROUND_COLORS), SIDES.map((s) => s.camo));
});

test('camo tones: on every single ground material and on mixes the sides stay recognisable and lean towards it', () => {
  for (const name of GROUND) {
    const env = groundTones(synthetic(16, 16, () => only(name)), GROUND_COLORS);
    assertRecognised(camoTones(env), env, name);
  }
  const mixes = [['grass', 'sand'], ['earth', 'rock'], ['grass_dry', 'mud'], ['grass', 'earth'], ['path', 'sand_wet']];
  for (const [a, b] of mixes) {
    const env = groundTones(synthetic(16, 16, (i) => only(i < 8 ? a : b)), GROUND_COLORS);
    assertRecognised(camoTones(env), env, `${a} + ${b}`);
  }
});

// Every playable level in levels/ (a folder with its base sites and a ground), so a new island is covered without
// naming it here.
const LEVELS_DIR = fileURLToPath(new URL('../levels/', import.meta.url));
const PLAYABLE = readdirSync(LEVELS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && ['level.json', 'base_sites.json', 'ground_a.png'].every((f) => existsSync(join(LEVELS_DIR, d.name, f))))
  .map((d) => d.name)
  .sort();

test('camo tones: the level list covers the playable islands', () => {
  assert.ok(PLAYABLE.includes('island_03'), PLAYABLE.join(', '));
});

for (const name of PLAYABLE) {
  test(`camo tones: ${name}'s own ground keeps the sides apart and leans the tones towards it`, async () => {
    const { level } = await loadLevelFolder(name);
    const t0 = performance.now();
    const env = groundTones(level, GROUND_COLORS);
    const ms = performance.now() - t0;
    const tones = camoTones(env);
    assert.deepEqual(levelCamoTones(level, GROUND_COLORS), tones);
    assertRecognised(tones, env, name, true);
    // the tones really moved off the fallback
    for (const side of [0, 1]) for (const k of [0, 1]) assert.notEqual(tones[side][k], SIDES[side].camo[k]);
    // no wall-clock assertion (a loaded CI runner flakes); the time is logged below
    console.log(`${name}: ground mean ${hexOf(env.mean)} shade ${hexOf(env.shade)} light ${hexOf(env.light)}; ` +
      `side 0 ${tones[0].join(' ')}, side 1 ${tones[1].join(' ')}; ${ms.toFixed(1)} ms`);
  });
}
