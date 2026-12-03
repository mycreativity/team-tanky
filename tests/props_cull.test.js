// Per-instance culling of the kit props and the shadow casters' level of detail
// (src/render/props_cull.js): pure helpers, no Three.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CASTER_FAR_MARGIN, CASTER_MARGINS, CASTER_NEAR_MARGIN, casterFar, lodKeep, partition, REFILL_STEP_MIN, refillMargin,
  refillStep, sphereInFrustum,
} from '../src/render/props_cull.js';

const L = 300, BAND = 20;

test('lodKeep: near up to the end of the band, far from the switch on, always everywhere; margin widens both', () => {
  assert.equal(lodKeep(1, 100, L, BAND, 0), true);
  assert.equal(lodKeep(1, L + BAND, L, BAND, 0), true);
  assert.equal(lodKeep(1, L + BAND + 0.01, L, BAND, 0), false);
  assert.equal(lodKeep(1, L + BAND + 3, L, BAND, 4), true, 'margin keeps a few metres more');
  assert.equal(lodKeep(-1, L - 0.01, L, BAND, 0), false);
  assert.equal(lodKeep(-1, L, L, BAND, 0), true);
  assert.equal(lodKeep(-1, L - 3, L, BAND, 4), true);
  assert.equal(lodKeep(-1, 5000, L, BAND, 0), true);
  assert.equal(lodKeep(0, 0, L, BAND, 0), true);
  assert.equal(lodKeep(0, 1e6, L, BAND, 0), true);
  // the near and far lists overlap over the band, so the dithered cross-fade has both
  for (let d = L; d <= L + BAND; d += 1) assert.ok(lodKeep(1, d, L, BAND, 0) && lodKeep(-1, d, L, BAND, 0), `band at ${d}`);
});

test('sphereInFrustum: inside, outside, touching by radius or margin', () => {
  // a box -10..10 on every axis as six inward planes n.p + c >= 0
  const planes = [1, 0, 0, 10, -1, 0, 0, 10, 0, 1, 0, 10, 0, -1, 0, 10, 0, 0, 1, 10, 0, 0, -1, 10];
  assert.equal(sphereInFrustum(planes, 0, 0, 0, 1, 0), true);
  assert.equal(sphereInFrustum(planes, 12, 0, 0, 1, 0), false);
  assert.equal(sphereInFrustum(planes, 10.5, 0, 0, 1, 0), true, 'overlaps by its radius');
  assert.equal(sphereInFrustum(planes, 12, 0, 0, 1, 1.5), true, 'overlaps by radius plus margin');
  assert.equal(sphereInFrustum(planes, 0, -30, 0, 5, 4), false);
});

test('partition: kept instances first in their own order, then the rest; every instance exactly once', () => {
  const n = 9, keep = (i) => i % 3 === 1;
  const order = new Int32Array(n), slotOf = new Int32Array(n);
  const count = partition(n, keep, order, slotOf);
  assert.equal(count, 3);
  assert.deepEqual([...order], [1, 4, 7, 0, 2, 3, 5, 6, 8]);
  for (let s = 0; s < n; s++) assert.equal(slotOf[order[s]], s);
  assert.equal(partition(4, () => false, new Int32Array(4), new Int32Array(4)), 0);
  assert.equal(partition(4, () => true, new Int32Array(4), new Int32Array(4)), 4);
});

test('refill step and margin: a few metres up close, a share of the distance zoomed out; margin covers the step', () => {
  assert.equal(refillStep(100), REFILL_STEP_MIN);
  assert.ok(refillStep(1500) > REFILL_STEP_MIN);
  for (const d of [50, 136, 300, 900, 1500]) assert.ok(refillMargin(d) > refillStep(d), `margin at ${d}`);
});

test('casterFar: near casters while near models can be drawn, far beyond a wider margin, no flicker between', () => {
  const nearEdge = L + BAND;
  assert.equal(casterFar(false, 100, L, BAND), false);
  assert.equal(casterFar(true, nearEdge, L, BAND), false, 'a sector that draws near models casts near');
  assert.equal(casterFar(true, nearEdge + CASTER_NEAR_MARGIN, L, BAND), false, 'switches back before it gets there');
  assert.equal(casterFar(false, nearEdge + CASTER_FAR_MARGIN + 1, L, BAND), true);
  // hysteresis: in between it keeps what it had
  const mid = nearEdge + (CASTER_NEAR_MARGIN + CASTER_FAR_MARGIN) / 2;
  assert.equal(casterFar(false, mid, L, BAND), false);
  assert.equal(casterFar(true, mid, L, BAND), true);
  assert.ok(CASTER_FAR_MARGIN > CASTER_NEAR_MARGIN && CASTER_NEAR_MARGIN > 0);
  // eager (a redraw is coming anyway): everything within the far margin switches to near at once
  assert.equal(casterFar(true, mid, L, BAND, true), false);
  assert.equal(casterFar(true, nearEdge + CASTER_FAR_MARGIN + 1, L, BAND, true), true);
  // per `shadows` level: low switches sooner; Infinity margins mean near models always
  assert.equal(casterFar(false, nearEdge + CASTER_MARGINS.low.far + 1, L, BAND, false, CASTER_MARGINS.low), true);
  assert.ok(CASTER_MARGINS.low.far < CASTER_MARGINS.high.far && CASTER_MARGINS.low.near > 0);
  assert.equal(casterFar(true, 1e6, L, BAND, false, { near: Infinity, far: Infinity }), false);
  // LOD distance Infinity (debug: near models only): never far
  assert.equal(casterFar(true, 1e6, Infinity, BAND), false);
});
