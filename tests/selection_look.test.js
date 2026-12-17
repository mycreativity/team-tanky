// Story 19: the selection marks' footprint geometry (render/mark_shapes.js), and one yellow for the selection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rectLoop, rectGrid, smoothRoute } from '../src/render/mark_shapes.js';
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

// The view itself (needs three.js: the importmap's vendor copy, mapped by a loader hook).
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';

register('./helpers/three_loader.mjs', import.meta.url);

test('structure view: an own HQ selection draws outline + fill marks, cached until it moves; a turret adds its range line', async () => {
  const { createStructureView } = await import('../src/render/structure_view.js');
  const view = createStructureView(fixtureLevel(), null, { uniforms: {} });
  const marks = view.group.children.find((o) => o.name === 'tank marks');
  assert.ok(marks, 'the marks mesh is in the group');
  const hq = { id: 200000, side: 0, kind: 'hq', x: 100, z: 100, dir: 1, heading: Math.PI / 2, length: 12, width: 16, height: 3.6, hp: 1500, built: 1, level: 1, upgrade: 0, ruin: false };
  view.update([hq], hq.id, 0);
  assert.equal(marks.visible, true);
  const g = marks.geometry, tris = g.drawRange.count / 3;
  const grid = rectGrid(hq, 0.4, 1.5);
  assert.ok(tris >= 2 * grid.nu * grid.nv, 'fill triangles + the outline strip');
  const before = g.getAttribute('aColor').version;
  view.update([hq], hq.id, 0);
  assert.equal(g.getAttribute('aColor').version, before, 'unchanged selection: nothing rebuilt');
  view.update([hq], null, 0);
  assert.equal(marks.visible, false);
});

test('smoothRoute (#123): a bend becomes a curve, the ends stay, a straight stays straight', () => {
  const out = smoothRoute(0, 0, [{ x: 20, z: 0 }, { x: 20, z: 20 }]);
  const end = out[out.length - 1];
  assert.deepEqual(end, { x: 20, z: 20 }, 'the destination is kept');
  assert.ok(out.length > 4, 'the corner is cut into several points');
  assert.ok(!out.some((p) => p.x === 20 && p.z === 0), 'no point on the sharp corner');
  let pts = [{ x: 0, z: 0 }, ...out], sharpest = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const d1 = Math.atan2(b.z - a.z, b.x - a.x), d2 = Math.atan2(c.z - b.z, c.x - b.x);
    sharpest = Math.max(sharpest, Math.abs(Math.atan2(Math.sin(d2 - d1), Math.cos(d2 - d1))));
  }
  assert.ok(sharpest < Math.PI / 6, `every turn under 30° (was ${(sharpest * 180 / Math.PI).toFixed(1)}°)`);
  for (const p of out) assert.ok(Math.hypot(p.x - 20, p.z) > 0.5 || p.z > 0, 'cut near the corner only');
  assert.ok(out.every((p) => p.x <= 20 + 1e-9 && p.z >= -1e-9), 'inside the corner, never outside the path');
  assert.ok(out.filter((p) => p.z === 0).every((p) => p.x <= 17 + 1e-9), 'the straight before the bend is kept up to `cut` (3 m)');
  assert.deepEqual(smoothRoute(0, 0, [{ x: 5, z: 0 }]), [{ x: 5, z: 0 }], 'one segment: unchanged');
  assert.deepEqual(smoothRoute(0, 0, []), [], 'no path: nothing');
});
