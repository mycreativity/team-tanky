// The rim of a level with a field at the coarse clipmap (#228, terrain_view.js rimStrips): four strips of their own,
// from RIM_OUT metres outside the level's edge to RIM_IN inside, at the level's exact heights.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rimStripData, RIM_OUT, RIM_IN } from '../src/render/rim_strips.js';
import { sampleHeight } from '../src/world/level.js';

const nx = 101, nz = 61, cell = 0.5; // 50 x 30 m, origin (10, 20)
const data = new Float32Array(nx * nz);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) data[j * nx + i] = 0.3 * Math.sin(i * 0.4) + 0.2 * j * 0.1;
const level = { minX: 10, minZ: 20, width: 50, depth: 30, height: { nx, nz, cell, data } };

test('the rim strips cover the band round the level and no more, facing up, at the level\'s heights', () => {
  const meshes = rimStripData(level, []);
  assert.equal(meshes.length, 4);
  let area = 0;
  for (const m of meshes) {
    const p = m.positions, idx = m.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => idx[t + k] * 3);
      const ux = p[b] - p[a], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vz = p[c + 2] - p[a + 2];
      const cross = uz * vx - ux * vz; // y of (b - a) x (c - a), up when positive
      assert.ok(cross > 0, 'every triangle faces up');
      area += cross / 2;
    }
    for (let i = 0; i < p.length; i += 3) {
      const x = Math.min(Math.max(p[i], level.minX), level.minX + level.width), z = Math.min(Math.max(p[i + 2], level.minZ), level.minZ + level.depth);
      if (Math.abs(p[i] - x) < 1e-6 && Math.abs(p[i + 2] - z) < 1e-6) assert.ok(Math.abs(p[i + 1] - sampleHeight(level, x, z)) < 0.02, 'inside the level the strip is at the level\'s height');
    }
  }
  const outer = (50 + RIM_OUT + RIM_OUT) * (30 + RIM_OUT + RIM_OUT), inner = (50 - 2 * RIM_IN) * (30 - 2 * RIM_IN);
  assert.ok(Math.abs(area - (outer - inner)) < 1e-6, `the strips cover ${outer - inner} m2 once (${area})`);
});

test('a patch is a strip of its own at the height grid\'s step, and the drawn surface there is its lattice', async () => {
  const { stripRects, stripSurface } = await import('../src/render/rim_strips.js');
  const patch = [26, 30, 34, 40];
  const rects = stripRects(level, [patch]);
  assert.equal(rects.length, 5);
  assert.deepEqual(rects[4], [...patch, cell, cell]);
  const meshes = rimStripData(level, [patch]);
  assert.equal(meshes[4].indices.length / 3, 2 * (8 / cell) * (10 / cell));
  const at = (x, z) => sampleHeight(level, x, z);
  assert.ok(Math.abs(stripSurface(rects, 30, 35, at) - at(30, 35)) < 1e-9, 'on a lattice node it is the level\'s height');
  assert.ok(Math.abs(stripSurface(rects, 30.25, 35.25, at) - at(30.25, 35.25)) < 0.05);
  assert.equal(stripSurface(rects, 40, 35, at), null, 'beyond the strips: the clipmap draws');
});
