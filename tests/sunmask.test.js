import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeSunMask } from '../src/world/sunmask.js';
import { generateMap } from '../src/sim/generator.js';
import { buildHeightfield } from '../src/world/heightfield.js';

// A flat 2 m grid at 1 m with a 10 m high, 4 m wide wall running along z at x = 40..44.
function wallField() {
  const nx = 61, nz = 21, cell = 2, data = new Float32Array(nx * nz).fill(1);
  for (let iz = 0; iz < nz; iz++) for (let ix = 20; ix <= 22; ix++) data[iz * nx + ix] = 11;
  return { minX: 0, minZ: 0, cell, nx, nz, data, base: data };
}
const SUN = { x: 1, y: 0.4, z: 0 }; // low sun towards +x
const at = (hf, mask, x, z) => mask[(z / hf.cell) * hf.nx + x / hf.cell];

test('flat ground in the sun is fully lit', () => {
  const hf = wallField(), mask = bakeSunMask(hf, SUN);
  assert.equal(at(hf, mask, 80, 20), 255); // on the sun side of the wall
  assert.equal(at(hf, mask, 116, 4), 255);
});

test('a wall casts a shadow away from the sun, about height / tan(elevation) long', () => {
  const hf = wallField(), mask = bakeSunMask(hf, SUN);
  // 10 m over flat ground with the sun at slope 0.4: the shadow reaches about 25 m.
  assert.equal(at(hf, mask, 36, 20), 0);
  assert.equal(at(hf, mask, 24, 20), 0);
  assert.equal(at(hf, mask, 2, 20), 255);
  // A soft edge between: somewhere in 12..20 m from the wall foot the value is in between.
  let soft = 0;
  for (let x = 10; x <= 30; x += 2) { const v = at(hf, mask, x, 20); if (v > 0 && v < 255) soft++; }
  assert.ok(soft >= 1, 'no soft edge');
});

test('rebaking a region gives the same values as a full bake', () => {
  const m = generateMap(7), hf = buildHeightfield(m), sun = { x: 0.62, y: 0.4, z: -0.67 };
  const full = bakeSunMask(hf, sun);
  const part = full.slice();
  const region = { ix0: 100, iz0: 80, ix1: 160, iz1: 140 };
  for (let iz = region.iz0; iz <= region.iz1; iz++) part.fill(7, iz * hf.nx + region.ix0, iz * hf.nx + region.ix1 + 1);
  bakeSunMask(hf, sun, region, part);
  assert.deepEqual(part, full);
});

test('the full bake of a generated island takes under 300 ms', () => {
  const m = generateMap(8), hf = buildHeightfield(m);
  const t0 = performance.now();
  const mask = bakeSunMask(hf, { x: 0.62, y: 0.4, z: -0.67 });
  const ms = performance.now() - t0;
  assert.ok(ms < 300, `${ms.toFixed(0)} ms`);
  let dark = 0;
  for (const v of mask) if (v < 128) dark++;
  assert.ok(dark > 1000, 'some relief should be in shadow');
});
