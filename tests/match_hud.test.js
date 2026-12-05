import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatClock, timeLeft, pointMarkInto, markOrder, meterInto, resultTitle, reasonText, rematchArmed, REMATCH_ARM_MS } from '../src/ui/match_hud.js';
import { healthBar, healthBarInto, barUnder, createHealthBars, BAR_BOX, AVOID_MARGIN } from '../src/ui/health_bars.js';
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

test('a point mark from each side\'s view: who holds it, which way it leans and how full', () => {
  const mark = (bar, side) => ({ ...pointMarkInto(bar, side, { holder: 'x', lean: 'x', fill: 9 }) });
  assert.deepEqual(mark({ owner: null, progress: 0 }, 0), { holder: null, lean: null, fill: 0 });
  assert.deepEqual(mark({ owner: null, progress: 0.5 }, 0), { holder: null, lean: 'you', fill: 0.5 });
  assert.deepEqual(mark({ owner: null, progress: 0.5 }, 1), { holder: null, lean: 'enemy', fill: 0.5 });
  assert.deepEqual(mark({ owner: 1, progress: -1 }, 1), { holder: 'you', lean: 'you', fill: 1 });
  assert.deepEqual(mark({ owner: 1, progress: -0.4 }, 0), { holder: 'enemy', lean: 'enemy', fill: 0.4 });
  assert.deepEqual(mark(null, 0), { holder: null, lean: null, fill: 0 });
  const out = {};
  assert.equal(pointMarkInto({ owner: 0, progress: 1 }, 0, out), out, 'written into out');
});

test('the marks\' order: the big point in the middle, the small one on your side of the island on your end', () => {
  const pts = [{ x: 558, z: 300, size: 'big' }, { x: 622, z: 278, size: 'small' }, { x: 498, z: 326, size: 'small' }];
  assert.deepEqual(markOrder(pts, 0), [2, 0, 1], 'side 0 (the west bay): the western small point on the left');
  assert.deepEqual(markOrder(pts, 1), [1, 0, 2], 'side 1 (the east massif): the eastern one on the left');
  assert.deepEqual(markOrder([pts[0]], 0), [0], 'one point: one mark');
  assert.deepEqual(markOrder([], 1), []);
});

test('the score meters from each side\'s view: shares of scoreTarget and which one runs', () => {
  const T = RULES.scoreTarget;
  const bars = (owners) => owners.map((o) => ({ owner: o, progress: 0 }));
  const out = { yours: 9, theirs: 9, running: 'x' };
  assert.equal(meterInto([T / 2, T / 4], bars([0, 0, 1]), 0, out), out);
  assert.deepEqual(out, { yours: 0.5, theirs: 0.25, running: 'you' });
  assert.deepEqual({ ...meterInto([T / 2, T / 4], bars([0, 0, 1]), 1, out) }, { yours: 0.25, theirs: 0.5, running: 'enemy' });
  assert.deepEqual({ ...meterInto([0, T], bars([0, 1, null]), 0, out) }, { yours: 0, theirs: 1, running: null });
  assert.deepEqual({ ...meterInto(null, null, 0, out) }, { yours: 0, theirs: 0, running: null });
});

test('the end screen\'s title and reason', () => {
  const won = { winner: 0, reason: 'eliminated' };
  assert.equal(resultTitle(won, 0), 'You win');
  assert.equal(resultTitle(won, 1), 'You lose');
  assert.equal(resultTitle({ winner: null, reason: 'draw' }, 0), 'Draw');
  assert.equal(resultTitle(null, 0), '');
  assert.match(reasonText(won, 0, 100), /enemy tank is destroyed/);
  assert.match(reasonText(won, 1, 100), /your tanks are destroyed/);
  assert.match(reasonText({ winner: 1, reason: 'points' }, 1, 300), /Your score filled/);
  assert.match(reasonText({ winner: 1, reason: 'points' }, 0, 300), /enemy.s score filled/);
  assert.match(reasonText({ winner: 0, reason: 'points' }, 0, 600), /Time ran out with your score ahead/);
  assert.match(reasonText({ winner: 0, reason: 'points' }, 1, 600), /Time ran out with the enemy.s score ahead/);
  assert.match(reasonText({ winner: 1, reason: 'plateau' }, 1, 600), /you holding the point/);
  assert.match(reasonText({ winner: 1, reason: 'plateau' }, 0, 600), /enemy holding the point/);
  assert.match(reasonText({ winner: 0, reason: 'health' }, 0, 600), /equal scores, and your tanks had more health/);
  assert.match(reasonText({ winner: 0, reason: 'health' }, 1, 600), /enemy.s tanks had more health/);
  assert.match(reasonText({ winner: null, reason: 'draw' }, 0, 600), /equal scores and equal health/);
  assert.match(reasonText({ winner: null, reason: 'draw' }, 0, 120), /same moment/);
  assert.equal(reasonText({ winner: 0, reason: 'something new' }, 0, 1), 'The match is over.');
});

