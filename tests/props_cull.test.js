// Per-instance culling of the kit props and the shadow casters' level of detail
// (src/render/props_cull.js): pure helpers, no Three.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOB_NOT_DRAWN, CASTER_FAR_MARGIN, CASTER_MARGINS, CASTER_NEAR_MARGIN, casterFar, lodKeep, lodKeepRange, partition, REFILL_STEP_MIN,
  refillMargin, refillStep, selectBlobs, sphereInFrustum,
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

test('lodKeepRange: near, mid and far lists by distance; they overlap over each band', () => {
  const S = 130;
  // the old lodKeep's near and far are open ranges
  for (const d of [0, 100, L, L + BAND, L + BAND + 0.01, 5000]) {
    assert.equal(lodKeepRange(d, -Infinity, L, BAND, 0), lodKeep(1, d, L, BAND, 0), `near at ${d}`);
    assert.equal(lodKeepRange(d, L, Infinity, BAND, 0), lodKeep(-1, d, L, BAND, 0), `far at ${d}`);
    assert.equal(lodKeepRange(d, -Infinity, Infinity, BAND, 0), true);
  }
  // mid: from the screen distance to the far switch plus its band
  assert.equal(lodKeepRange(S - 0.01, S, L, BAND, 0), false);
  assert.equal(lodKeepRange(S, S, L, BAND, 0), true);
  assert.equal(lodKeepRange(L + BAND, S, L, BAND, 0), true);
  assert.equal(lodKeepRange(L + BAND + 0.01, S, L, BAND, 0), false);
  assert.equal(lodKeepRange(S - 3, S, L, BAND, 4), true, 'margin');
  // near-to-mid band and mid-to-far band each have both lists (the dithered cross-fades)
  for (let d = S; d <= S + BAND; d += 1) assert.ok(lodKeepRange(d, -Infinity, S, BAND, 0) && lodKeepRange(d, S, L, BAND, 0), `near/mid ${d}`);
  for (let d = L; d <= L + BAND; d += 1) assert.ok(lodKeepRange(d, S, L, BAND, 0) && lodKeepRange(d, L, Infinity, BAND, 0), `mid/far ${d}`);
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

test('selectBlobs: only blobs in the frustum and within the fade end; near and far lists split by distance, in blob order', () => {
  // the box -100..100 on x and z, -10..10 on y as frustum planes; the camera at the origin
  const planes = [1, 0, 0, 100, -1, 0, 0, 100, 0, 1, 0, 10, 0, -1, 0, 10, 0, 0, 1, 100, 0, 0, -1, 100];
  const blobs = [
    [10, 0, 0, 2], // 0: near
    [50, 0, 0, 2], // 1: beyond the split
    [150, 0, 0, 2], // 2: out of the frustum
    [0, 11, 0, 2], // 3: just above the box, inside by its radius
    [-20, 0, 0, 2], // 4: near
    [0, 0, 90, 2], // 5: in the frustum, beyond the fade end
  ];
  const spheres = new Float32Array(blobs.flat());
  const near = new Int32Array(6), far = new Int32Array(6), slot = new Int32Array(6);
  const [a, b] = selectBlobs(spheres, planes, 0, 0, 0, 0, 80, 30, near, far, slot);
  assert.deepEqual([a, b], [3, 1]);
  assert.deepEqual([...near.subarray(0, a)], [0, 3, 4]);
  assert.deepEqual([...far.subarray(0, b)], [1]);
  assert.deepEqual([...slot], [0, -1, BLOB_NOT_DRAWN, 1, 2, BLOB_NOT_DRAWN]);
  // fineOnly keeps a blob in the near (fine) list wherever it is
  const fine = Uint8Array.from([0, 1, 0, 0, 0, 0]);
  assert.deepEqual(selectBlobs(spheres, planes, 0, 0, 0, 0, 80, 30, near, far, slot, fine), [4, 0]);
  assert.deepEqual([...near.subarray(0, 4)], [0, 1, 3, 4]);
  // no split and no fade end: every blob in view, all in the near list, in blob order
  const [a2, b2] = selectBlobs(spheres, planes, 0, 0, 0, 0, Infinity, Infinity, near, far, slot);
  assert.deepEqual([a2, b2], [5, 0]);
  assert.deepEqual([...near.subarray(0, a2)], [0, 1, 3, 4, 5]);
  // the margin widens the frustum, and the fade end with it
  const [a3] = selectBlobs(spheres, planes, 0, 0, 0, 60, Infinity, Infinity, near, far, slot);
  assert.equal(a3, 6, 'blob 2 is within the margin of the frustum');
  const [a4] = selectBlobs(spheres, planes, 0, 0, 0, 10, 80, Infinity, near, far, slot);
  assert.equal(a4, 5, 'blob 5 is within the fade end plus the margin, blob 2 is not');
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
