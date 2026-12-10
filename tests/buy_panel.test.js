import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { RULES } from '../src/sim/rules.js';
import { BUY_KINDS, BUY_IMAGE, tankCountText, moneyText, wholeMoney, buyStateInto, liveOf } from '../src/ui/buy_panel.js';

test('the money line: whole units with K and the rate, "340K · +2.5K/s" (issue #32)', () => {
  assert.equal(moneyText(340990, 2500), '340K · +2.5K/s');
  assert.equal(moneyText(99950, 2500), '99.9K · +2.5K/s', 'rounded down: never reads as a 100K it is not');
  assert.equal(moneyText(850, 0), '850 · +0/s');
  assert.equal(moneyText(NaN, undefined), '0 · +0/s');
  assert.equal(wholeMoney(-3), 0);
});

test('a buy button: ready, short with a fill of how close the money is, full at the cap', () => {
  const out = {};
  assert.deepEqual(buyStateInto(300000, 3, 'heavy', out), { state: 'ready', fill: 1 });
  assert.deepEqual(buyStateInto(125000, 3, 'heavy', out), { state: 'short', fill: 0.5 });
  assert.deepEqual(buyStateInto(125000, 3, 'light', out), { state: 'ready', fill: 1 });
  assert.deepEqual(buyStateInto(0, 3, 'light', out), { state: 'short', fill: 0 });
  assert.deepEqual(buyStateInto(5e6, RULES.unitCap, 'light', out), { state: 'full', fill: 1 });
  assert.equal(buyStateInto(RULES.cost.light, 0, 'light', out).state, 'ready');
  assert.equal(buyStateInto(RULES.cost.light - 1, 0, 'light', out).state, 'short', 'money is whole: one short is short');
});

test('live tanks of a side only', () => {
  assert.equal(liveOf([{ side: 0, hp: 5 }, { side: 0, hp: 0 }, { side: 1, hp: 9 }], 0), 1);
});

test('the one tank counter: live over the cap, whatever the kind', () => {
  assert.equal(tankCountText(5), `5/${RULES.unitCap}`);
  assert.equal(tankCountText(RULES.unitCap), `${RULES.unitCap}/${RULES.unitCap}`);
});

test('BUY_KINDS is cheap to expensive (story 15): buggy, light, salvage, heavy, then the Scorpion (story 01); every kind has a price in RULES.cost, a label and an image path that exists', () => {
  assert.deepEqual(BUY_KINDS, ['buggy', 'light', 'salvage', 'heavy', 'artillery']);
  for (const k of BUY_KINDS) {
    assert.ok(RULES.cost[k] > 0, `${k} has a price`);
    assert.ok(BUY_IMAGE[k] && existsSync(new URL(`../${BUY_IMAGE[k]}`, import.meta.url)), `${k} image ${BUY_IMAGE[k]} exists`);
  }
});

test('the salvage button: ready at its price, short below with a fill, full at the cap', () => {
  const out = {}, c = RULES.cost.salvage;
  assert.deepEqual(buyStateInto(c, 2, 'salvage', out), { state: 'ready', fill: 1 });
  assert.equal(buyStateInto(c / 2, 2, 'salvage', out).state, 'short');
  assert.equal(buyStateInto(c / 2, 2, 'salvage', out).fill, 0.5);
  assert.equal(buyStateInto(c, RULES.unitCap, 'salvage', out).state, 'full');
});
