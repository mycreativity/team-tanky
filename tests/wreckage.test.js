import test from 'node:test';
import assert from 'node:assert/strict';
import { wreckageSink, wreckageGone, pieceCount } from '../src/render/wreckage.js';
import { RULES } from '../src/sim/rules.js';

test('wreckage rules: 30 s, 4 pieces', () => {
  assert.deepEqual(RULES.wreckage, { sinkTime: 30, pieces: 4 });
});

test('wreckageSink is 0 at age 0 and the full depth at sinkTime', () => {
  assert.equal(wreckageSink(0, 30), 0);
  assert.equal(wreckageSink(30, 30), 1);
  assert.equal(wreckageSink(45, 30), 1);
  assert.equal(wreckageSink(-3, 30), 0);
});

test('wreckageSink only ever goes deeper', () => {
  let last = -1;
  for (let a = 0; a <= 30; a += 0.5) { const d = wreckageSink(a, 30); assert.ok(d >= last && d >= 0 && d <= 1); last = d; }
  assert.ok(wreckageSink(15, 30) > 0.4 && wreckageSink(15, 30) < 0.6, 'half way at half time');
});

test('the pieces are removed from sinkTime on', () => {
  assert.equal(wreckageGone(29.9, 30), false);
  assert.equal(wreckageGone(30, 30), true);
  assert.equal(wreckageGone(100, 30), true);
});

test('a sinkTime of 0 (an admin value) does not divide by zero', () => {
  assert.equal(wreckageSink(0, 0), 1);
  assert.equal(wreckageGone(0, 0), true);
  assert.equal(wreckageGone(0, -5), true);
});

test('3 to 5 pieces whatever the admin sets', () => {
  assert.deepEqual([0, 3, 4, 5, 9, NaN, undefined].map(pieceCount), [3, 3, 4, 5, 5, 4, 4]);
});
