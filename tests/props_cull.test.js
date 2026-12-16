// Per-instance culling of the kit props and the shadow casters' level of detail
// (src/render/props_cull.js): pure helpers, no Three.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOB_NOT_DRAWN, CASTER_FAR_MARGIN, CASTER_MARGINS, CASTER_NEAR_MARGIN, casterFar, lodKeep, lodKeepRange, lodRangeOut, lodSolid, partition,
  REFILL_STEP_MIN, refillMargin, refillStep, selectBlobs, sphereInFrustum, buildCells, reorderInPlace,
} from '../src/render/props_cull.js';
import { screenDistanceFor } from '../src/render/props_layout.js';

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

test('screen distance at the far switch (S = L, canvas 1800 px or more): the mid list still covers both bands', () => {
  const S = screenDistanceFor('screen', 1964); // a laptop with ?preset=medium: 982 CSS px at cap 2
  assert.equal(S, L);
  // the mid range [S, L] has zero length but is not empty: in a sector at 290-330 m it draws
  assert.equal(lodRangeOut(S, L, BAND, 0, 290, 330), false);
  for (let d = L; d <= L + BAND; d += 0.5) assert.equal(lodKeepRange(d, S, L, BAND, 0), true, `mid kept at ${d}`);
  // the shader's dither (props_view.js): near keeps dither >= tNear (2 m band), mid keeps
  // tOutFar <= dither < tNear, far keeps dither < tOutFar; every dither value is covered once
  const MID_BAND = 2;
  for (let d = L; d <= L + BAND; d += 0.25) {
    const tNear = Math.min(1, Math.max(0, (d - S) / MID_BAND));
    const tFar = Math.min(1, Math.max(0, (d - L) / BAND));
    for (let dither = 0; dither < 1; dither += 0.01) {
      const near = d <= S + MID_BAND && dither >= tNear;
      const mid = lodKeepRange(d, S, L, BAND, 0) && dither < tNear && dither >= tFar;
      const far = d >= L && dither < tFar;
      assert.equal(near + mid + far, 1, `d ${d} dither ${dither.toFixed(2)}`);
    }
  }
  // a range that really is empty, and sectors out of reach
  assert.equal(lodRangeOut(310, 300, BAND, 0, 0, 1000), true);
  assert.equal(lodRangeOut(-Infinity, 130, 2, 0, 140, 600), true, 'near of a sector beyond its band');
  assert.equal(lodRangeOut(300, Infinity, BAND, 0, 0, 250), true, 'far of a sector inside the switch');
});

test('buildCells: every instance in exactly one cell, its sphere inside the cell sphere', () => {
  const n = 200, foot = new Float32Array(n * 3), spheres = new Float32Array(n * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const x = rnd() * 512, z = rnd() * 512, y = rnd() * 40, r = 1 + rnd() * 8;
    foot.set([x, y, z], i * 3);
    spheres.set([x + rnd() - 0.5, y + 5, z + rnd() - 0.5, r], i * 4);
  }
  const cells = buildCells(foot, spheres, n, 0, 0, 128);
  assert.ok(cells.count > 1 && cells.count <= 16);
  assert.equal(cells.start[cells.count], n);
  assert.deepEqual([...cells.idx].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i));
  for (let c = 0; c < cells.count; c++) {
    const [cx, cy, cz, cr] = cells.spheres.subarray(c * 4, c * 4 + 4);
    for (let q = cells.start[c]; q < cells.start[c + 1]; q++) {
      const i = cells.idx[q];
      const d = Math.hypot(spheres[i * 4] - cx, spheres[i * 4 + 1] - cy, spheres[i * 4 + 2] - cz);
      assert.ok(d + spheres[i * 4 + 3] <= cr + 1e-3, `instance ${i} inside cell ${c}`);
      if (q > cells.start[c]) assert.ok(cells.idx[q - 1] < i, 'instance order within a cell');
    }
  }
  // a cell out of the frustum means each of its instances is out too (the refill's shortcut)
  const planes = [1, 0, 0, -300, -1, 0, 0, 400, 0, 1, 0, 100, 0, -1, 0, 100, 0, 0, 1, 0, 0, 0, -1, 600];
  for (let c = 0; c < cells.count; c++) {
    if (sphereInFrustum(planes, ...cells.spheres.subarray(c * 4, c * 4 + 4), 0)) continue;
    for (let q = cells.start[c]; q < cells.start[c + 1]; q++) {
      const i = cells.idx[q];
      assert.equal(sphereInFrustum(planes, ...spheres.subarray(i * 4, i * 4 + 4), 0), false);
    }
  }
});

