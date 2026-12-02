// Standing water in mud (src/render/water_field.js): low spots of muddy ground hold water,
// dry ground and slopes outside the mud never do, puddle decals add water.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWaterField, DEPTH_UNIT } from '../src/render/water_field.js';

/** A 40 x 40 m level: flat at 1 m, a muddy disc of radius 10 m around (20, 20) with a 0.1 m dip at its centre. */
function level(decals = []) {
  const cell = 0.5, nx = 81, nz = 81;
  const height = new Float32Array(nx * nz), ground = new Uint8Array(nx * nz * 8);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, r = Math.hypot(i * cell - 20, j * cell - 20);
    height[k] = 1 - 0.1 * Math.max(0, 1 - r / 3);
    if (r < 10) ground[k * 8 + 4] = 255; else ground[k * 8] = 255;
  }
  return { minX: 0, minZ: 0, height: { cell, nx, nz, data: height }, ground: { cell, nx, nz, data: ground }, decals };
}
const at = (f, x, z) => (j => f.data[(j * f.nx + Math.round(x / 0.5)) * 2])(Math.round(z / 0.5));
const depth = (f, x, z) => (at(f, x, z) - 128) * DEPTH_UNIT;

test('the dip in the mud lies below the muddy ground around it; dry ground is never water', () => {
  const f = buildWaterField(level());
  assert.ok(depth(f, 20, 20) > 0.04, `centre ${depth(f, 20, 20)}`);
  assert.ok(depth(f, 27, 20) < 0.01, `flat mud ${depth(f, 27, 20)}`);
  assert.ok(depth(f, 35, 35) <= -0.02); // grass: never water
  assert.ok(f.data[(40 * f.nx + 40) * 2 + 1] > 200); // wet in the middle of the mud
  assert.ok(f.data[(2 * f.nx + 2) * 2 + 1] < 10); // dry far away
});

test('a puddle decal adds water in its ellipse, the same for two builds', () => {
  const plain = buildWaterField(level());
  const decal = { kind: 'puddle_2', x: 26, z: 20, rot: 0.3, w: 4, d: 2 };
  const f = buildWaterField(level([decal]));
  assert.ok(depth(f, 26, 20) > depth(plain, 26, 20) + 0.03);
  assert.equal(depth(f, 12, 20), depth(plain, 12, 20));
  assert.deepEqual(buildWaterField(level([decal])).data, f.data);
});
