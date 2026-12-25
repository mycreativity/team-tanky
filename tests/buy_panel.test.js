import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { KINDS } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { BUY_KINDS, buyOrder, orderButtons, tankCountText, tileShown, moneyText, rateTitle, wholeMoney, buyStateInto, liveOf, lockNote } from '../src/ui/buy_panel.js';
import { unitPicture } from '../src/ui/unit_pictures.js';
import { incomeAt } from '../src/sim/money.js';
import { formatRate } from '../src/ui/money_format.js';

test('the money line: whole units with K and the rate, "340K · +2.5K/s" (issue #32)', () => {
  assert.equal(moneyText(340990, 2500), '340K · +2.5K/s');
  assert.equal(moneyText(99950, 2500), '99.9K · +2.5K/s', 'rounded down: never reads as a 100K it is not');
  assert.equal(moneyText(850, 0), '850 · +0/s');
  assert.equal(moneyText(NaN, undefined), '0 · +0/s');
  assert.equal(wholeMoney(-3), 0);
});

test('issue #90: the shown rate rises with the clock, +5K/s at 0:00, +6K/s at 5:00, +7K/s at 10:00; its tooltip says where it goes', () => {
  assert.deepEqual([0, 300, 600].map((t) => moneyText(120000, incomeAt(t))), ['120K · +5K/s', '120K · +6K/s', '120K · +7K/s']);
  const shown = new Set();
  for (let t = 0; t <= 600; t += 1) shown.add(formatRate(incomeAt(t)));
  assert.equal(shown.size, 21, `the text changes in 0.1K steps, about every 30 s: ${[...shown].join(' ')}`);
  assert.equal(rateTitle('+4.5K/s'), 'Income +4.5K/s now, rising to +14K/s at 10:00', 'with the double money of the end (#356)');
  assert.equal(rateTitle('+14K/s'), 'Income +14K/s');
});