test('health bars: only damaged or selected tanks, tone by what is left', () => {
  const full = { kind: 'light', hp: RULES.light.hp };
  assert.equal(healthBar(full, false), null);
  assert.deepEqual(healthBar(full, true), { fill: 1, tone: 'ok' });
  assert.deepEqual(healthBar({ kind: 'heavy', hp: 0.75 * RULES.heavy.hp }, false), { fill: 0.75, tone: 'ok' });
  assert.equal(healthBar({ kind: 'heavy', hp: 0.5 * RULES.heavy.hp }, false).tone, 'low');
  assert.equal(healthBar({ kind: 'light', hp: 25 }, false).tone, 'critical');
  assert.equal(healthBar({ kind: 'light', hp: 0 }, true), null, 'a destroyed tank has none');
  assert.equal(healthBar({ kind: 'mystery', hp: 5 }, true), null);
});

test('healthBarInto writes into the slot it is given and says whether a bar shows', () => {
  const slot = { x: 7, y: 8, fill: 0, tone: '' };
  assert.equal(healthBarInto({ kind: 'heavy', hp: 0.5 * RULES.heavy.hp }, false, slot), true);
  assert.deepEqual(slot, { x: 7, y: 8, fill: 0.5, tone: 'low' });
  assert.equal(healthBarInto({ kind: 'light', hp: RULES.light.hp }, false, slot), false, 'full and not selected');
  assert.equal(healthBarInto({ kind: 'light', hp: 0 }, true, slot), false);
});

test('a health bar under the match HUD is hidden (it would cross the HUD labels)', () => {
  // The HUD at the top centre of an 844 x 390 phone.
  const hud = { left: 340, top: 8, right: 504, bottom: 62 };
  assert.equal(barUnder(422, 40, hud), true, 'in the middle of it');
  assert.equal(barUnder(500, 70, hud), true, 'its box (above the point) touches the HUD');
  assert.equal(barUnder(422, 62 - BAR_BOX.top + AVOID_MARGIN + 1, hud), false, 'just below it, past the margin');
  assert.equal(barUnder(504 - BAR_BOX.left + AVOID_MARGIN + 1, 30, hud), false, 'beside it');
  assert.equal(barUnder(422, 200, hud), false);
  assert.equal(barUnder(422, 40, null), false, 'nothing to avoid');
  assert.equal(barUnder(422, 40, { left: 0, top: 0, right: 0, bottom: 0 }), false, 'a hidden HUD');
});

test('[Rematch] takes a tap only REMATCH_ARM_MS after the end card appeared', () => {
  assert.equal(rematchArmed(null, 1e6), false, 'no card');
  assert.equal(rematchArmed(1000, 1000), false, 'the tap that lands as the result comes');
  assert.equal(rematchArmed(1000, 1000 + REMATCH_ARM_MS - 1), false);
  assert.equal(rematchArmed(1000, 1000 + REMATCH_ARM_MS), true);
  assert.ok(REMATCH_ARM_MS >= 500 && REMATCH_ARM_MS <= 1000);
});

test('health bars avoid a HUD that was hidden when they were first drawn (the online lobby)', () => {
  // A minimal DOM: elements with hidden, style, dataset and children.
  const el = () => ({ hidden: false, style: {}, dataset: {}, children: [], className: '', setAttribute() {}, appendChild(c) { this.children.push(c); } });
  const saved = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  globalThis.document = { createElement: el };
  globalThis.addEventListener = () => {};
  try {
    let rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; // display: none
    let reads = 0;
    const hud = { getBoundingClientRect() { reads++; return rect; } };
    const bars = createHealthBars(el(), { avoid: hud });
    const shown = () => bars.element.children.filter((b) => !b.hidden).length;
    const under = [{ x: 422, y: 40, fill: 0.5, tone: 'low' }];
    bars.update(under, 0); // the lobby: no tanks, the HUD hidden
    bars.update(under, 1);
    assert.equal(shown(), 1, 'nothing to avoid while the HUD is hidden');
    rect = { left: 340, top: 8, right: 504, bottom: 62, width: 164, height: 54 }; // the match is on
    bars.update(under, 1);
    assert.equal(shown(), 0, 'the shown HUD is avoided without a resize');
    const n = reads;
    bars.update(under, 1);
    assert.equal(reads, n, 'a shown HUD is read once, not every frame');
  } finally {
    globalThis.document = saved.document;
    globalThis.addEventListener = saved.addEventListener;
  }
});
