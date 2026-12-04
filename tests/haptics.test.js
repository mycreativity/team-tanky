import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHaptics, PATTERNS } from '../src/ui/haptics.js';

test('patterns: a tick is short, a double has a gap, a long one is longer than a tick', () => {
  assert.ok(PATTERNS.tick.length === 1 && PATTERNS.tick[0] >= 10 && PATTERNS.tick[0] <= 20);
  assert.equal(PATTERNS.double.length, 3);
  assert.ok(PATTERNS.double[1] > PATTERNS.double[0]);
  assert.ok(PATTERNS.long[0] >= 2 * PATTERNS.tick[0]);
});

test('buzz follows the haptics setting and reaches vibrate with the pattern', () => {
  const calls = [];
  let on = true;
  const h = createHaptics({ vibrate: (p) => { calls.push(p); return true; }, getSetting: (k) => (k === 'haptics' ? on : undefined) });
  assert.equal(h.supported, true);
  assert.equal(h.buzz('tick'), true);
  assert.deepEqual(calls, [PATTERNS.tick]);
  on = false;
  assert.equal(h.buzz('double'), false);
  assert.equal(calls.length, 1, 'switched off: nothing vibrates');
});

test('no vibrate API (Safari on iPhone): nothing happens and nothing throws', () => {
  const h = createHaptics({ vibrate: undefined, getSetting: () => true });
  assert.equal(h.supported, false);
  assert.equal(h.buzz('long'), false);
});

test('an unknown pattern, or a vibrate that throws, is quiet', () => {
  const h = createHaptics({ vibrate: () => { throw new Error('blocked'); }, getSetting: () => true });
  assert.equal(h.buzz('nope'), false);
  assert.equal(h.buzz('tick'), false);
});