test('a buy button: ready, short with a fill of how close the money is, full at the cap', () => {
  const out = {};
  assert.deepEqual(buyStateInto(300000, 3, 'heavy', out), { state: 'ready', fill: 1 });
  assert.deepEqual(buyStateInto(RULES.cost.heavy / 2, 3, 'heavy', out), { state: 'short', fill: 0.5 });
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

test('BUY_KINDS is cheap to expensive (story 15): buggy, mortar, lynx, light, heavy, then the Scorpion (story 01); every kind has a price in RULES.cost, a label and an image path that exists', () => {
  assert.deepEqual(BUY_KINDS, ['buggy', 'laser', 'raider', 'picket', 'mortar', 'lynx', 'light', 'atgm', 'airdefence', 'radar', 'howitzer', 'uav', 'bomber', 'heavy', 'breaker', 'superheavy', 'artillery']); // the Viper 120K (#262); the Mantis 150K (#379); the Heron 200K (#179), the Kestrel 200K (#263) and the Condor 200K (#375); the Rhino buyable at once (#295); the Fox 70K (#429), the Armadillo 70K (#431)
  assert.equal(lockNote('breaker', { extTracked: 0 }), 'Needs Tracked extension', '#295: no levels, only the building');
  assert.ok(!lockNote('breaker', { extTracked: 1 }), 'the Rhino is buyable once the tracked extension stands');
  for (const k of BUY_KINDS) {
    assert.ok(RULES.cost[k] > 0, `${k} has a price`);
    assert.ok(KINDS[k].model === false || existsSync(new URL(`../${unitPicture(k)}`, import.meta.url)), `${k} image ${unitPicture(k)} exists`);
  }
});

test('the Hare button: ready at its price, short below with a fill, full at the cap', () => {
  const out = {}, c = RULES.cost.buggy;
  assert.deepEqual(buyStateInto(c, 2, 'buggy', out), { state: 'ready', fill: 1 });
  assert.equal(buyStateInto(c / 2, 2, 'buggy', out).state, 'short');
  assert.equal(buyStateInto(c / 2, 2, 'buggy', out).fill, 0.5);
  assert.equal(buyStateInto(c, RULES.unitCap, 'buggy', out).state, 'full');
});

test('#271: a building menu shows only the loadout kinds it makes; without a loadout every kind it makes, as before', async () => {
  const { tileShown, PRODUCERS } = await import('../src/ui/buy_panel.js');
  const loadout = ['buggy', 'light', 'artillery', 'heavy']; // J04b's units that the game has (the Rhino is still to come)
  for (const open of PRODUCERS) {
    for (const kind of BUY_KINDS) {
      assert.equal(tileShown(kind, open), KINDS[kind].buyAt === open, `${kind} in ${open} without a loadout`);
      assert.equal(tileShown(kind, open, loadout), KINDS[kind].buyAt === open && (loadout.includes(kind) || !KINDS[kind].level), `${kind} in ${open} with J04b`);
    }
  }
  assert.deepEqual(BUY_KINDS.filter((k) => tileShown(k, 'extWheeled', loadout)), BUY_KINDS.filter((k) => KINDS[k].buyAt === 'extWheeled' && k !== 'mortar' && k !== 'airdefence' && k !== 'uav' && k !== 'bomber' && k !== 'radar' && k !== 'raider'), 'J08d: no Beetle (and no Mantis, #246, nor Kestrel, #263, nor Condor, #375, nor Fox, #429: not in J04b)');
  assert.deepEqual(BUY_KINDS.filter((k) => tileShown(k, 'extTracked', loadout)), ['heavy'], 'no Lynx (nor Viper, #327: not in J04b)');
  assert.ok(tileShown('atgm', 'extTracked') && !tileShown('atgm', 'extWheeled'), 'the Viper is sold at the tracked extension (#327)');
  assert.equal(tileShown('light', 'hq', loadout), false, 'the HQ makes no unit (#294)');
});

test('#386: the buttons stand in the order of the loadout, the rest after them; without a loadout cheap to expensive', () => {
  assert.deepEqual(buyOrder(null), BUY_KINDS);
  assert.deepEqual(buyOrder(), BUY_KINDS);
  const loadout = ['uav', 'light', 'heavy', 'buggy', 'atgm', 'lynx'];
  const order = buyOrder(loadout);
  assert.deepEqual(order.slice(0, 6), loadout);
  assert.deepEqual(order.slice(6), BUY_KINDS.filter((k) => !loadout.includes(k)), 'the hidden ones keep their order');
  assert.deepEqual([...order].sort(), [...BUY_KINDS].sort(), 'every kind once');
  assert.deepEqual(order.filter((k) => tileShown(k, 'extWheeled', loadout)), loadout.filter((k) => KINDS[k].buyAt === 'extWheeled'), 'so each hall shows its own in the order of the loadout');
  assert.deepEqual(order.filter((k) => tileShown(k, 'extTracked', loadout)), loadout.filter((k) => KINDS[k].buyAt === 'extTracked'));
  assert.deepEqual(buyOrder(['nope', 'heavy']).slice(0, 2), ['heavy', 'buggy'], 'a kind without a button is passed over');
});

test('#386: the buttons are moved in the page itself (the keyboard and a screen reader follow it), and only when the order is another one', () => {
  const group = { list: [], moves: 0, append(...els) { this.moves++; this.list = [...this.list.filter((e) => !els.includes(e)), ...els]; } };
  const buttons = BUY_KINDS.map((kind) => ({ kind, b: { kind } }));
  group.list = buttons.map((k) => k.b);
  const shown = () => group.list.map((b) => b.kind);
  let key = orderButtons(group, buttons, null, BUY_KINDS.join());
  assert.deepEqual([shown(), group.moves], [BUY_KINDS, 0], 'no loadout: nothing moves');
  key = orderButtons(group, buttons, ['heavy', 'buggy'], key);
  assert.deepEqual([shown().slice(0, 2), group.moves], [['heavy', 'buggy'], 1]);
  key = orderButtons(group, buttons, ['heavy', 'buggy'], key);
  assert.equal(group.moves, 1, 'the same loadout in a new list (a reconnect): nothing moves, so the keyboard keeps its place');
  orderButtons(group, buttons, null, key);
  assert.deepEqual([shown(), group.moves], [BUY_KINDS, 2], 'the next match without one: cheap to expensive again');
});

test('#356: a ticking text stays in the text node it has', async () => {
  const { tickText } = await import('../src/ui/tick_text.js');
  const node = { nodeType: 3, data: '12K', nextSibling: null }, el = { firstChild: node, textContent: 'old' };
  tickText(el, '13K');
  assert.deepEqual([node.data, el.textContent], ['13K', 'old']);
  const empty = { firstChild: null, textContent: '' };
  tickText(empty, '1K');
  assert.equal(empty.textContent, '1K');
});

test('#356: both pages hand the bar the score, the lead and the money factor of the moment shown', async () => {
  const { readFileSync } = await import('node:fs');
  for (const [page, score, time] of [['main.js', 'scoreOf\\(match\\)', 'shownTime\\(match\\)'], ['net/online_game.js', 'f\\.score', 'f\\.clock']]) {
    const s = readFileSync(new URL(`../src/${page}`, import.meta.url), 'utf8').split('\n').map((l) => l.replace(/\/\/ .*$/, '')).join('\n');
    const order = (...res) => { let at = 0; for (const re of res) { const m = new RegExp(re).exec(s.slice(at)); assert.ok(m, `${page}: ${re}`); at += m.index + m[0].length; } };
    order(`hudArgs\\.score = ${score};`, 'hudArgs\\.lead = leadIn\\(news\\);', 'hud\\.update\\(hudArgs\\)');
    assert.match(readFileSync(new URL('../src/ui/match_hud.js', import.meta.url), 'utf8'), /model\.update\(time, .*, lead, score\);/, 'the lines look at the score');
    order(`buyArgs\\.factor = moneyFactor\\(${time}\\);`, 'play\\.buyPanel\\.update\\(buyArgs\\)');
  }
});
