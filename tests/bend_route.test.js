// The bends of a route (#351, src/sim/navpath.js bendRoute): per unit, clear, on ground as fast, hardly slower.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { buildNavGrid, segmentClear, speedAt } from '../src/world/navgrid.js';
import { bendRoute, findNavPath, segmentTime } from '../src/sim/navpath.js';
import { createTank, planRoute } from '../src/sim/drive.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const time = (nav, r) => r.slice(1).reduce((t, p, i) => t + segmentTime(nav, r[i], p), 0);
const flat = (() => { // 400 x 400 m of open ground
  const nx = 200, nz = 200;
  return { minX: 0, minZ: 0, cell: 2, nx, nz, speed: new Float32Array(nx * nz).fill(7), region: new Int32Array(nx * nz).fill(1), mud: new Uint8Array(nx * nz) };
})();

test('two units get their own lines, the same unit the same line again', () => {
  const route = [{ x: 50, z: 200 }, { x: 350, z: 200 }];
  const lines = [1, 2, 3, 4, 5, 6].map((id) => bendRoute(flat, route, id));
  for (const l of lines) {
    assert.deepEqual([l[0], l[l.length - 1]], route, 'the ends stay');
    const swing = Math.max(...l.map((p) => Math.abs(p.z - 200)));
    assert.ok(swing > 1.5 && swing <= 5, `swings out ${swing} m`);
    assert.ok(time(flat, l) <= time(flat, route) * 1.05);
  }
  for (let a = 0; a < lines.length; a++) for (let b = 0; b < a; b++) {
    const apart = Math.max(...lines[a].map((p, i) => Math.abs(p.z - lines[b][i].z)));
    assert.ok(apart > 1.5, `units ${a + 1} and ${b + 1} at most ${apart} m apart`);
  }
  assert.deepEqual(bendRoute(flat, route, 3), lines[2]);
});

test('a short route stays as it is', () => {
  const route = [{ x: 50, z: 200 }, { x: 60, z: 200 }];
  assert.equal(bendRoute(flat, route, 1), route);
});

test('on the real valley every leg is clear, no point on slower ground than allowed, a few percent slower at most', async () => {
  const level = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL), nav = buildNavGrid(level);
  const spots = [];
  for (let i = 0; spots.length < 14 && i < 4000; i++) {
    const x = nav.minX + ((i * 37) % nav.nx) * nav.cell, z = nav.minZ + ((i * 53) % nav.nz) * nav.cell;
    if (speedAt(nav, x, z) > 0) spots.push({ x, z });
  }
  let bent = 0, n = 0;
  for (const a of spots) for (const b of spots) {
    const r = a === b ? null : findNavPath(nav, a, b);
    if (!r) continue;
    const l = bendRoute(nav, r.points, n % 40 + 1);
    n++;
    // Off the straight legs by over a metre somewhere: a bend one sees.
    if (l.some((p) => Math.min(...r.points.slice(1).map((e, i) => {
      const s = r.points[i], dx = e.x - s.x, dz = e.z - s.z, f = Math.max(0, Math.min(1, ((p.x - s.x) * dx + (p.z - s.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(p.x - s.x - f * dx, p.z - s.z - f * dz);
    })) > 1)) bent++;
    for (let i = 1; i < l.length; i++) assert.ok(segmentClear(nav, l[i - 1], l[i]), 'a clear leg');
    assert.ok(time(nav, l) <= time(nav, r.points) * 1.05 + 1e-9);
  }
  console.log(`# ${bent} of ${n} routes bent`);
  assert.ok(n > 100 && bent > n * 0.6, `${bent} of ${n} bent`);
});

test('planRoute gives the bent line', () => {
  const t = createTank({ id: 5, side: 0, kind: 'heavy', x: 50, z: 200 });
  assert.ok(planRoute(flat, t, 350, 200).ok);
  assert.ok(t.path.length > 20 && t.path.some((p) => Math.abs(p.z - 200) > 1.5));
});
