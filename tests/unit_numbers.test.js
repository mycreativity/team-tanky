// The unit numbers on the plates (src/sim/unit_numbers.js): the k-th unit of a side shows
// ((k - 1 + offset[side]) % 999) + 1, the offset a hash of the match's seed and the side, so an
// enemy's number does not tell how many units it has built. Pure: no draw from match.rng.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSerial, plateOffset, unitNumber } from '../src/sim/unit_numbers.js';

test('unit numbers: 1..999 (never 000), consecutive per side, wrapping after 999', () => {
  for (const seed of [1, 2, 12345, 0xffffffff]) for (const side of [0, 1]) {
    const off = plateOffset(seed, side);
    assert.ok(Number.isInteger(off) && off >= 0 && off < 999, `offset ${off}`);
    const seen = new Set();
    for (let k = 1; k <= 999; k++) {
      const n = unitNumber(seed, side, k);
      assert.ok(Number.isInteger(n) && n >= 1 && n <= 999, `number ${n}`);
      seen.add(n);
      if (k > 1) assert.equal(n, (unitNumber(seed, side, k - 1) % 999) + 1, 'the next number');
    }
    assert.equal(seen.size, 999, 'every number once in 999 units');
    assert.equal(unitNumber(seed, side, 1000), unitNumber(seed, side, 1));
  }
});

test('unit numbers: the offset differs per side and per seed, and is the same for the same seed', () => {
  const offs = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    assert.equal(plateOffset(seed, 0), plateOffset(seed, 0));
    offs.add(plateOffset(seed, 0));
    offs.add(plateOffset(seed, 1));
  }
  assert.ok(offs.size > 60, `${offs.size} different offsets over 80 (seed, side) pairs`);
  let same = 0;
  for (let seed = 1; seed <= 40; seed++) if (plateOffset(seed, 0) === plateOffset(seed, 1)) same++;
  assert.ok(same <= 2, 'the sides seldom share an offset');
  assert.notEqual(unitNumber(7, 0, 1), 1, 'the first unit does not show 001 (seed 7)');
});

test('unit numbers: nextSerial counts match.serials and does not draw from match.rng', () => {
  let draws = 0;
  const match = { seed: 99, serials: [0, 0], rng: () => { draws++; return 0.5; } };
  assert.equal(nextSerial(match, 1), unitNumber(99, 1, 1));
  assert.equal(nextSerial(match, 1), unitNumber(99, 1, 2));
  assert.equal(nextSerial(match, 0), unitNumber(99, 0, 1));
  assert.deepEqual(match.serials, [1, 2]);
  assert.equal(draws, 0);
});
