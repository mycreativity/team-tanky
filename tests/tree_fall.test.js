// The view's fall of a felled pine (issue #33, src/render/tree_fall.js): accelerating to its rest angle in fallTime,
// a small rebound, settled after; the rest angle follows the ground ahead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOUNCE, MAX_REST, MIN_REST, SETTLE, fallAngle, fallSettled, restAngle } from '../src/render/tree_fall.js';

test('the angle grows with the square of the time, reaches the rest angle at fallTime, rebounds a little and settles', () => {
  const rest = 1.5;
  assert.equal(fallAngle(-0.5, rest), 0, 'not begun: upright');
  assert.equal(fallAngle(0, rest), 0);
  assert.ok(Math.abs(fallAngle(0.5, rest) - rest / 4) < 1e-12, 'a quarter of the way at half the time');
  assert.ok(Math.abs(fallAngle(1, rest) - rest) < 1e-12, 'down at fallTime');
  const mid = fallAngle(1 + SETTLE / 2, rest);
  assert.ok(Math.abs(mid - rest * (1 - BOUNCE)) < 1e-12, 'the rebound');
  assert.equal(fallAngle(1 + SETTLE, rest), rest);
  assert.equal(fallAngle(9, rest), rest);
  assert.ok(!fallSettled(1) && fallSettled(1 + SETTLE));
  let last = -1;
  for (let u = 0; u <= 1; u += 0.05) { const a = fallAngle(u, rest); assert.ok(a >= last); last = a; }
});

test('the rest angle: level ground lies the crown on the ground; downhill past level, uphill short of it, clamped', () => {
  const flat = () => 0;
  const a = restAngle(flat, 0, 0, 0, 16, 2, 1, 0);
  assert.ok(a > 1.3 && a < Math.PI / 2, `level: just short of 90 degrees (${a})`);
  const down = restAngle((x) => -0.4 * x, 0, 0, 0, 16, 2, 1, 0);
  const up = restAngle((x) => 0.4 * x, 0, 0, 0, 16, 2, 1, 0);
  assert.ok(down > Math.PI / 2 && up < a, 'downhill past level, uphill short');
  assert.equal(restAngle((x) => 10 * x, 0, 0, 0, 16, 2, 1, 0), MIN_REST, 'a wall ahead: clamped');
  assert.equal(restAngle((x) => -10 * x, 0, 0, 0, 16, 2, 1, 0), MAX_REST, 'a cliff ahead: clamped');
});
