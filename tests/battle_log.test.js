// The battle log's model (src/ui/battle_log.js): the event-to-line text, the fog (only what the events tell: no
// killer once the event lost its `by`, nothing without a side), the "under attack" throttle, expiry and the cap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineOf, createLogModel, clockText, maxLines, lineOpacity, LINE_TTL, ATTACK_GAP, MAX_LINES } from '../src/ui/battle_log.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';
import { maskEvent } from '../src/sim/vision.js';
import { RULES } from '../src/sim/rules.js';

const W = STRUCTURE_ID + 1;
const structures = [{ id: W, side: 0, kind: 'workshop' }, { id: W + 1, side: 1, kind: 'gunTurret' }];
const kinds = { 7: 'heavy', 8: 'buggy' };
const kindOf = (id) => kinds[id];
const text = (e, side = 0, s = structures) => { const l = lineOf(e, side, s, kindOf); return l && `${l.actor} ${l.text}`; };

test('a unit destroyed: by whom, for either side', () => {
  assert.equal(text({ type: 'destroyed', id: 8, side: 1, kind: 'buggy', by: 7 }), 'Your Bison destroyed a Hare');
  assert.equal(text({ type: 'destroyed', id: 8, side: 0, kind: 'buggy', by: 7 }, 1), 'Your Bison destroyed a Hare', 'the other side reads it the same way round');
  assert.equal(text({ type: 'destroyed', id: 7, side: 0, kind: 'buggy', by: 9 }), 'Your Hare was destroyed', 'killer unknown to this page');
  assert.equal(text({ type: 'destroyed', id: 7, side: 0, kind: 'buggy', by: 7 }), 'Enemy Bison destroyed your Hare');
  assert.equal(text({ type: 'destroyed', id: 5, side: 0, kind: 'artillery', by: -2 }), 'Enemy Hornet destroyed your Scorpion');
  assert.equal(text({ type: 'destroyed', id: 5, side: 1, kind: 'artillery', by: -1 }), 'Your Hornet destroyed a Scorpion');
});

test('a building destroyed, finished, upgraded; a unit built', () => {
  assert.equal(text({ type: 'destroyed', id: W + 1, side: 1, kind: 'gunTurret', by: 7 }), 'Your Bison destroyed a Badger');
  assert.equal(text({ type: 'destroyed', id: W, side: 0, kind: 'workshop' }), 'Your Workshop was destroyed');
  assert.equal(text({ type: 'destroyed', id: -2, side: 1, kind: 'hq' }), 'Enemy HQ was destroyed');
  assert.equal(text({ type: 'destroyed', id: W + 1, side: 1, kind: 'gunTurret', by: W }), 'Your Workshop destroyed a Badger');
  assert.equal(text({ type: 'destroyed', id: -2, side: 1, kind: 'hq', by: -1 }), 'Your Hornet destroyed an HQ');
  assert.equal(text({ type: 'finished', id: W, side: 0, kind: 'workshop' }), 'Your Workshop is built');
  assert.equal(text({ type: 'finished', id: W + 1, side: 1, kind: 'gunTurret' }), 'Enemy Badger is built');
  assert.equal(text({ type: 'upgraded', id: W, side: 0, level: 2 }), 'Your Workshop is upgraded to level 2');
  assert.equal(text({ type: 'built', side: 0, kind: 'artillery', id: 3 }), 'You built a Scorpion');
  assert.equal(text({ type: 'built', side: 1, kind: 'light', id: 3 }), 'Enemy built a Jackal');
});

test('fog and noise: no side, no line; events with no line say nothing', () => {
  assert.equal(lineOf({ type: 'built', side: 0, kind: 'light' }, null, structures, kindOf), null);
  for (const type of ['shot', 'hit', 'miss', 'queued', 'placed', 'upgrading', 'crater', 'felled', 'ended']) assert.equal(lineOf({ type, side: 0 }, 0, structures, kindOf), null, type);
  const m = createLogModel();
  assert.equal(m.feed([{ type: 'built', side: 0, kind: 'light' }], { side: null, now: 0, time: 0 }), false);
  assert.equal(m.lines.length, 0);
});

test('under attack: your HQ and Workshop only, one line per building per ATTACK_GAP', () => {
  const m = createLogModel();
  const ctx = (now) => ({ side: 0, now, time: 60, structures });
  const hit = (id, damage = 5) => ({ type: 'hit', id, damage });
  m.feed([hit(-1), hit(-1), hit(W), hit(W + 1), hit(-2), hit(W, 0)], ctx(0));
  assert.deepEqual(m.lines.map((l) => `${l.actor} ${l.text}`), ['Your HQ is under attack', 'Your Workshop is under attack']);
  m.feed([hit(-1)], ctx(ATTACK_GAP - 1));
  assert.equal(m.lines.length, 2, 'inside the gap');
  m.feed([hit(-1)], ctx(ATTACK_GAP + 0.5));
  assert.equal(m.lines.length, 3);
  assert.equal(m.lines[0].time, clockText(RULES.matchTime - 60));
});

test('expiry and the cap', () => {
  const m = createLogModel();
  const fin = { type: 'finished', id: W, side: 0, kind: 'workshop' };
  m.feed([fin], { side: 0, now: 100, time: 0, structures });
  assert.equal(m.expire(100 + LINE_TTL - 0.1), false);
  assert.equal(m.expire(100 + LINE_TTL), true);
  assert.equal(m.lines.length, 0);
  m.feed(Array(MAX_LINES + 3).fill(fin), { side: 0, now: 0, time: 0, structures });
  assert.equal(m.lines.length, MAX_LINES);
  m.reset();
  assert.equal(m.lines.length, 0);
});

test('clock, line count by screen, opacity', () => {
  assert.equal(clockText(900), '15:00');
  assert.equal(clockText(59.2), '1:00');
  assert.equal(maxLines(844, 390), 8);
  assert.equal(maxLines(667, 375), 8);
  assert.equal(maxLines(390, 844), 5, 'narrow');
  assert.equal(maxLines(740, 340), 5, 'short');
  assert.equal(maxLines(500, 280), 3);
  assert.equal(lineOpacity(7, 8), 1);
  assert.ok(Math.abs(lineOpacity(0, 8) - 0.3) < 1e-9);
  assert.equal(lineOpacity(0, 1), 1);
});

test('fog: a killer the side cannot see is not named (vision.js maskEvent drops its id before the log)', () => {
  const match = { tanks: [], structures: [] }; // tank 7 is nowhere in view
  const e = maskEvent(match, 0, { type: 'destroyed', id: 8, side: 0, kind: 'buggy', by: 7 });
  assert.equal(e.by, undefined);
  assert.equal(text(e), 'Your Hare was destroyed');
});
