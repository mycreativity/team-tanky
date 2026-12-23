// When the result card comes after a battle, and how long the battlefield waits for it (#355, #454, src/ui/battle_end.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { LATE_FALL, PLAIN, endTimes, fallAfter } from '../src/ui/battle_end.js';
import { BIG_AT, SHAKE } from '../src/render/hq_climax.js';
import { AFTERMATH } from '../src/sim/aftermath.js';

test('an HQ goes up in every decided battle, at once when it was shot down, a moment later when the clock decided or a side left; the match and the server\'s record agree', () => {
  assert.equal(LATE_FALL, AFTERMATH.fall, 'the shell does not load the sim for it');
  const pairs = [ // the match's result, the record of the server for the winner and for the loser, seconds until the HQ goes
    [{ winner: 0, reason: 'base' }, { outcome: 'win', reason: 'buildings' }, { outcome: 'loss', reason: 'buildings' }, 0],
    [{ winner: null, reason: 'draw' }, { outcome: 'draw', reason: 'buildings' }, { outcome: 'draw', reason: 'buildings' }, 0], // both fell
    [{ winner: 1, reason: 'damage' }, { outcome: 'win', reason: 'time' }, { outcome: 'loss', reason: 'time' }, AFTERMATH.fall],
    [{ winner: 1, reason: 'left' }, { outcome: 'win', reason: 'left' }, { winner: 1, reason: 'left' }, AFTERMATH.fall], // (the loser: below)
    [{ winner: null, reason: 'damage' }, { outcome: 'draw', reason: 'time' }, { outcome: 'draw', reason: 'time' }, null], // equal damage on the clock
  ];
  for (const [match, won, lost, at] of pairs) for (const r of [match, won, lost]) assert.equal(fallAfter(r), at, JSON.stringify(r));
  assert.equal(fallAfter({ outcome: 'draw', reason: 'server' }), null);
  assert.equal(fallAfter({ outcome: 'win', reason: 'server' }), null, 'a battle the server stopped');
  assert.equal(fallAfter(null), null);
  assert.deepEqual([fallAfter({ outcome: 'loss', reason: 'left' }), endTimes({ outcome: 'loss', reason: 'left' })], [null, PLAIN], 'who left is told no more of the battle: the card at once');
});

test('the card comes when the big blast has had its moment; a battlefield that gets no card does not wait long', () => {
  for (const r of [{ winner: 0, reason: 'base' }, { winner: 1, reason: 'damage' }, { winner: 1, reason: 'left' }, { winner: null, reason: 'draw' }]) {
    const t = endTimes(r), big = 1000 * (fallAfter(r) + BIG_AT);
    assert.ok(t.card >= big + 1000 * SHAKE.seconds + 1000, `${r.reason}: ${t.card}`);
    assert.ok(t.card <= 5000, 'nobody waits longer than five seconds for the result');
    assert.ok(t.leave >= t.card + 3000 && t.leave <= 1000 * AFTERMATH.seconds, 'the server has a moment to send the result; without one nobody looks at a field that stands still');
    assert.deepEqual(Object.keys(t), ['card', 'leave'], 'no picture over the battlefield (#454)');
  }
  assert.deepEqual(endTimes({ winner: null, reason: 'damage' }), PLAIN, 'nothing goes up: as before');
  assert.deepEqual(endTimes(null), PLAIN);
});
