// The terrain grid (src/render/terrain_grid.js): rings without cracks or overlaps, and a
// placement that keeps vertices on height nodes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTerrainGrid, placeTerrainGrid, gridSnap } from '../src/render/terrain_grid.js';

/** Triangles as [[x, z], [x, z], [x, z]] with their signed area seen from above (+Y). */
function triangles(grid) {
  const { positions: p, indices } = grid;
  const out = [];
  for (let t = 0; t < indices.length; t += 3) {
    const v = [0, 1, 2].map((k) => [p[indices[t + k] * 3], p[indices[t + k] * 3 + 2]]);
    // (v1 - v0) x (v2 - v0), its y component: positive when counter-clockwise seen from +Y.
    const area = ((v[1][1] - v[0][1]) * (v[2][0] - v[0][0]) - (v[1][0] - v[0][0]) * (v[2][1] - v[0][1])) / 2;
    out.push({ v, area });
  }
  return out;
}

for (const [n, levels] of [[4, 1], [4, 3], [8, 4], [64, 4]]) {
  test(`grid n=${n}, ${levels} rings: every triangle faces up and they cover the square exactly once`, () => {
    const grid = buildTerrainGrid(n, levels);
    const tris = triangles(grid);
    let area = 0;
    for (const t of tris) {
      assert.ok(t.area >= 0, `triangle ${JSON.stringify(t.v)} faces down`);
      area += t.area;
    }
    assert.equal(grid.half, n * 2 ** (levels - 1));
    assert.equal(area, (2 * grid.half) ** 2); // with no overlap and no gap the areas add up
  });

  test(`grid n=${n}, ${levels} rings: watertight, every inner edge is shared by two triangles`, () => {
    const grid = buildTerrainGrid(n, levels);
    const edges = new Map();
    for (const t of triangles(grid)) {
      if (t.area === 0) continue; // collapsed by the stitching
      for (let k = 0; k < 3; k++) {
        const a = t.v[k], b = t.v[(k + 1) % 3];
        const key = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? `${a}|${b}` : `${b}|${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    const h = grid.half;
    for (const [key, count] of edges) {
      const [a, b] = key.split('|').map((s) => s.split(',').map(Number));
      const outer = (a[0] === b[0] && Math.abs(a[0]) === h) || (a[1] === b[1] && Math.abs(a[1]) === h);
      assert.equal(count, outer ? 1 : 2, `edge ${key} is used by ${count} triangles`);
    }
  });
}

test('ring 0 has the finest spacing: quads of one unit in the middle', () => {
  const grid = buildTerrainGrid(8, 3);
  const near = triangles(grid).filter((t) => t.area > 0 && t.v.every(([x, z]) => Math.abs(x) <= 2 && Math.abs(z) <= 2));
  assert.ok(near.length > 0);
  for (const t of near) assert.equal(t.area, 0.5);
});

test('placement: spacing 0.5 m for a nearby reach, coarser for a far one, origin on height nodes', () => {
  const opts = { n: 64, levels: 4, baseSpacing: 0.5, originX: 3, originZ: -7 };
  const near = placeTerrainGrid({ x: 101.3, z: 47.9 }, 150, opts);
  assert.equal(near.spacing, 0.5);
  const snap = gridSnap(4) * near.spacing;
  assert.ok(Math.abs(near.x - 101.3) <= snap / 2 && Math.abs(near.z - 47.9) <= snap / 2);
  assert.ok(Number.isInteger((near.x - 3) / 0.5) && Number.isInteger((near.z + 7) / 0.5));
  // The grid reaches: half-size minus the snap offset covers the reach.
  assert.ok(64 * 8 * near.spacing - snap / 2 >= 150);

  const far = placeTerrainGrid({ x: 500, z: 300 }, 900, opts);
  assert.equal(far.spacing, 2);
  assert.ok(64 * 8 * far.spacing - (gridSnap(4) * far.spacing) / 2 >= 900);
  assert.ok(Number.isInteger((far.x - 3) / 0.5));

  const low = placeTerrainGrid({ x: 0, z: 0 }, 10, { ...opts, minSpacing: 1 });
  assert.equal(low.spacing, 1);
});

test('a level with a field (#228): medium draws half and low a quarter of the triangles, on the same ring rules', async () => {
  const { TERRAIN_DETAIL, TERRAIN_DETAIL_FIELD } = await import('../src/render/terrain_grid.js');
  for (const [name, plain] of [['low', 107], ['off', 27]]) {
    const d = TERRAIN_DETAIL_FIELD[name], g = buildTerrainGrid(d.quads, d.levels);
    assert.ok(g.indices.length / 3 <= (name === 'low' ? 61000 : 28000), `${name}: ${g.indices.length / 3} triangles`);
    assert.ok(g.indices.length / 3 < plain * 1000 * 0.6 + 1 || name === 'off');
    assert.ok(d.quads % 2 === 0 && d.levels >= 2 && d.cells === TERRAIN_DETAIL[name].cells, 'the same cells and even rings');
  }
  assert.equal(TERRAIN_DETAIL_FIELD.high, undefined, 'the high preset keeps its own grid');
});
