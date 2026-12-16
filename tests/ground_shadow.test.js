// The ground shadow mask (#214, groundShadow:mask): its rectangle over the ground, the shader text of the two ways
// the ground reads the sun's shadow, and when the mask is drawn (with a renderer that only counts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createMaskTracker, groundMaskRect, nextShadowWindow, shadowLimit, WINDOW_SCALE, MOVE_FRACTION, ZOOM_TOLERANCE, GROUND_MASK_MARGIN } from '../src/render/shadow_window.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { createGroundShadow } = await import('../src/render/ground_shadow.js');
const { LIVE_SHADOW_GLSL, GROUND_SHADOW_GLSL } = await import('../src/render/stage.js');
const { TERRAIN_GLSL, GROUND_ALBEDO_SOURCE } = await import('../src/render/terrain_view.js');

const SIZE = 2048;
const level = { minX: 0, minZ: 0, width: 450, depth: 280 }; // island_03
const LIGHT_X = { x: 0.734, y: 0, z: 0.679 }, LIGHT_Y = { x: -0.2726, y: 0.9159, z: 0.2945 };
const limit = shadowLimit({ minX: 0, maxX: 450, minY: -6, maxY: 50, minZ: 0, maxZ: 280 }, LIGHT_X, LIGHT_Y);
const rectFor = (focus, r) => { const out = {}; groundMaskRect(nextShadowWindow(null, focus, r, false, limit), level, SIZE, out); return out; };
const texel = (r) => [r.width / SIZE, r.depth / SIZE];

test('the mask holds all ground the screen can reach before the window is made anew', () => {
  for (const r of [24, 60, 98, 140, 260]) {
    for (const [x, z] of [[225, 138], [20, 20], [440, 270], [60, 200]]) {
      const m = rectFor({ x, z }, r), [tx, tz] = texel(m);
      // the furthest screen point after the largest zoom and move the window tolerates, or the level's edge
      const reach = ZOOM_TOLERANCE * r + MOVE_FRACTION * WINDOW_SCALE * r;
      // inside the border texels, which are always lit
      assert.ok(m.x0 + tx <= Math.max(x - reach, 0) && m.x0 + m.width - tx >= Math.min(x + reach, 450), `x at ${x}, radius ${r}`);
      assert.ok(m.z0 + tz <= Math.max(z - reach, 0) && m.z0 + m.depth - tz >= Math.min(z + reach, 280), `z at ${z}, radius ${r}`);
    }
  }
});

test('zoomed out the mask is the level and its margin, and no more', () => {
  const m = rectFor({ x: 225, z: 138 }, 260);
  assert.ok(m.width < 450 + 2 * GROUND_MASK_MARGIN + 2 && m.depth < 280 + 2 * GROUND_MASK_MARGIN + 2);
  assert.deepEqual(rectFor({ x: 100, z: 60 }, 260), m, 'a pan changes nothing');
});

test('after a pan the texels lie where they lay (no shimmer at a redraw)', () => {
  const a = rectFor({ x: 200, z: 130 }, 24), b = rectFor({ x: 231.7, z: 150.3 }, 24);
  assert.equal(a.width, b.width);
  for (const [k, w] of [['x0', 'width'], ['z0', 'depth']]) {
    const steps = (b[k] - a[k]) / (a[w] / SIZE);
    assert.ok(Math.abs(steps - Math.round(steps)) < 1e-6, `${k}: ${steps} texels`);
  }
});

test('groundMaskRect tells whether the rectangle changed', () => {
  const out = {}, w = nextShadowWindow(null, { x: 200, z: 130 }, 24, false, limit);
  assert.equal(groundMaskRect(w, level, SIZE, out), true);
  assert.equal(groundMaskRect(w, level, SIZE, out), false);
});

