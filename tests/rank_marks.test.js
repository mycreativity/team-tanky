import test from 'node:test';
import assert from 'node:assert/strict';
import { RANKS, RANK_MARKS } from '../src/journey/data/ranks.js';

test('rank marks: every rank has its own mark', () => {
  assert.equal(RANK_MARKS.length, RANKS.length);
  assert.equal(new Set(RANK_MARKS).size, RANKS.length);
  for (const d of RANK_MARKS) {
    assert.match(d, /^M[-\d.A-Za-z ]+Z$/);
    for (const n of d.match(/-?\d+(\.\d+)?/g)) assert.ok(n >= 0 && n <= 24, `${n} outside 24 x 24`);
  }
});

test('rank marks: the mark at index i belongs to rank i + 1 (rankGlyph looks it up by id)', () => {
  assert.ok(RANKS.every((r, i) => r.id === i + 1));
});
