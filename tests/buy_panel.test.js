import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { KINDS } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { BUY_KINDS, BUY_IMAGE, tankCountText, moneyText, rateTitle, wholeMoney, buyStateInto, liveOf, lockNote } from '../src/ui/buy_panel.js';
import { incomeAt } from '../src/sim/money.js';
import { formatRate } from '../src/ui/money_format.js';

test('the money line: whole units with K and the rate, "340K · +2.5K/s" (issue #32)', () => {
  assert.equal(moneyText(340990, 2500), '340K · +2.5K/s');
  assert.equal(moneyText(99950, 2500), '99.9K · +2.5K/s', 'rounded down: never reads as a 100K it is not');
  assert.equal(moneyText(850, 0), '850 · +0/s');
  assert.equal(moneyText(NaN, undefined), '0 · +0/s');
  assert.equal(wholeMoney(-3), 0);
});

test('issue #90: the shown rate rises with the clock, +2.5K/s at 0:00, +3.2K/s at 7:30, +4K/s at 15:00; its tooltip says where it goes', () => {
  assert.deepEqual([0, 450, 900].map((t) => moneyText(120000, incomeAt(t))), ['120K · +2.5K/s', '120K · +3.2K/s', '120K · +4K/s']);
  const shown = new Set();
  for (let t = 0; t <= 900; t += 1) shown.add(formatRate(incomeAt(t)));
  assert.equal(shown.size, 16, `the text changes in 0.1K steps, once a minute: ${[...shown].join(' ')}`);
  assert.equal(rateTitle('+2.5K/s'), 'Income +2.5K/s now, rising to +4K/s at 15:00');
  assert.equal(rateTitle('+4K/s'), 'Income +4K/s');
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

test('BUY_KINDS is cheap to expensive (story 15): buggy, salvage, mortar, lynx, light, heavy, then the Scorpion (story 01); every kind has a price in RULES.cost, a label and an image path that exists', () => {
  assert.deepEqual(BUY_KINDS, ['buggy', 'salvage', 'mortar', 'lynx', 'light', 'atgm', 'jammer', 'howitzer', 'uav', 'heavy', 'airdefence', 'artillery']); // the Bat 150K (#264); the Viper 120K (#262); the Heron 200K (#179), the Kestrel 200K (#263); not the Rhino until #249 (comingSoon)
  assert.equal(lockNote('breaker', { tankWorks: 1 }), 'Coming soon', 'never "Needs Tank Works upgrade" for a level no upgrade reaches yet');
  for (const k of BUY_KINDS) {
    assert.ok(RULES.cost[k] > 0, `${k} has a price`);
    assert.ok(BUY_IMAGE[k] && (KINDS[k].model === false || existsSync(new URL(`../${BUY_IMAGE[k]}`, import.meta.url))), `${k} image ${BUY_IMAGE[k]} exists`);
  }
});

test('the salvage button: ready at its price, short below with a fill, full at the cap', () => {
  const out = {}, c = RULES.cost.salvage;
  assert.deepEqual(buyStateInto(c, 2, 'salvage', out), { state: 'ready', fill: 1 });
  assert.equal(buyStateInto(c / 2, 2, 'salvage', out).state, 'short');
  assert.equal(buyStateInto(c / 2, 2, 'salvage', out).fill, 0.5);
  assert.equal(buyStateInto(c, RULES.unitCap, 'salvage', out).state, 'full');
});

test('#271: a building menu shows only the loadout kinds it makes (the Mule always); without a loadout every kind it makes, as before', async () => {
  const { tileShown, PRODUCERS } = await import('../src/ui/buy_panel.js');
  const loadout = ['buggy', 'light', 'artillery', 'heavy']; // J04b's units that the game has (the Rhino is still to come)
  for (const open of PRODUCERS) {
    for (const kind of BUY_KINDS) {
      assert.equal(tileShown(kind, open), KINDS[kind].buyAt === open, `${kind} in ${open} without a loadout`);
      assert.equal(tileShown(kind, open, loadout), KINDS[kind].buyAt === open && (loadout.includes(kind) || !KINDS[kind].level), `${kind} in ${open} with J04b`);
    }
  }
  assert.equal(tileShown('salvage', KINDS.salvage.buyAt, []), true, 'the Mule comes along with any loadout, also an empty one');
  assert.deepEqual(BUY_KINDS.filter((k) => tileShown(k, 'workshop', loadout)), BUY_KINDS.filter((k) => KINDS[k].buyAt === 'workshop' && k !== 'mortar' && k !== 'airdefence' && k !== 'atgm' && k !== 'jammer' && k !== 'uav'), 'J08d: no Beetle (and no Mantis, #246, nor Viper, #262, nor Bat, #264, nor Kestrel, #263: not in J04b)');
  assert.deepEqual(BUY_KINDS.filter((k) => tileShown(k, 'tankWorks', loadout)), ['heavy'], 'no Lynx');
  assert.equal(tileShown('light', 'mule', loadout), false, 'menus that are no building show no unit');
});