test('reorderInPlace: kept instances in front, a permutation, only swapped slots reported', () => {
  const n = 50;
  const order = Int32Array.from({ length: n }, (_, i) => i), slotOf = Int32Array.from({ length: n }, (_, i) => i);
  const changed = new Int32Array(n);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let round = 0; round < 30; round++) {
    const before = Int32Array.from(order);
    const keep = Uint8Array.from({ length: n }, () => (rnd() < 0.4 ? 1 : 0));
    const [k, c] = reorderInPlace(n, keep, order, slotOf, changed);
    assert.equal(k, keep.reduce((a, b) => a + b, 0));
    for (let s = 0; s < n; s++) assert.equal(keep[order[s]], s < k ? 1 : 0, `slot ${s}`);
    assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i));
    for (let i = 0; i < n; i++) assert.equal(order[slotOf[i]], i);
    const moved = new Set(changed.subarray(0, c));
    for (let s = 0; s < n; s++) if (!moved.has(s)) assert.equal(order[s], before[s], `slot ${s} untouched`);
  }
  // the same keep set again changes nothing
  const keep = Uint8Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 1 : 0));
  reorderInPlace(n, keep, order, slotOf, changed);
  assert.deepEqual(reorderInPlace(n, keep, order, slotOf, changed), [17, 0]);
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

// propDiscard:band (#212): the instances fully inside a level of detail are drawn without `discard`
test('lodSolid: fully inside a level, past its fade-in band and before its fade-out, by the margin', () => {
  const M = 4, MID = 2, S = 130;
  // near: from -Infinity to the switch (the fade-out band is beyond it)
  assert.equal(lodSolid(100, -Infinity, 0, L, M), true);
  assert.equal(lodSolid(L - M, -Infinity, 0, L, M), true);
  assert.equal(lodSolid(L - M + 0.01, -Infinity, 0, L, M), false, 'within the margin of the band');
  assert.equal(lodSolid(L + BAND / 2, -Infinity, 0, L, M), false, 'inside the band');
  // far: from the end of its fade-in band + margin to infinity
  assert.equal(lodSolid(L + BAND + M, L, BAND, Infinity, M), true);
  assert.equal(lodSolid(L + BAND + M - 0.01, L, BAND, Infinity, M), false);
  assert.equal(lodSolid(L, L, BAND, Infinity, M), false);
  // mid: between the two bands
  assert.equal(lodSolid(S + MID + M, S, MID, L, M), true);
  assert.equal(lodSolid(L - M, S, MID, L, M), true);
  assert.equal(lodSolid(S + 1, S, MID, L, M), false);
  assert.equal(lodSolid(L + 1, S, MID, L, M), false);
  // a level shorter than its bands and margins has no solid instance at all (mid at the far switch)
  for (let d = 0; d < 600; d += 0.5) assert.equal(lodSolid(d, L, MID, L, M), false);
  // the debug extremes: no far models (Infinity) and far models only (0)
  assert.equal(lodSolid(1e6, -Infinity, 0, Infinity, M), true);
  assert.equal(lodSolid(50, Infinity, BAND, Infinity, M), false);
});

test('propDiscard split: nothing solid can be in a cross-fade at the frame that draws it; solid and dithered never overlap', () => {
  // the shader's fade values (props_view.js PROP_VERTEX_MAIN, MID_KEEP): t = 0..1 across the fade-in band
  // at `from`, out = 0..1 across the fade-out band at `to`; a pixel is discarded by dither only if t < 1 or out > 0
  const levels = [
    { name: 'near', from: -Infinity, fadeIn: 0, to: L, band: BAND },
    { name: 'nearS', from: -Infinity, fadeIn: 0, to: 130, band: 2 },
    { name: 'mid', from: 130, fadeIn: 2, to: L, band: BAND },
    { name: 'far', from: L, fadeIn: BAND, to: Infinity, band: BAND },
    { name: 'farT', from: L, fadeIn: BAND, to: 480, band: 20 },
  ];
  for (const height of [20, 100, 400, 1000]) {
    const step = refillStep(height), margin = refillMargin(height);
    for (const lv of levels) {
      for (let d = 0; d < 900; d += 0.37) {
        const kept = lodKeepRange(d, lv.from, lv.to, lv.band, margin);
        const solid = kept && lodSolid(d, lv.from, lv.fadeIn, lv.to, margin);
        // the camera moves less than the refill step before the lists are made again: any d' within `step`
        for (const d2 of [d - step, d - step / 2, d, d + step / 2, d + step]) {
          const t = lv.from === -Infinity ? 1 : Math.min(1, Math.max(0, (d2 - lv.from) / lv.fadeIn || (d2 >= lv.from ? 1 : 0)));
          const out = lv.to === Infinity ? 0 : Math.min(1, Math.max(0, (d2 - lv.to) / lv.band));
          if (solid) assert.ok(t === 1 && out === 0, `${lv.name} solid at ${d} (camera ${d2}) would dither: t ${t} out ${out}`);
        }
        if (solid) assert.ok(kept, 'solid is a subset of kept');
      }
    }
  }
});
