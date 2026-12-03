import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatClock, timeLeft, plateauBar, resultTitle, reasonText } from '../src/ui/match_hud.js';
import { healthBar } from '../src/ui/health_bars.js';
import { RULES } from '../src/sim/rules.js';

test('the clock counts down from 10:00 in whole seconds, rounded up', () => {
  assert.equal(formatClock(timeLeft(0)), '10:00');
  assert.equal(formatClock(timeLeft(0.01)), '10:00');
  assert.equal(formatClock(timeLeft(1)), '9:59');
  assert.equal(formatClock(timeLeft(59.5)), '9:01');
  assert.equal(formatClock(timeLeft(540)), '1:00');
  assert.equal(formatClock(timeLeft(599.2)), '0:01');
  assert.equal(formatClock(timeLeft(RULES.matchTime - 1e-9)), '0:00', 'the float sum of the steps');
  assert.equal(formatClock(timeLeft(700)), '0:00');
  assert.equal(formatClock(NaN), '0:00');
});

test('the plateau bar from each side\'s view', () => {
  assert.deepEqual(plateauBar({ owner: null, progress: 0 }, 0), { yours: 0, theirs: 0, holder: null });
  assert.deepEqual(plateauBar({ owner: null, progress: 0.5 }, 0), { yours: 0.5, theirs: 0, holder: null });
  assert.deepEqual(plateauBar({ owner: null, progress: 0.5 }, 1), { yours: 0, theirs: 0.5, holder: null });
  assert.deepEqual(plateauBar({ owner: 1, progress: -1 }, 1), { yours: 1, theirs: 0, holder: 'you' });
  assert.deepEqual(plateauBar({ owner: 1, progress: -1 }, 0), { yours: 0, theirs: 1, holder: 'enemy' });
  assert.deepEqual(plateauBar(null, 0), { yours: 0, theirs: 0, holder: null });
});

test('the end screen\'s title and reason', () => {
  const won = { winner: 0, reason: 'eliminated' };
  assert.equal(resultTitle(won, 0), 'You win');
  assert.equal(resultTitle(won, 1), 'You lose');
  assert.equal(resultTitle({ winner: null, reason: 'draw' }, 0), 'Draw');
  assert.equal(resultTitle(null, 0), '');
  assert.match(reasonText(won, 0, 100), /enemy tank is destroyed/);
  assert.match(reasonText(won, 1, 100), /your tanks are destroyed/);
  assert.match(reasonText({ winner: 1, reason: 'plateau' }, 1, 600), /you holding the plateau/);
  assert.match(reasonText({ winner: 1, reason: 'plateau' }, 0, 600), /enemy holding the plateau/);
  assert.match(reasonText({ winner: 0, reason: 'health' }, 0, 600), /your tanks had more health/);
  assert.match(reasonText({ winner: 0, reason: 'health' }, 1, 600), /enemy.s tanks had more health/);
  assert.match(reasonText({ winner: null, reason: 'draw' }, 0, 600), /equal health/);
  assert.match(reasonText({ winner: null, reason: 'draw' }, 0, 120), /same moment/);
  assert.equal(reasonText({ winner: 0, reason: 'something new' }, 0, 1), 'The match is over.');
});

test('health bars: only damaged or selected tanks, tone by what is left', () => {
  const full = { kind: 'light', hp: RULES.light.hp };
  assert.equal(healthBar(full, false), null);
  assert.deepEqual(healthBar(full, true), { fill: 1, tone: 'ok' });
  assert.deepEqual(healthBar({ kind: 'heavy', hp: 195 }, false), { fill: 0.75, tone: 'ok' });
  assert.equal(healthBar({ kind: 'heavy', hp: 130 }, false).tone, 'low');
  assert.equal(healthBar({ kind: 'light', hp: 25 }, false).tone, 'critical');
  assert.equal(healthBar({ kind: 'light', hp: 0 }, true), null, 'a destroyed tank has none');
  assert.equal(healthBar({ kind: 'mystery', hp: 5 }, true), null);
});
