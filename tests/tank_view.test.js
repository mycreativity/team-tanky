// The tank material (src/render/tank_view.js createTankMaterial): the side paint, and with a
// mask (tools/blender/kit/paint_mask.py, assets/models/tank_<kind>_mask.png) the camo tones,
// markings and wear; without one (the bases, the structures, kinds without a mask) as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { SIDES } from '../src/ui/sides.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { createTankMaterial, setCamoTones, tankMaskNames, loadTankMasks, loadTankDigits, plateNumber } = await import('../src/render/tank_view.js');

const shared = {};
const close = (c, hex) => {
  const want = new THREE.Color(hex);
  assert.ok(Math.abs(c.r - want.r) + Math.abs(c.g - want.g) + Math.abs(c.b - want.b) < 1e-6, `${c.getHexString()} vs ${hex}`);
};

test('without a mask: uHasMask 0, the side paint as before', () => {
  for (const side of [0, 1]) {
    const own = createTankMaterial(shared, side).userData.own;
    assert.equal(own.uHasMask.value, 0);
    assert.equal(own.uMask.value, null);
    close(own.uPaint.value, SIDES[side].paint);
  }
  // the two-argument call (base_view.js, structure_view.js) is the same
  assert.equal(createTankMaterial(shared).userData.own.uHasMask.value, 0);
});

test('with a mask: uHasMask 1, the mask bound, the camo tones from SIDES[side].camo (linear)', () => {
  const tex = new THREE.Texture();
  for (const side of [0, 1]) {
    const own = createTankMaterial(shared, side, tex).userData.own;
    assert.equal(own.uHasMask.value, 1);
    assert.equal(own.uMask.value, tex);
    close(own.uPaint.value, SIDES[side].paint);
    close(own.uCamo1.value, SIDES[side].camo[0]);
    close(own.uCamo2.value, SIDES[side].camo[1]);
  }
});

test('setCamoTones: the level\'s tones reach the materials already made and those made later; null restores SIDES camo', () => {
  const tex = new THREE.Texture();
  const before = [0, 1].map((side) => createTankMaterial(shared, side, tex).userData.own);
  const tones = [['#2a4a3a', '#6f7f70'], ['#7a5030', '#c89a6a']];
  try {
    setCamoTones(tones);
    const after = [0, 1].map((side) => createTankMaterial(shared, side, tex).userData.own);
    for (const side of [0, 1]) for (const own of [before[side], after[side]]) {
      close(own.uCamo1.value, tones[side][0]);
      close(own.uCamo2.value, tones[side][1]);
      close(own.uPaint.value, SIDES[side].paint); // the paint itself never changes
    }
  } finally {
    setCamoTones(null);
  }
  for (const side of [0, 1]) {
    close(before[side].uCamo1.value, SIDES[side].camo[0]);
    close(before[side].uCamo2.value, SIDES[side].camo[1]);
  }
});

test('the shader reads the mask before mud, soot, char and memory', () => {
  const m = createTankMaterial(shared, 0, new THREE.Texture());
  const shader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\n#include <defaultnormal_vertex>\n',
    fragmentShader: '#include <lights_fragment_begin>\n#include <lights_fragment_maps>\n#include <lights_fragment_end>\n',
  };
  m.onBeforeCompile(shader);
  assert.ok(shader.uniforms.uMask && shader.uniforms.uHasMask && shader.uniforms.uCamo1 && shader.uniforms.uCamo2);
  assert.match(shader.vertexShader, /vTankUv\s*=\s*uv/);
  const f = shader.fragmentShader;
  const at = (s) => { const i = f.indexOf(s); assert.ok(i >= 0, `${s} in the fragment shader`); return i; };
  const mask = at('texture2D(uMask');
  for (const later of ['0.5 * vTankMud', 'uSoot[i]', 'uChar > 0.0', 'uMemory > 0.0']) assert.ok(mask < at(later), `the mask before ${later}`);
});

test('tankMaskNames: every kind, and exactly the mask files there are', () => {
  const names = tankMaskNames();
  for (const k of ['light', 'heavy', 'salvage', 'buggy', 'artillery']) assert.ok(names.includes(`tank_${k}_mask`), `tank_${k}_mask`);
  const files = fs.readdirSync(new URL('../assets/models/', import.meta.url)).filter((f) => /^tank_.*_mask\.png$/.test(f)).map((f) => f.slice(0, -4));
  assert.deepEqual([...names].sort(), files.sort());
});

