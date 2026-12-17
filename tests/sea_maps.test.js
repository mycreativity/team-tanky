// The sea's CPU maps (src/render/sea_maps.js): a seamless directional wave tile, the smoothed
// shore distance, and the test that tells the page whether sea is on screen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSeaBlocks, makeWaveNormals, rectHasSea, smoothShore } from '../src/render/sea_maps.js';

const SIZE = 64;
const at = (t, i, j, c) => t[((((j % SIZE) + SIZE) % SIZE) * SIZE + (((i % SIZE) + SIZE) % SIZE)) * 4 + c];

test('the wave tile is deterministic and repeats without a seam', () => {
  const a = makeWaveNormals(SIZE, 5), b = makeWaveNormals(SIZE, 5);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, makeWaveNormals(SIZE, 6));
  // Across the tile's edge the normal changes no more than between any two neighbours inside.
  let inner = 0, edge = 0;
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE - 1; i++) inner = Math.max(inner, Math.abs(at(a, i + 1, j, 0) - at(a, i, j, 0)));
    edge = Math.max(edge, Math.abs(at(a, 0, j, 0) - at(a, SIZE - 1, j, 0)));
  }
  assert.ok(edge <= inner + 1, `edge step ${edge}, inner step ${inner}`);
});

test('the wave normals point up and the crests run along x (normals tilt mostly in z)', () => {
  const t = makeWaveNormals(SIZE, 5);
  let sx = 0, sz = 0;
  for (let o = 0; o < SIZE * SIZE; o++) {
    const nx = t[o * 4] / 127.5 - 1, nz = t[o * 4 + 1] / 127.5 - 1, ny = t[o * 4 + 2] / 127.5 - 1;
    assert.ok(ny > 0.6, `normal y ${ny}`);
    sx += nx * nx; sz += nz * nz;
  }
  assert.ok(sz > 2 * sx, `z tilt ${sz} vs x tilt ${sx}`);
});

/** A shore map of nx * nz texels (1 m), waterline along x = 10.5 m, land to the east. */
function straightShore(nx = 30, nz = 20) {
  const data = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const d = i - 10.5;
      data[j * nx + i] = Math.max(0, Math.min(255, 128 + Math.round(d / 0.5)));
    }
  }
  return { cell: 1, nx, nz, data };
}

test('the smoothed shore keeps the waterline and the sign, in metres', () => {
  const s = smoothShore(straightShore());
  const row = (i) => s.data[10 * s.nx + i];
  assert.ok(row(5) < -4 && row(5) > -6.5, `sea ${row(5)}`);
  assert.ok(row(16) > 4.5 && row(16) < 6.5, `land ${row(16)}`);
  assert.ok(row(10) < 0 && row(11) > 0, `waterline between 10 and 11: ${row(10)}, ${row(11)}`);
  for (let i = 1; i < s.nx; i++) assert.ok(row(i) >= row(i - 1), 'rises monotonically inland');
});

test('sea blocks: a view over land only has no sea; one over the coast or off the level has', () => {
  const nx = 65, nz = 65;
  const data = new Uint8Array(nx * nz).fill(200); // all land
  for (let j = 0; j < nz; j++) for (let i = 0; i < 8; i++) data[j * nx + i] = 100; // sea along the west edge
  const level = { minX: 0, minZ: 0, width: 64, depth: 64, shore: { cell: 1, nx, nz, data } };
  const blocks = buildSeaBlocks(level, 16);
  assert.equal(rectHasSea(blocks, { minX: 30, minZ: 10, maxX: 60, maxZ: 50 }), false);
  assert.equal(rectHasSea(blocks, { minX: 5, minZ: 10, maxX: 30, maxZ: 20 }), true);
  assert.equal(rectHasSea(blocks, { minX: 30, minZ: -5, maxX: 60, maxZ: 20 }), true); // off the level: sea
  assert.equal(rectHasSea(blocks, { minX: NaN, minZ: 0, maxX: 1, maxZ: 1 }), true);
});

test('sea blocks: beside a level closed in by slopes (a `field`) there is no sea', () => {
  const nx = 33, nz = 33;
  const level = { minX: 0, minZ: 0, width: 32, depth: 32, shore: { cell: 1, nx, nz, data: new Uint8Array(nx * nz).fill(255) } };
  const beside = { minX: -10, minZ: 4, maxX: 10, maxZ: 12 };
  assert.equal(rectHasSea(buildSeaBlocks(level), beside), true);
  const field = { ...level, field: { minX: 4, maxX: 28, minZ: 4, maxZ: 28 } };
  assert.equal(rectHasSea(buildSeaBlocks(field), beside), false);
  field.shore = { ...level.shore, data: level.shore.data.slice().fill(0, 10 * nx, 12 * nx) }; // a pool
  assert.equal(rectHasSea(buildSeaBlocks(field), beside), true, 'a pool in view still moves');
});

test('inlandWaterRects (#228): a level with a field draws water only round its inland water', async () => {
  const { inlandWaterRects } = await import('../src/render/sea_maps.js');
  const { loadLevelFromDisk } = await import('../server/level_fs.js');
  const { default: path } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const valley = await loadLevelFromDisk(root, 'valley_01');
  const rects = inlandWaterRects(valley, 0);
  assert.ok(rects.length >= 1 && rects.length <= 8, `${rects.length} rectangles`);
  const area = rects.reduce((a, r) => a + (r.maxX - r.minX) * (r.maxZ - r.minZ), 0);
  assert.ok(area < 0.02 * valley.width * valley.depth, `${area} m2 is a small part of the level`);
  // every node of the height grid under the water level lies in a rectangle
  const { nx, nz, cell, data } = valley.height;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (data[j * nx + i] >= -0.0001) continue;
    const x = valley.minX + i * cell, z = valley.minZ + j * cell;
    assert.ok(rects.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ), `wet node (${x}, ${z}) is covered`);
  }
  // rectangles do not overlap
  rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => assert.ok(a.maxX <= b.minX || b.maxX <= a.minX || a.maxZ <= b.minZ || b.maxZ <= a.minZ)));
  assert.deepEqual(inlandWaterRects({ ...valley, height: { ...valley.height, data: new Float32Array(valley.height.data.length).fill(5) } }, 0), [], 'no water: no rectangle');
});
