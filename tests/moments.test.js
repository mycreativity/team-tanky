import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMoments, openingText, endStats, TEXTS, OPENING_S } from '../src/ui/moments.js';
import { RULES } from '../src/sim/rules.js';

// One point (a level without capture_points.json), and three: big, north, south.
const bar = (owner) => ({ owner, progress: owner === 0 ? 1 : owner === 1 ? -1 : 0 });
const free = [bar(null)];
const ownedBy = (owner) => [bar(owner)];
const three = (a, b, c) => [bar(a), bar(b), bar(c)];
const END = { winner: 0, reason: 'eliminated' };

test('the opening names your team and side of the island, in the string table', () => {
  assert.deepEqual(openingText(0), { name: 'Bluejackets · west bay', goal: TEXTS.goal });
  assert.deepEqual(openingText(1), { name: 'Brood · east massif', goal: TEXTS.goal });
  assert.equal(TEXTS.goal, 'Knock them out, or hold 2 of the 3 points.');
  assert.deepEqual(openingText(0, 1), { name: 'Bluejackets · west bay', goal: TEXTS.goalOne }, 'a level with one point');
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
  let s = m.update(10.1, [{ owner: null, progress: 0.9 }], 0, null);
  assert.equal(s.line, null, 'filling is not holding');
  const seq0 = s.seq;
  s = m.update(10.2, ownedBy(0), 0, null);
  assert.equal(s.line, 'held');
  assert.equal(s.seq, seq0 + 1);
  assert.equal(TEXTS.lines[s.line], 'You hold the Podium! The crowd goes wild.');
  s = m.update(10.3, ownedBy(0), 0, null);
  assert.equal(s.seq, seq0 + 1, 'once per change');
  m.update(20, free, 0, null); // drained to the middle: no line of its own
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

test('three points: a point taken by you or the enemy, then holding 2 of them; one line at a time', () => {
  const m = createMoments();
  m.update(10, three(null, null, null), 0, null);
  let s = m.update(11, three(null, 0, null), 0, null);
  assert.equal(s.line, 'point');
  assert.equal(TEXTS.lines.point, 'You took a point');
  s = m.update(12, three(null, 0, 1), 0, null);
  assert.equal(s.line, 'pointLost');
  assert.equal(TEXTS.lines.pointLost, 'The enemy took a point');
  const seq = s.seq;
  s = m.update(13, three(0, 0, 1), 0, null);
  assert.equal(s.line, 'two', 'holding 2 beats the point taken in the same frame');
  assert.equal(s.seq, seq + 1, 'one line, one fade');
  assert.equal(TEXTS.lines.two, 'You hold 2 points: your score runs');
  assert.equal(m.update(14, three(0, 0, 1), 0, null).seq, seq + 1, 'once');
  s = m.update(15, three(0, 1, 1), 0, null);
  assert.equal(s.line, 'twoEnemy');
  assert.equal(TEXTS.lines.twoEnemy, 'The enemy holds 2 points: their score runs');
  s = m.update(16, three(1, 1, 1), 0, null);
  assert.equal(s.line, 'lost', 'the big point is the Podium');
  s = m.update(17, three(1, null, 1), 0, null);
  assert.equal(s.line, 'lost', 'a point gone neutral: no line');
});

test('a reconnect with 2 points held announces nothing', () => {
  const m = createMoments();
  assert.equal(m.update(200, three(1, 1, null), 0, null).line, null);
  assert.equal(m.update(200.1, three(1, 1, null), 0, null).line, null);
});

test('the update allocates nothing: it returns the same object every frame', () => {
  const m = createMoments();
  assert.equal(m.update(0, free, 0, null), m.update(1, free, 0, null));
});

test('the end statistics from your side: score, tanks destroyed, hit rate and time on points', () => {
  const stats = [
    { destroyed: 3, lost: 1, shots: 12, hits: 7, points: 81.6 },
    { destroyed: 1, lost: 3, shots: 0, hits: 0, points: 0 },
  ];
  const rows = endStats(stats, 0, [180, 41.7]);
  assert.deepEqual(rows, [
    { label: 'Score', you: '180', enemy: '41' },
    { label: 'Tanks destroyed', you: '3', enemy: '1' },
    { label: 'Hit rate', you: '58%', enemy: '–' },
    { label: 'Time on points', you: '1:22', enemy: '0:00' },
  ]);
  const theirs = endStats(stats, 1, [180, 41.7]);
  assert.deepEqual(theirs.map((r) => [r.you, r.enemy]), [['41', '180'], ['1', '3'], ['–', '58%'], ['0:00', '1:22']]);
  assert.equal(endStats(stats, 0).length, 3, 'no meters (one point): no score row');
  assert.equal(endStats(null, 0), null, 'no statistics (an older server): no table');
  // Task 17: tanks bought, after tanks destroyed.
  const bought = endStats([{ ...stats[0], bought: 4 }, { ...stats[1], bought: 2 }], 1, [180, 41.7]);
  assert.deepEqual(bought.map((r) => r.label), ['Score', 'Tanks destroyed', 'Tanks bought', 'Hit rate', 'Time on points']);
  assert.deepEqual(bought[2], { label: 'Tanks bought', you: '2', enemy: '4' });
});
