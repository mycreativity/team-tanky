// Story 19: the selection marks' footprint geometry (render/mark_shapes.js), and one yellow for the selection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rectLoop, rectGrid } from '../src/render/mark_shapes.js';
import { SELECT_COLOR, TARGET_COLOR } from '../src/ui/sides.js';

const FP = { x: 10, z: 20, heading: 0.7, length: 12, width: 8 };

test('outline: closed (starts and ends at one point), four corners at the grown half-extent, turned by the heading', () => {
  const { start, path } = rectLoop(FP, 0.4);
  assert.deepEqual(path.at(-1), start);
  assert.equal(path.length, 5);
  const cs = Math.cos(FP.heading), sn = Math.sin(FP.heading);
  for (const p of path.slice(0, 4)) {
    const dx = p.x - FP.x, dz = p.z - FP.z;
    assert.ok(Math.abs(Math.abs(dx * cs + dz * sn) - 6.4) < 1e-9 && Math.abs(Math.abs(-dx * sn + dz * cs) - 4.4) < 1e-9);
  }
});

test('fill grid: points at most `step` apart, all inside the grown footprint, whatever the heading', () => {
  const { nu, nv, points } = rectGrid(FP, 0.4, 1.5);
  assert.equal(points.length, (nu + 1) * (nv + 1));
  assert.ok(12.8 / nu <= 1.5 && 8.8 / nv <= 1.5);
  const cs = Math.cos(FP.heading), sn = Math.sin(FP.heading);
  for (const p of points) {
    const dx = p.x - FP.x, dz = p.z - FP.z;
    assert.ok(Math.abs(dx * cs + dz * sn) <= 6.4 + 1e-9 && Math.abs(-dx * sn + dz * cs) <= 4.4 + 1e-9);
  }
  assert.equal(rectGrid({ ...FP, length: 0.1, width: 0.1 }, 0, 1.5).points.length, 4); // never degenerate
});

test('the selection yellow is not the attack-target colour', () => {
  assert.notEqual(SELECT_COLOR, TARGET_COLOR);
});
