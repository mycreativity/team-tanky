import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMoments, openingText, endStats, TEXTS, OPENING_S } from '../src/ui/moments.js';
import { RULES } from '../src/sim/rules.js';

const END = { winner: 0, reason: 'eliminated' };

test('the opening names your team and side of the island, in the string table', () => {
  assert.deepEqual(openingText(0), { name: 'Green · west bay', goal: TEXTS.goal });
  assert.deepEqual(openingText(1), { name: 'Red · east massif', goal: TEXTS.goal });
  assert.equal(TEXTS.goal, 'Destroy every enemy tank.');
  assert.equal(openingText(null), null);
  const all = JSON.stringify(TEXTS).toLowerCase();
  for (const word of ['computer', 'bot', 'ai ']) assert.ok(!all.includes(word), `no "${word}" anywhere`);
});

test('the opening banner shows for the first seconds of a match, for each side, not after the result', () => {
  for (const side of [0, 1]) {
    const m = createMoments();
    assert.equal(m.update(0, side, null).banner, true, `side ${side} at the start`);
    assert.equal(m.update(OPENING_S - 0.05, side, null).banner, true);
    assert.equal(m.update(OPENING_S, side, null).banner, false, 'gone after about three seconds');
    assert.equal(m.update(1, side, END).banner, false, 'never with a result');
  }
  assert.equal(createMoments().update(0, null, null).banner, false, 'no side, no banner');
});

test('a reconnect in the middle of a match shows no banner and no line for what already happened', () => {
  const m = createMoments();
  const s = m.update(RULES.matchTime - 30, 0, null); // inside the last minute
  assert.equal(s.banner, false);
  assert.equal(s.line, null);
  assert.equal(m.update(RULES.matchTime - 29.9, 0, null).line, null);
});

test('turns of the match: the last minute, once; the result clears the line', () => {
  const m = createMoments();
  m.update(10, 0, null);
  const seq0 = m.update(10.1, 0, null).seq;
  assert.equal(m.update(RULES.matchTime - 60.1, 0, null).line, null);
  const s = m.update(RULES.matchTime - 60, 0, null);
  assert.equal(s.line, 'lastMinute');
  assert.equal(TEXTS.lines.lastMinute, 'One minute left');
  assert.equal(s.seq, seq0 + 1);
  assert.equal(m.update(RULES.matchTime - 50, 0, null).seq, seq0 + 1, 'the last minute once');
  assert.equal(m.update(RULES.matchTime, 0, { winner: 1, reason: 'health' }).line, null, 'the result clears the line');
});

test('a new match (time back to the start) or a side switch starts over silently', () => {
  const m = createMoments();
  m.update(RULES.matchTime - 61, 0, null);
  m.update(RULES.matchTime - 59, 0, null);
  let s = m.update(0, 0, null); // a rematch: the clock went back
  assert.equal(s.line, null, 'the old line goes');
  assert.equal(s.banner, true, 'the new match opens');
  s = m.update(0.5, 1, null); // the sandbox's side switch
  assert.equal(s.line, null);
  assert.equal(s.banner, true);
});

test('the update allocates nothing: it returns the same object every frame', () => {
  const m = createMoments();
  assert.equal(m.update(0, 0, null), m.update(1, 0, null));
});

test('the end statistics from your side: tanks destroyed, hit rate', () => {
  const stats = [
    { destroyed: 3, lost: 1, shots: 12, hits: 7 },
    { destroyed: 1, lost: 3, shots: 0, hits: 0 },
  ];
  const rows = endStats(stats, 0);
  assert.deepEqual(rows, [
    { label: 'Tanks destroyed', you: '3', enemy: '1' },
    { label: 'Hit rate', you: '58%', enemy: '–' },
  ]);
  assert.deepEqual(endStats(stats, 1).map((r) => [r.you, r.enemy]), [['1', '3'], ['–', '58%']]);
  assert.equal(endStats(null, 0), null, 'no statistics (an older server): no table');
  // Task 17: tanks bought, after tanks destroyed.
  const bought = endStats([{ ...stats[0], bought: 4 }, { ...stats[1], bought: 2 }], 1);
  assert.deepEqual(bought.map((r) => r.label), ['Tanks destroyed', 'Tanks bought', 'Hit rate']);
  assert.deepEqual(bought[1], { label: 'Tanks bought', you: '2', enemy: '4' });
});
