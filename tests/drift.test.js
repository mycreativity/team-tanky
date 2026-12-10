// The start screen's camera drift (src/render/drift.js, polish task 13).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDrift, driftPath, driftStops, LOOP_S, BLEND_S, MAX_DT } from '../src/render/drift.js';

const LEVEL = { minX: 0, minZ: 0, width: 450, depth: 280, bases: [{ x: 94, z: 140 }, { x: 356, z: 140 }] }; // island_03's shape

test('the stops: both bases and the middle from north and south, inside the zoom limits', () => {
  const stops = driftStops(LEVEL, { min: 30, max: 350 });
  assert.equal(stops.length, 4);
  assert.ok(stops[0].x < 225 && stops[2].x > 225, 'the west base, then the east base');
  assert.ok(stops[1].z < 140 && stops[3].z > 140, 'the middle from the north, then from the south');
  for (const s of stops) assert.ok(s.w >= 30 && s.w <= 350, JSON.stringify(s));
  for (const s of driftStops(LEVEL, { min: 30, max: 120 })) assert.ok(s.w <= 120, 'a narrow limit wins');
  assert.equal(driftStops({ ...LEVEL, bases: [] }).length, 4, 'a level without bases still gets a loop');
});

test('the path is closed, passes through every stop and moves at a steady pace', () => {
  const stops = driftStops(LEVEL);
  const path = driftPath(stops);
  const a = path.at(0), b = path.at(1 - 1e-9);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.5, 'closed');
  stops.forEach((s, i) => {
    const p = path.at(path.stopAt(i));
    assert.ok(Math.hypot(p.x - s.x, p.z - s.z) < 0.5 && Math.abs(p.w - s.w) < 0.5, `stop ${i}`);
  });
  const steps = 200, d = [];
  let prev = path.at(0);
  for (let i = 1; i <= steps; i++) { const p = path.at(i / steps); d.push(Math.hypot(p.x - prev.x, p.z - prev.z)); prev = p; }
  const mean = d.reduce((x, y) => x + y) / d.length;
  for (const x of d) assert.ok(Math.abs(x - mean) < mean * 0.05, `steady: ${x} vs ${mean}`);
  assert.ok(path.length / LOOP_S < 10, `slow: ${(path.length / LOOP_S).toFixed(1)} m/s`);
});

test('the drift eases from the camera onto the loop, and a long pause moves it one short step', () => {
  const path = driftPath(driftStops(LEVEL));
  const drift = createDrift(path);
  assert.equal(drift.on, false);
  const cam = { x: 120, z: 150, w: 130 };
  drift.start(cam);
  assert.equal(drift.on, true);
  const out = {};
  drift.advance(0, out);
  assert.deepEqual(out, cam, 'no jump at the start');
  let last = { ...out };
  for (let t = 0; t < BLEND_S + 1; t += 1 / 60) {
    drift.advance(1 / 60, out);
    assert.ok(Math.hypot(out.x - last.x, out.z - last.z) < 1, 'smooth');
    last = { ...out };
  }
  drift.advance(60, out); // a hidden page comes back
  assert.ok(Math.hypot(out.x - last.x, out.z - last.z) <= (path.length / LOOP_S) * MAX_DT * 1.02, 'one clamped step');
  drift.advance(NaN, out);
  drift.stop();
  assert.equal(drift.on, false);
});
