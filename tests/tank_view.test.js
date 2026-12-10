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
const { createTankMaterial, tankMaskNames, loadTankMasks } = await import('../src/render/tank_view.js');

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

test('tankMaskNames: the heavy, and exactly the mask files there are', () => {
  const names = tankMaskNames();
  assert.ok(names.includes('tank_heavy_mask'));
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
