import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/sim/rules.js';
import { tankCountText, moneyText, wholeMoney, buyStateInto, bonusOn, liveOf } from '../src/ui/buy_panel.js';

test('the money line: whole units and the rate, "340 · +14/s"', () => {
  assert.equal(moneyText(340.99, 14), '340 · +14/s');
  assert.equal(moneyText(99.9999999, 5), '100 · +5/s', 'a hair short of a whole number counts as it');
  assert.equal(moneyText(NaN, undefined), '0 · +0/s');
  assert.equal(wholeMoney(-3), 0);
});

test('a buy button: ready, short with a fill of how close the money is, full at the cap', () => {
  const out = {};
  assert.deepEqual(buyStateInto(300, 3, 'heavy', out), { state: 'ready', fill: 1 });
  assert.deepEqual(buyStateInto(125, 3, 'heavy', out), { state: 'short', fill: 0.5 });
  assert.deepEqual(buyStateInto(125, 3, 'light', out), { state: 'ready', fill: 1 });
  assert.deepEqual(buyStateInto(0, 3, 'light', out), { state: 'short', fill: 0 });
  assert.deepEqual(buyStateInto(5000, RULES.unitCap, 'light', out), { state: 'full', fill: 1 });
  assert.equal(buyStateInto(RULES.cost.light - 1e-9, 0, 'light', out).state, 'ready');
});

test('the bonus is on with 2 points or more; live tanks of a side only', () => {
  const bars = (o) => o.map((owner) => ({ owner, progress: 0 }));
  assert.equal(bonusOn(bars([0, 0, null]), 0), true);
  assert.equal(bonusOn(bars([0, 1, null]), 0), false);
  assert.equal(bonusOn(bars([0]), 0), false);
  assert.equal(bonusOn(null, 0), false);
  assert.equal(liveOf([{ side: 0, hp: 5 }, { side: 0, hp: 0 }, { side: 1, hp: 9 }], 0), 1);
});

test('the one tank counter: live over the cap, whatever the kind', () => {
  assert.equal(tankCountText(5), `5/${RULES.unitCap}`);
  assert.equal(tankCountText(RULES.unitCap), `${RULES.unitCap}/${RULES.unitCap}`);
});