test('the mask is drawn again with every redraw of the sun map and every change of the filter, and not otherwise', () => {
  const BASE = 1.5, rect = {}, stale = createMaskTracker(level, SIZE, rect);
  let w = null;
  const step = (x, z, r, dirty = false) => { // as stage.js setShadowFocus
    w = nextShadowWindow(w, { x, z }, r, dirty, limit);
    return { redraw: w.redraw, mask: stale(w, BASE * (w.wide ?? w.radius) / w.radius) };
  };
  assert.deepEqual(step(200, 130, 24), { redraw: true, mask: true }, 'the first frame');
  assert.deepEqual(step(200, 130, 24), { redraw: false, mask: false }, 'a still camera');
  assert.deepEqual(step(203, 131, 24), { redraw: false, mask: false }, 'a small pan inside the window');
  assert.deepEqual(step(203, 131, 24, true), { redraw: true, mask: true }, 'a felled pine or a new building');
  assert.deepEqual(step(280, 150, 24), { redraw: true, mask: true }, 'a pan out of the window');
  // a pinch while the window is the whole level: the sun map stays, the filter widens
  let redraws = 0, masks = 0, frames = 0, width = null;
  step(225, 138, 200);
  for (let r = 200; r <= 320; r += 1) {
    const s = step(225, 138, r), now = w.wide ?? w.radius;
    if (s.redraw) redraws++;
    if (s.mask) masks++;
    if (width !== null && now !== width) assert.ok(s.mask, `a wider filter at radius ${r}`);
    width = now; frames++;
  }
  assert.equal(redraws, 0, 'the sun map is not drawn again');
  assert.ok(masks >= 1 && masks < frames / 10, `${masks} masks in ${frames} frames`);
});

test('the ground shader: one fetch for the sun, the loop only over the movers; taps and the far bake untouched', () => {
  assert.match(GROUND_SHADOW_GLSL, /texture2D\(uGroundShadow/);
  assert.match(GROUND_SHADOW_GLSL, /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*1\s*;/, 'three.js unrolls it from 1');
  assert.ok(!GROUND_SHADOW_GLSL.includes('directionalShadowMap'), 'no texture unit for the sun map');
  assert.ok(GROUND_SHADOW_GLSL.includes('uLiveShadowFade'), 'the fade-out stays');
  assert.ok(TERRAIN_GLSL.light.includes(LIVE_SHADOW_GLSL) && !TERRAIN_GLSL.light.includes('uGroundShadow'));
  assert.ok(TERRAIN_GLSL.lightMask.includes(GROUND_SHADOW_GLSL) && !TERRAIN_GLSL.lightMask.includes(LIVE_SHADOW_GLSL));
  assert.ok(!GROUND_ALBEDO_SOURCE.fragment.includes('uGroundShadow'));
});

test('drawn once per request, after the sun map, and the render target is put back', () => {
  const light = (map) => ({ shadow: { map, mapSize: new THREE.Vector2(4096, 4096), matrix: new THREE.Matrix4(), bias: 0, normalBias: 0.03, radius: 1.5, needsUpdate: false } });
  const sun = light(null), mover = light({ texture: 'movers' });
  const frame = { name: 'frame' };
  let target = frame, drawn = [];
  const renderer = {
    getRenderTarget: () => target, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget(t) { target = t; }, render() { drawn.push(target); },
  };
  const m = createGroundShadow(renderer, sun, mover, 64);
  m.request();
  m.draw();
  assert.equal(drawn.length, 0, 'no ground yet');
  const g = { uHeight: { value: 'h' }, uHeightOffset: { value: 0 }, uGrid: { value: 0 }, uGridSize: { value: 0 } };
  m.setGround(g);
  m.draw();
  assert.equal(drawn.length, 0, 'no sun map yet');
  sun.shadow.map = { texture: 'sun' };
  sun.shadow.needsUpdate = true;
  m.draw();
  assert.equal(drawn.length, 0, 'the sun map is about to be drawn');
  sun.shadow.needsUpdate = false;
  for (let i = 0; i < 3; i++) m.draw();
  assert.deepEqual(drawn, [m.target], 'once, into the mask');
  assert.equal(target, frame);
  assert.equal(m.uniforms.uMoverShadowMap.value, 'movers');
  m.request();
  m.draw();
  assert.equal(m.passes, 2);
});
