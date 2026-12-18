// The exact 2 m view of the navigation grid as texture data (navgrid.js navMask), for the ?grid debug overlay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { navMask } from '../src/world/navgrid.js';

// A synthetic 2 m nav grid: nx x nz cells from (minX, minZ), speed 5 everywhere unless set.
function navOf(nx, nz, { minX = 0, minZ = 0, blocked = [], mud = [] } = {}) {
  const nav = { minX, minZ, cell: 2, nx, nz, speed: new Float32Array(nx * nz).fill(5), mud: new Uint8Array(nx * nz), region: new Int32Array(nx * nz) };
  for (const [ix, iz] of blocked) nav.speed[iz * nx + ix] = 0;
  for (const [ix, iz, w] of mud) nav.mud[iz * nx + ix] = w;
  return nav;
}

test('navMask: red = blocked, green = mud weight (not for blocked cells), one RGBA texel per cell', () => {
  const nav = navOf(4, 3, { blocked: [[1, 0]], mud: [[2, 1, 200], [1, 0, 90]] });
  const m = navMask(nav);
  assert.equal(m.length, 4 * 3 * 4);
  assert.equal(m[(0 * 4 + 1) * 4], 255); // blocked
  assert.equal(m[(0 * 4 + 1) * 4 + 1], 0); // mud ignored under a block
  assert.equal(m[(1 * 4 + 2) * 4], 0);
  assert.equal(m[(1 * 4 + 2) * 4 + 1], 200);
  assert.equal(m[(2 * 4 + 3) * 4], 0);
});
