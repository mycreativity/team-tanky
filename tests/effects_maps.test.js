// Screen maps of the screen effects (src/render/effects_maps.js): what the composite shader reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TILT_SHIFT, VEIL, GLOW, SCREEN_MAP_SIZE, blurSigma, sunScreenDirection, sunward, veilAt, glowAt, buildScreenMap,
  msaaSamples, SEA_SURFACE_Y, SEA_SHADE_MARGIN,
} from '../src/render/effects_maps.js';

// The fixed camera: tilted 50 degrees down, looking along -Z (camera_rig.js).
const T = (50 * Math.PI) / 180;
const RIGHT = [1, 0, 0], UP = [0, Math.cos(T), -Math.sin(T)];
const n = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const SUN = sunScreenDirection(n([0.62, 0.4, -0.67]), RIGHT, UP);
const ASPECT = 16 / 9;

test('the level sun is up and to the right on screen', () => {
  assert.ok(SUN[0] > 0.4 && SUN[1] > 0.6, `sun ${SUN}`);
  assert.ok(Math.abs(Math.hypot(...SUN) - 1) < 1e-12);
  assert.deepEqual(sunScreenDirection([0, 0, 0], RIGHT, UP), [0, 1], 'degenerate sun falls back to up');
});

test('tilt-shift: the centre band is sharp, the top is softest, the bottom softer than the centre', () => {
  for (let v = 0.25; v <= TILT_SHIFT.topStart; v += 0.01) assert.equal(blurSigma(v), 0, `v ${v}`);
  assert.ok(blurSigma(1) > blurSigma(0) && blurSigma(0) > 0);
  for (let v = TILT_SHIFT.topStart; v < 1; v += 0.01) assert.ok(blurSigma(v + 0.01) >= blurSigma(v), 'rises to the top');
  for (let v = 0; v < TILT_SHIFT.bottomStart; v += 0.01) assert.ok(blurSigma(v) >= blurSigma(v + 0.01), 'rises to the bottom');
  // The board's top tenth is about as soft as a 1.1 px Gaussian at 900 px high (Task 15 report).
  assert.ok(blurSigma(0.95) * 900 > 0.9 && blurSigma(0.95) * 900 < 1.4, `${blurSigma(0.95) * 900}`);
});

test('sunward: 0 at the centre and away from the sun, 1 at the corner towards it', () => {
  assert.equal(sunward(0.5, 0.5, ASPECT, SUN), 0);
  assert.equal(sunward(0, 0, ASPECT, SUN), 0);
  assert.ok(Math.abs(sunward(1, 1, ASPECT, SUN) - 1) < 1e-9);
  for (let u = 0; u <= 1; u += 0.05) for (let v = 0; v <= 1; v += 0.05) {
    const s = sunward(u, v, ASPECT, SUN);
    assert.ok(s >= 0 && s <= 1);
  }
});

test('veil: faint in the centre, strongest at the top towards the sun, clear at the bottom, never fog', () => {
  const at = (u, v) => veilAt(u, v, ASPECT, SUN).amount;
  assert.ok(Math.abs(at(0.5, 0.5) - VEIL.base) < 1e-9, 'only the base veil in the centre');
  assert.ok(at(1, 1) > at(0, 1), 'stronger towards the sun');
  assert.ok(at(0.5, 1) > at(0.5, 0.5) && at(1, 0.5) > at(0, 0.5), 'grows towards the top and the sun-side edge');
  assert.ok(at(0.5, 0) <= VEIL.base + 1e-9 && at(0, 0) <= VEIL.base + 1e-9, 'the bottom stays clear');
  let max = 0;
  for (let u = 0; u <= 1; u += 0.02) for (let v = 0; v <= 1; v += 0.02) max = Math.max(max, at(u, v));
  assert.ok(max <= VEIL.cap + 1e-9 && VEIL.cap <= 0.45, `max ${max}`);
  assert.ok(veilAt(1, 1, ASPECT, SUN).warmth > veilAt(0, 1, ASPECT, SUN).warmth, 'warmer towards the sun');
  // The top-right (sun) corner is the strongest point (the cap is reached on a plateau
  // around it, along the right half of the top edge), stronger than the top-left corner.
  for (let u = 0; u <= 1.0001; u += 0.05) for (let v = 0; v <= 1.0001; v += 0.05) {
    assert.ok(at(1, 1) >= at(u, v) - 1e-12, `veil at ${u.toFixed(2)}, ${v.toFixed(2)} above the sun corner`);
  }
  assert.ok(at(1, 1) > at(0, 1) && at(1, 1) > at(0.2, 1));
});

test('glow: only towards the sun, gentle', () => {
  assert.equal(glowAt(0.5, 0.5, ASPECT, SUN), 0);
  assert.equal(glowAt(0, 0, ASPECT, SUN), 0);
  assert.ok(Math.abs(glowAt(1, 1, ASPECT, SUN) - GLOW.amount) < 1e-9);
  assert.ok(GLOW.amount <= 0.2);
});

test('the screen map encodes the same values, bottom row first', () => {
  const m = buildScreenMap(ASPECT, SUN);
  const [w, h] = SCREEN_MAP_SIZE;
  assert.equal(m.width, w); assert.equal(m.height, h); assert.equal(m.data.length, w * h * 4);
  for (const [i, j] of [[0, 0], [w - 1, h - 1], [w >> 1, h >> 1], [5, h - 3], [w - 2, 4]]) {
    const u = (i + 0.5) / w, v = (j + 0.5) / h, k = (j * w + i) * 4;
    assert.ok(Math.abs(m.data[k] / 255 * m.sigmaScale - blurSigma(v)) <= m.sigmaScale / 255 + 1e-12);
    assert.ok(Math.abs(m.data[k + 1] / 255 - veilAt(u, v, ASPECT, SUN).amount) <= 0.5 / 255 + 1e-9);
    assert.ok(Math.abs(m.data[k + 2] / 255 - glowAt(u, v, ASPECT, SUN)) <= 0.5 / 255 + 1e-9);
    assert.ok(Math.abs(m.data[k + 3] / 255 - veilAt(u, v, ASPECT, SUN).warmth) <= 0.5 / 255 + 1e-9);
  }
  assert.deepEqual(buildScreenMap(ASPECT, SUN).data, m.data, 'deterministic');
});

test('effects MSAA: 4x like the canvas at DPR 1, 2x from 1.5, none from 2', () => {
  assert.equal(msaaSamples(1), 4);
  assert.equal(msaaSamples(1.25), 4);
  assert.equal(msaaSamples(1.5), 2);
  assert.equal(msaaSamples(1.99), 2);
  assert.equal(msaaSamples(2), 0);
  assert.equal(msaaSamples(3), 0);
});

test('contact shadows stop a few centimetres above the sea surface', () => {
  assert.equal(SEA_SURFACE_Y, 0, 'water_view.js draws the sea at y = 0');
  assert.ok(SEA_SHADE_MARGIN > 0 && SEA_SHADE_MARGIN <= 0.1);
});