test('loadTankMasks: a mask that cannot be loaded is null, the others load', async () => {
  const tex = new THREE.Texture();
  const masks = await loadTankMasks(['tank_heavy_mask', 'tank_none_mask'], async (url) => {
    if (url.includes('none')) throw new Error('404');
    return tex;
  });
  assert.equal(masks.get('tank_heavy_mask'), tex);
  assert.equal(masks.get('tank_none_mask'), null);
  assert.equal(tex.flipY, false);
  assert.equal(tex.premultiplyAlpha, false);
  assert.equal(tex.colorSpace, THREE.NoColorSpace);
  assert.equal(tex.generateMipmaps, true);
});

// Unit numbers (Task 9): the serial on the number plates (TEXCOORD_1, three's uv1), in the accent
// colour, from the digit atlas (assets/models/tank_digits.png).

test("plateNumber: the serial as the plates' number 1..999 (wrapping after 999); none for no serial or a wreck", () => {
  assert.equal(plateNumber({ serial: 1 }), 1);
  assert.equal(plateNumber({ serial: 42 }), 42);
  assert.equal(plateNumber({ serial: 999 }), 999);
  assert.equal(plateNumber({ serial: 1000 }), 1, 'wraps, never 000');
  assert.equal(plateNumber({ serial: 0 }), -1);
  assert.equal(plateNumber({}), -1, 'an older tuple or a test tank without one');
  assert.equal(plateNumber({ serial: 7 }, true), -1, 'a wreck');
});

test('the material: uNumber -1 and the atlas null by default; given, both bound', () => {
  const own = createTankMaterial(shared, 0, new THREE.Texture()).userData.own;
  assert.equal(own.uNumber.value, -1);
  assert.equal(own.uDigits.value, null);
  const digits = new THREE.Texture();
  const own2 = createTankMaterial(shared, 1, new THREE.Texture(), digits).userData.own;
  assert.equal(own2.uDigits.value, digits);
  assert.equal(own2.uNumber.value, -1, 'buildTank sets the number');
});

test("the shader: the plates' coordinate only where the geometry has uv1, the digits in the accent over the paint, under mud and char", () => {
  const m = createTankMaterial(shared, 0, new THREE.Texture(), new THREE.Texture());
  const shader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\n#include <defaultnormal_vertex>\n',
    fragmentShader: '#include <lights_fragment_begin>\n#include <lights_fragment_maps>\n#include <lights_fragment_end>\n',
  };
  m.onBeforeCompile(shader);
  assert.ok(shader.uniforms.uDigits && shader.uniforms.uNumber);
  assert.match(shader.vertexShader, /#ifdef USE_UV1\s+vTankPlate\s*=\s*uv1;\s+#else\s+vTankPlate\s*=\s*vec2\(-1\.0\);\s+#endif/);
  assert.doesNotMatch(shader.vertexShader, /attribute vec2 uv1/, 'three declares uv1 itself (USE_UV1)');
  const f = shader.fragmentShader;
  const at = (s) => { const i = f.indexOf(s); assert.ok(i >= 0, `${s} in the fragment shader`); return i; };
  const digits = at('textureGrad(uDigits');
  assert.ok(at('uNumber >= 0.0') < digits && at('vTankPlate.x >= 0.0') < digits);
  assert.ok(at('dFdx(vTankPlate)') < at('if (uHasMask > 0.5)'), 'derivatives outside the branches');
  assert.ok(at('texture2D(uMask') < digits, 'after the mask');
  assert.match(f, /mix\(tankPaint, uFlag, 0\.9 \* ink\)/);
  assert.doesNotMatch(f, /mask\.a\b/, 'the plates come from TEXCOORD_1 alone: the mask is opaque, its alpha means nothing');
  for (const later of ['0.5 * vTankMud', 'uSoot[i]', 'uChar > 0.0', 'uMemory > 0.0']) assert.ok(digits < at(later), `the digits before ${later}`);
});

test("loadTankDigits: the atlas, upright (flipped on upload: the plate's v runs up), linear, mipmapped; null when it cannot be loaded", async () => {
  const tex = new THREE.Texture();
  let url = null;
  assert.equal(await loadTankDigits(async (u) => { url = u; return tex; }), tex);
  assert.equal(url, './assets/models/tank_digits.png');
  assert.equal(tex.flipY, true);
  assert.equal(tex.colorSpace, THREE.NoColorSpace);
  assert.equal(tex.generateMipmaps, true);
  assert.equal(tex.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(await loadTankDigits(async () => { throw new Error('404'); }), null);
});
