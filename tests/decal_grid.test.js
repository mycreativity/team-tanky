// The decals' draped grids (src/render/decal_grid.js): on the height grid's nodes, covering
// every decal's rotated rectangle, in draw order, with the frame of level_lib.py.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDecalGrid, compactRuns, decalLocal, stripRepeats, decalFamily, DECAL_ORDER, DECAL_STRIP, DECAL_PATH_EDGE } from '../src/render/decal_grid.js';

const KINDS = {
  puddle_1: { x: 0.1, y: 0.2, w: 0.1, h: 0.1, strip: false, aspect: 1.05 },
  bare_2: { x: 0.3, y: 0.2, w: 0.1, h: 0.07, strip: false, aspect: 1.47 },
  path_edge_1: { x: 0.5, y: 0.6, w: 0.3, h: 0.1, strip: true, aspect: 3.0 },
};
const LATTICE = { minX: 0, minZ: 0, cell: 0.5 };

/** Is world point (x, z) inside one of the grid's triangles? */
function covered(grid, x, z) {
  const p = grid.positions, idx = grid.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map((i) => [p[i * 3], p[i * 3 + 2]]);
    const s = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
    const d1 = s(a, b, [x, z]), d2 = s(b, c, [x, z]), d3 = s(c, a, [x, z]);
    if ((d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0)) return true;
  }
  return false;
}

test("the local frame is level_lib's: local +x is world (cos rot, -sin rot), the image top (local -z) faces rot_up's direction", () => {
  const rot = 0.7;
  const [lx, lz] = decalLocal(Math.cos(rot), -Math.sin(rot), rot);
  assert.ok(Math.abs(lx - 1) < 1e-12 && Math.abs(lz) < 1e-12);
  // landforms.rot_up(ux, uz) = atan2(-ux, -uz) turns the top edge towards (ux, uz).
  const [ux, uz] = [0.6, 0.8];
  const [tx, tz] = decalLocal(ux, uz, Math.atan2(-ux, -uz));
  assert.ok(Math.abs(tx) < 1e-12 && Math.abs(tz + 1) < 1e-12);
});

test('every point of a rotated decal is covered, all vertices sit on height nodes', () => {
  const d = { kind: 'bare_2', x: 10.3, z: 7.9, rot: 0.9, w: 4, d: 2.5 };
  const grid = buildDecalGrid([d], KINDS, LATTICE);
  for (let i = 0; i < grid.positions.length; i += 3) {
    assert.equal(grid.positions[i] / 0.5, Math.round(grid.positions[i] / 0.5));
    assert.equal(grid.positions[i + 2] / 0.5, Math.round(grid.positions[i + 2] / 0.5));
  }
  for (let u = -0.5; u <= 0.5; u += 0.05) {
    for (let v = -0.5; v <= 0.5; v += 0.05) {
      const lx = u * d.w, lz = v * d.d, c = Math.cos(d.rot), s = Math.sin(d.rot);
      const x = d.x + lx * c + lz * s, z = d.z - lx * s + lz * c; // local -> world
      assert.ok(covered(grid, x, z), `(${u.toFixed(2)}, ${v.toFixed(2)}) not covered`);
    }
  }
  // Not much more than the rectangle: the cells kept lie within a cell of it.
  const area = grid.indices.length / 6 * 0.25;
  assert.ok(area < (d.w + 1.5) * (d.d + 1.5), `area ${area}`);
});

test('decals are ordered by family, unknown kinds are counted and skipped', () => {
  const decals = [
    { kind: 'puddle_1', x: 5, z: 5, rot: 0, w: 2, d: 2 },
    { kind: 'puddle_a', x: 5, z: 5, rot: 0, w: 2, d: 2 },
    { kind: 'bare_2', x: 20, z: 5, rot: 0, w: 2, d: 2 },
  ];
  const grid = buildDecalGrid(decals, KINDS, LATTICE);
  assert.equal(grid.drawn, 2);
  assert.deepEqual([...grid.unknown], [['puddle_a', 1]]);
  // The first triangle belongs to the bare patch (drawn first), the last to the puddle.
  const first = grid.indices[0], last = grid.indices[grid.indices.length - 1];
  assert.equal(grid.frame[first * 4], 20);
  assert.equal(grid.frame[last * 4], 5);
  assert.equal(grid.size[last * 4 + 3], 0); // a puddle: no flags
  assert.ok(DECAL_ORDER.indexOf('bare') < DECAL_ORDER.indexOf('puddle'));
  assert.equal(decalFamily('path_edge_2'), 'path_edge');
});

test('strips repeat their cell a whole number of times along their length', () => {
  assert.equal(stripRepeats(9, 1.5, 3.0), 2);
  assert.equal(stripRepeats(2, 1.5, 3.0), 1);
  const grid = buildDecalGrid([{ kind: 'path_edge_1', x: 5, z: 5, rot: 0.3, w: 9, d: 1.5 }], KINDS, LATTICE);
  assert.equal(grid.size[2], 2);
  assert.equal(grid.size[3], DECAL_STRIP | DECAL_PATH_EDGE);
});

test('each decal is one run of the index list, inside its circle; compactRuns keeps the kept runs in order', () => {
  const decals = [
    { kind: 'bare_2', x: 20, z: 5, rot: 0.4, w: 3, d: 2 },
    { kind: 'puddle_1', x: 5, z: 5, rot: 0, w: 2, d: 2 },
    { kind: 'path_edge_1', x: 40, z: 12, rot: 1.1, w: 9, d: 1.5 },
  ];
  const grid = buildDecalGrid(decals, KINDS, LATTICE);
  assert.equal(grid.starts.length, grid.drawn + 1);
  assert.equal(grid.starts[0], 0);
  assert.equal(grid.starts[grid.drawn], grid.indices.length);
  for (let i = 0; i < grid.drawn; i++) {
    assert.ok(grid.starts[i + 1] > grid.starts[i], `decal ${i} has triangles`);
    const [cx, cz, r] = grid.circles.subarray(i * 3, i * 3 + 3);
    for (let k = grid.starts[i]; k < grid.starts[i + 1]; k++) {
      const v = grid.indices[k];
      assert.ok(Math.hypot(grid.positions[v * 3] - cx, grid.positions[v * 3 + 2] - cz) <= r, `vertex of decal ${i} in its circle`);
      assert.ok(Math.abs(grid.frame[v * 4] - cx) < 1e-4, `decal ${i}'s run holds only its own vertices`);
    }
  }
  const dst = new Uint32Array(grid.indices.length);
  const n = compactRuns(grid.starts, (i) => i !== 1, grid.indices, dst);
  const expect = [...grid.indices.subarray(grid.starts[0], grid.starts[1]), ...grid.indices.subarray(grid.starts[2], grid.starts[3])];
  assert.equal(n, expect.length);
  assert.deepEqual([...dst.subarray(0, n)], expect);
  assert.equal(compactRuns(grid.starts, () => true, grid.indices, dst), grid.indices.length);
  assert.deepEqual(dst, grid.indices);
  assert.equal(compactRuns(grid.starts, () => false, grid.indices, dst), 0);
});
