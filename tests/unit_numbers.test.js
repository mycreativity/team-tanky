// The tactical numbers on the plates (src/sim/unit_numbers.js, issue #111): the k-th unit of a side shows
// ((k - 1 + offset[side]) % 90) + 10, two digits 10..99, the offset a hash of the match's seed and the side, so an
// enemy's number does not tell how many units it has built. Pure: no draw from match.rng.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSerial, plateOffset, unitNumber, shownNumber, FIRST, COUNT } from '../src/sim/unit_numbers.js';
import { RULES } from '../src/sim/rules.js';

test('unit numbers: two digits 10..99, consecutive per side, wrapping from 99 to 10 after 90 units', () => {
  assert.equal(FIRST, 10);
  assert.equal(COUNT, 90);
  for (const seed of [1, 2, 12345, 0xffffffff]) for (const side of [0, 1]) {
    const off = plateOffset(seed, side);
    assert.ok(Number.isInteger(off) && off >= 0 && off < 90, `offset ${off}`);
    const seen = new Set();
    for (let k = 1; k <= 90; k++) {
      const n = unitNumber(seed, side, k);
      assert.ok(Number.isInteger(n) && n >= 10 && n <= 99, `number ${n}`);
      seen.add(n);
      if (k > 1) { const p = unitNumber(seed, side, k - 1); assert.equal(n, p === 99 ? 10 : p + 1, 'the next number'); }
    }
    assert.equal(seen.size, 90, 'every number once in 90 units');
    assert.equal(unitNumber(seed, side, 91), unitNumber(seed, side, 1));
  }
});

test('unit numbers: live numbers stay unique in practice: a side never has more than RULES.unitCap units, far fewer than 90', () => {
  assert.ok(RULES.unitCap <= 30, `unitCap ${RULES.unitCap}`);
  // any unitCap consecutive units of a side carry different numbers
  for (const seed of [3, 77]) {
    for (let k = 1; k <= 200; k++) {
      const nums = new Set();
      for (let j = 0; j < RULES.unitCap; j++) nums.add(unitNumber(seed, 0, k + j));
      assert.equal(nums.size, RULES.unitCap);
    }
  }
});

test('unit numbers: the offset differs per side and per seed, and is the same for the same seed', () => {
  const offs = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    assert.equal(plateOffset(seed, 0), plateOffset(seed, 0));
    offs.add(plateOffset(seed, 0));
    offs.add(plateOffset(seed, 1));
  }
  assert.ok(offs.size > 45, `${offs.size} different offsets over 80 (seed, side) pairs (90 possible)`);
  let same = 0;
  for (let seed = 1; seed <= 40; seed++) if (plateOffset(seed, 0) === plateOffset(seed, 1)) same++;
  assert.ok(same <= 3, 'the sides seldom share an offset');
  assert.notEqual(unitNumber(7, 0, 1), 10, 'the first unit does not show 10 (seed 7)');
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

test('shownNumber: the serial as shown, 10..99; an older serial wraps into it; 0 for none', () => {
  assert.equal(shownNumber(14), 14);
  assert.equal(shownNumber(99), 99);
  assert.equal(shownNumber(100), 10);
  assert.equal(shownNumber(5), 95);
  assert.equal(shownNumber(0), 0);
  assert.equal(shownNumber(undefined), 0);
});
