import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMoments, openingText, endStats, TEXTS, OPENING_S } from '../src/ui/moments.js';
import { RULES } from '../src/sim/rules.js';

const free = { owner: null, progress: 0 };
const ownedBy = (owner) => ({ owner, progress: owner === 0 ? 1 : -1 });
const END = { winner: 0, reason: 'eliminated' };

test('the opening names your team and side of the island, in the string table', () => {
  assert.deepEqual(openingText(0), { name: 'Bluejackets · west bay', goal: TEXTS.goal });
  assert.deepEqual(openingText(1), { name: 'Brood · east massif', goal: TEXTS.goal });
  assert.equal(openingText(null), null);
  const all = JSON.stringify(TEXTS).toLowerCase();
  for (const word of ['computer', 'bot', 'ai ']) assert.ok(!all.includes(word), `no "${word}" anywhere`);
});

test('the opening banner shows for the first seconds of a match, for each side, not after the result', () => {
  for (const side of [0, 1]) {
    const m = createMoments();
    assert.equal(m.update(0, free, side, null).banner, true, `side ${side} at the start`);
    assert.equal(m.update(OPENING_S - 0.05, free, side, null).banner, true);
    assert.equal(m.update(OPENING_S, free, side, null).banner, false, 'gone after about three seconds');
    assert.equal(m.update(1, free, side, END).banner, false, 'never with a result');
  }
  assert.equal(createMoments().update(0, free, null, null).banner, false, 'no side, no banner');
});

test('a reconnect in the middle of a match shows no banner and no line for what already happened', () => {
  const m = createMoments();
  const s = m.update(RULES.matchTime - 30, ownedBy(0), 0, null); // the last minute, holding the plateau
  assert.equal(s.banner, false);
  assert.equal(s.line, null);
  assert.equal(m.update(RULES.matchTime - 29.9, ownedBy(0), 0, null).line, null);
});

test('turns of the match: the plateau taken by you or the enemy, and the last minute; the newest replaces the older', () => {
  const m = createMoments();
  m.update(10, free, 0, null);
  let s = m.update(10.1, { owner: null, progress: 0.9 }, 0, null);
  assert.equal(s.line, null, 'filling is not holding');
  const seq0 = s.seq;
  s = m.update(10.2, ownedBy(0), 0, null);
  assert.equal(s.line, 'held');
  assert.equal(s.seq, seq0 + 1);
  assert.equal(TEXTS.lines[s.line], 'You hold the Podium! The crowd goes wild.');
  s = m.update(10.3, ownedBy(0), 0, null);
  assert.equal(s.seq, seq0 + 1, 'once per change');
  m.update(20, { owner: null, progress: 0 }, 0, null); // drained to the middle: no line of its own
  assert.equal(m.update(20.1, free, 0, null).seq, seq0 + 1);
  s = m.update(30, ownedBy(1), 0, null);
  assert.equal(s.line, 'lost');
  assert.equal(TEXTS.lines.lost, 'The Podium changes hands!');
  s = m.update(RULES.matchTime - 60.1, ownedBy(1), 0, null);
  assert.equal(s.line, 'lost');
  s = m.update(RULES.matchTime - 60, ownedBy(1), 0, null);
  assert.equal(s.line, 'lastMinute', 'replaces the older line');
  assert.equal(TEXTS.lines.lastMinute, 'One minute left');
  assert.equal(s.seq, seq0 + 3);
  s = m.update(RULES.matchTime - 50, ownedBy(1), 0, null);
  assert.equal(s.seq, seq0 + 3, 'the last minute once');
  assert.equal(m.update(RULES.matchTime, ownedBy(1), 0, { winner: 1, reason: 'plateau' }).line, null, 'the result clears the line');
});

test('from side 1\'s view the plateau lines turn around', () => {
  const m = createMoments();
  m.update(5, free, 1, null);
  assert.equal(m.update(6, ownedBy(1), 1, null).line, 'held');
  assert.equal(m.update(7, ownedBy(0), 1, null).line, 'lost');
});

test('a new match (time back to the start) or a side switch starts over silently', () => {
  const m = createMoments();
  m.update(100, free, 0, null);
  m.update(101, ownedBy(0), 0, null);
  let s = m.update(0, ownedBy(0), 0, null); // a rematch: the clock went back
  assert.equal(s.line, null, 'the old line goes');
  assert.equal(s.banner, true, 'the new match opens');
  s = m.update(0.5, ownedBy(1), 1, null); // the sandbox's side switch
  assert.equal(s.line, null, 'nothing for the switch itself');
  assert.equal(s.banner, true);
  assert.equal(m.update(0.6, ownedBy(0), 1, null).line, 'lost');
});

test('the update allocates nothing: it returns the same object every frame', () => {
  const m = createMoments();
  assert.equal(m.update(0, free, 0, null), m.update(1, free, 0, null));
});

test('the end statistics from your side: tanks destroyed, hit rate and time on the plateau', () => {
  const stats = [
    { destroyed: 3, lost: 1, shots: 12, hits: 7, plateau: 81.6 },
    { destroyed: 1, lost: 3, shots: 0, hits: 0, plateau: 0 },
  ];
  const rows = endStats(stats, 0);
  assert.deepEqual(rows, [
    { label: 'Tanks destroyed', you: '3', enemy: '1' },
    { label: 'Hit rate', you: '58%', enemy: '–' },
    { label: 'Time on the plateau', you: '1:22', enemy: '0:00' },
  ]);
  const theirs = endStats(stats, 1);
  assert.deepEqual(theirs.map((r) => [r.you, r.enemy]), [['1', '3'], ['–', '58%'], ['0:00', '1:22']]);
  assert.equal(endStats(null, 0), null, 'no statistics (an older server): no table');
});
