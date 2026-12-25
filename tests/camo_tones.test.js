// The level's camo tones (src/render/camo_tones.js, issue #111): the camo kinds (Bison, Jackal, Scorpion) wear their
// side's camo scheme, leaning a little towards the colours of the level's own ground, with a contrast floor so
// a unit never vanishes into the ground (judged on the area-weighted colour against the ground's mean, OKLab). The
// sides stay apart on the level too (#174: west cool and dark, east warm and lighter).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIDES } from '../src/ui/sides.js';
import { GROUND } from '../src/world/level.js';
import { WATER_LEVEL } from '../src/world/navgrid.js';
import { groundTones, camoTones, levelCamoTones, contrastOf, oklab, linearOf, hexOf, AREA, CAMO_LEAN, CONTRAST_FLOOR } from '../src/render/camo_tones.js';
import { loadLevelFolder } from './helpers/level_folder.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { GROUND_COLORS, groundColorsOf, groundContrastOf } = await import('../src/render/terrain_view.js');
const { TEXTURE_CONTRAST } = await import('../src/render/textures.js');

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb8 = (hex) => [16, 8, 0].map((k) => (parseInt(hex.slice(1), 16) >> k) & 255);
const luminance = (hex) => { const [r, g, b] = rgb8(hex).map((v) => lin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const lab = (hex) => oklab(linearOf(hex));
const chroma = (x, y) => Math.hypot(x[1] - y[1], x[2] - y[2]);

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

/** The rules for one set of schemes against the environment `env` (groundTones), issue #111. */
function assertSchemes(tones, env, where, minLight = 0.05, minApart = 0.07) {
  const g = oklab(env.mean);
  for (const side of [0, 1]) {
    assert.equal(tones[side].length, 3, `${where}: side ${side} has three tones`);
    tones[side].forEach((hex, k) => {
      assert.match(hex, /^#[0-9a-f]{6}$/, `${where}: side ${side} tone ${k}`);
      const t = lab(hex), f = lab(SIDES[side].camo[k]);
      const msg = `${where}: side ${side} tone ${k} ${hex}`;
      // it leans towards the ground in hue and colourfulness, never away from it, and only a little (a modest lean)
      assert.ok(chroma(t, g) <= chroma(f, g) + 1e-3, `${msg} leans away from the ground`);
      assert.ok(chroma(t, f) <= CAMO_LEAN.chroma * chroma(f, g) + 4e-3, `${msg} leans more than CAMO_LEAN`);
    });
    // the tones keep their order in lightness (the bands stay the same bands)
    const order = (list) => list.map((h, k) => [luminance(h), k]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join();
    assert.equal(order(tones[side]), order(SIDES[side].camo), `${where}: side ${side} tones keep their lightness order`);
    // the floor: the unit's area-weighted colour never vanishes into the ground
    const c = contrastOf(tones[side], env.mean);
    assert.ok(c >= CONTRAST_FLOOR - 1e-3, `${where}: side ${side} contrast ${c.toFixed(3)} below the floor ${CONTRAST_FLOOR}`);
  }
  // the two schemes stay two (#174): east's sand stripes much lighter than west's blue-grey, and the area-weighted
  // colours apart after the lean and the floor: east the lighter and the warmer (OKLab hue), and apart in OKLab
  assert.ok(luminance(tones[1][1]) > 1.8 * luminance(tones[0][1]), `${where}: east's second tone ${tones[1][1]} against west's ${tones[0][1]}`);
  const [w, e] = tones.map((t) => oklab(mixOf(t)));
  const hue = (t) => (Math.atan2(t[2], t[1]) * 180) / Math.PI;
  assert.ok(e[0] - w[0] >= minLight, `${where}: east ${(e[0]).toFixed(3)} not lighter than west ${(w[0]).toFixed(3)} by ${minLight}`);
  assert.ok(hue(w) - hue(e) >= 40, `${where}: west's hue ${hue(w).toFixed(0)} not cooler than east's ${hue(e).toFixed(0)}`);
  const d = Math.hypot(e[0] - w[0], e[1] - w[1], e[2] - w[2]);
  assert.ok(d >= minApart, `${where}: the sides ${d.toFixed(3)} apart, under ${minApart}`);
}
/** Linear area-weighted colour of three tones (AREA). */
const mixOf = (tones) => { const m = [0, 0, 0]; tones.forEach((hex, k) => linearOf(hex).forEach((v, c) => { m[c] += AREA[k] * v; })); return m; };

test('camo tones: colour helpers round-trip (sRGB hex, linear, OKLab)', () => {
  for (const hex of ['#375a66', '#b85c3c', '#000000', '#ffffff', '#85827c']) assert.equal(hexOf(linearOf(hex)), hex);
  const w = oklab(linearOf('#ffffff'));
  assert.ok(Math.abs(w[0] - 1) < 1e-3 && Math.abs(w[1]) < 1e-3 && Math.abs(w[2]) < 1e-3);
});

test('ground tones: one material on all land gives that colour as the mean', () => {
  const env = groundTones(synthetic(40, 30, () => only('grass')), GROUND_COLORS);
  assert.deepEqual(Object.keys(env), ['mean']);
  assert.ok(close(env.mean, linearOf(GROUND_COLORS.grass)), hexOf(env.mean));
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

test('ground tones: the mean is all of the land (linear, by area)', () => {
  // three quarters grass, one quarter sand
  const lvl = synthetic(40, 40, (i) => only(i < 30 ? 'grass' : 'sand'));
  const env = groundTones(lvl, GROUND_COLORS, 1);
  const g = linearOf(GROUND_COLORS.grass), s = linearOf(GROUND_COLORS.sand);
  assert.ok(close(env.mean, g.map((v, k) => 0.75 * v + 0.25 * s[k]), 1e-4), `mean ${hexOf(env.mean)}`);
  // a mixed cell is its weights' mix
  const half = new Array(8).fill(0);
  half[GROUND.indexOf('grass')] = 128; half[GROUND.indexOf('rock')] = 127;
  const m = groundTones(synthetic(10, 10, () => half), GROUND_COLORS).mean;
  const r = linearOf(GROUND_COLORS.rock);
  assert.ok(close(m, g.map((v, k) => (128 * v + 127 * r[k]) / 255), 1e-6), hexOf(m));
});

test('ground tones: no land at all gives null; camoTones(null) is the scheme as it is, SIDES camo', () => {
  assert.equal(groundTones(synthetic(10, 10, () => only('sand'), () => -3), GROUND_COLORS), null);
  assert.deepEqual(camoTones(null), SIDES.map((s) => s.camo));
  assert.deepEqual(levelCamoTones(null, GROUND_COLORS), SIDES.map((s) => s.camo));
  assert.deepEqual(levelCamoTones({ minX: 0, minZ: 0 }, GROUND_COLORS), SIDES.map((s) => s.camo));
});

test('camo tones: on every single ground material and on mixes the schemes lean a little towards it and keep the contrast floor', () => {
  for (const name of GROUND) {
    const env = groundTones(synthetic(16, 16, () => only(name)), GROUND_COLORS);
    assertSchemes(camoTones(env), env, name);
  }
  const mixes = [['grass', 'sand'], ['earth', 'rock'], ['grass_dry', 'mud'], ['grass', 'earth'], ['path', 'sand_wet']];
  for (const [a, b] of mixes) {
    const env = groundTones(synthetic(16, 16, (i) => only(i < 8 ? a : b)), GROUND_COLORS);
    assertSchemes(camoTones(env), env, `${a} + ${b}`);
  }
});

test('camo tones: a scheme below the floor moves away from the ground in lightness (darker on a lighter ground)', () => {
  // a ground of the west base tone itself: the scheme starts nearly on it and must move away
  const env = { mean: linearOf(SIDES[0].camo[0]) };
  const tones = camoTones(env);
  assert.ok(contrastOf(tones[0], env.mean) >= CONTRAST_FLOOR - 1e-3);
  const lighter = { mean: linearOf('#c8c0a0') };
  const t2 = camoTones(lighter, SIDES, CAMO_LEAN, 0.6); // a floor that a lighter ground forces by darkening
  for (const side of [0, 1]) assert.ok(luminance(t2[side][0]) < luminance(SIDES[side].camo[0]), `side ${side} went darker: ${t2[side]}`);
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

test('ground colours: a level without "groundColors" has exactly the shared ones; one with them changes only the channels it names', () => {
  assert.equal(groundColorsOf({ groundColors: null }), GROUND_COLORS);
  assert.equal(groundColorsOf(undefined), GROUND_COLORS);
  assert.deepEqual(groundColorsOf({ groundColors: { sand: '#cfa566' } }), { ...GROUND_COLORS, sand: '#cfa566' });
});

test('ground contrast: a level without "groundContrast" has exactly the shared one; one with it changes only the channels it names', () => {
  assert.equal(groundContrastOf({ groundContrast: null }), TEXTURE_CONTRAST);
  assert.equal(groundContrastOf(undefined), TEXTURE_CONTRAST);
  assert.deepEqual(groundContrastOf({ groundContrast: { sand_wet: 0.06 } }), { ...TEXTURE_CONTRAST, sand_wet: 0.06 });
});

test('ground colours and contrast: of the levels only those with a desert, island_04, valley_01 and valley_03 to valley_05, have their own', async () => {
  for (const name of PLAYABLE) {
    const { level } = await loadLevelFolder(name);
    const own = ['island_04', 'valley_01', 'valley_03', 'valley_04', 'valley_05'].includes(name);
    if (own) assert.deepEqual(Object.keys(level.groundColors).sort(), ['rock', 'sand', 'sand_wet']);
    else assert.equal(groundColorsOf(level), GROUND_COLORS, name);
    if (!own) assert.equal(groundContrastOf(level), TEXTURE_CONTRAST, name);
  }
});

for (const name of PLAYABLE) {
  test(`camo tones: ${name}'s own ground: the schemes lean a little towards it and keep the contrast floor`, async () => {
    const { level } = await loadLevelFolder(name);
    const colors = groundColorsOf(level); // as the page reads them: island_04 has its own sand
    const t0 = performance.now();
    const env = groundTones(level, colors);
    const ms = performance.now() - t0;
    const tones = camoTones(env);
    assert.deepEqual(levelCamoTones(level, colors), tones);
    assertSchemes(tones, env, name, 0.08, 0.1);
    // the tones really moved off the scheme (the lean)
    for (const side of [0, 1]) for (const k of [0, 1, 2]) assert.notEqual(tones[side][k], SIDES[side].camo[k]);
    // no wall-clock assertion (a loaded CI runner flakes); the time is logged below
    console.log(`${name}: ground mean ${hexOf(env.mean)}; ` +
      `side 0 ${tones[0].join(' ')} (contrast ${contrastOf(tones[0], env.mean).toFixed(3)}), side 1 ${tones[1].join(' ')} (contrast ${contrastOf(tones[1], env.mean).toFixed(3)}); ${ms.toFixed(1)} ms`);
  });
}
