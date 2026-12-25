// The loadout in the battle (issue #271, src/sim/loadout.js): the level per unit, what a loadout needs and what its first unit costs
// (the HQ extensions of #295: no building levels), the mark, and the computer opponent's loadout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, UNIT_KINDS, LEVELS, levelOf } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import {
  LOADOUT_MAX, BASE_START_MONEY, allows, botHeavyMax, botLoadout, buildingCost, firstCostOf, firstUnitOf, loadoutSummary, markOf, needsLine, needsOf, normalLoadout,
} from '../src/sim/loadout.js';

const NAMES = { extWheeled: 'Wheeled extension', extTracked: 'Tracked extension' };
const nameOf = (b) => NAMES[b];
const clone = (o) => structuredClone(o);
const tables = () => ({ kinds: clone(KINDS), rules: clone(RULES) });

// J04a: a new player's loadout (Hare, Beetle, Lynx, Jackal); J04b: Hare, Jackal, Bison, Rhino, Scorpion.
const J04A = ['buggy', 'mortar', 'lynx', 'light'];
const J04B = ['buggy', 'light', 'heavy', 'breaker', 'artillery'];

test('level: every unit has light, medium or heavy as in the wiki table, apart from the armour class; the Mule none', () => {
  const want = { buggy: 'light', mortar: 'light', lynx: 'medium', light: 'medium', heavy: 'heavy', artillery: 'heavy', howitzer: 'medium', breaker: 'heavy', airdefence: 'medium', atgm: 'medium', uav: 'medium', laser: 'light', bomber: 'medium', radar: 'medium', raider: 'light', picket: 'light', superheavy: 'heavy' }; // the Mantis (#246): 150K since #379, medium by price; the Viper (#262): medium, the builder's choice
  for (const kind of UNIT_KINDS) {
    if (kind === 'salvage') { assert.equal(KINDS[kind].level, undefined, 'the Mule has no level'); assert.equal(levelOf(kind), null); continue; }
    assert.ok(LEVELS.includes(KINDS[kind].level), `${kind}: a level`);
    assert.equal(KINDS[kind].level, want[kind], `${kind}: the wiki table`);
    assert.equal(levelOf(kind), want[kind]);
  }
  assert.equal(KINDS.artillery.armour, 'light', 'the Scorpion: light armour, a heavy unit');
  // The level follows the price (light up to 80K, medium up to 200K, heavy from 220K: the Bison since #170).
  for (const kind of UNIT_KINDS.filter((k) => KINDS[k].level)) {
    const c = RULES.cost[kind], l = KINDS[kind].level;
    assert.ok(l === 'light' ? c <= 80000 : l === 'medium' ? c > 80000 && c <= 200000 : c >= 220000, `${kind}: ${c} fits ${l}`);
  }
});

test('normalLoadout: each kind once, no Mule, no empty place, no unknown kind, at most 6, frozen; null stays null', () => {
  assert.equal(normalLoadout(null), null);
  assert.equal(normalLoadout(undefined), null);
  const l = normalLoadout(['buggy', null, 'salvage', 'rhino', 'buggy', 'lynx']);
  assert.deepEqual(l, ['buggy', 'lynx']);
  assert.ok(Object.isFrozen(l));
  assert.deepEqual(normalLoadout([]), []);
  assert.equal(normalLoadout(UNIT_KINDS).length, Math.min(LOADOUT_MAX, UNIT_KINDS.length - 1));
  assert.throws(() => normalLoadout('buggy'));
});

test('allows: everything without a loadout; the Mule always; else only the kinds in it', () => {
  for (const k of UNIT_KINDS) assert.ok(allows(null, k));
  const l = normalLoadout(['buggy']);
  assert.ok(allows(l, 'buggy'));
  assert.ok(allows(l, 'salvage'));
  assert.ok(!allows(l, 'heavy'));
  assert.ok(allows([], 'salvage'));
  assert.ok(!allows([], 'buggy'));
});

test('the real tables (#295): J04a needs the wheeled and the tracked extension, first unit the Hare with the wheeled extension', () => {
  const a = loadoutSummary(normalLoadout(J04A));
  assert.deepEqual(a.needs, [{ building: 'extWheeled', level: 1 }, { building: 'extTracked', level: 1 }]);
  assert.equal(needsLine(a.needs, nameOf), 'Wheeled extension and Tracked extension');
  assert.deepEqual(a.first, { kind: 'buggy', cost: RULES.cost.buggy + RULES.structure.extWheeled.cost, building: 'extWheeled', level: 1 });
  assert.equal(a.mark, 2 * RULES.startMoney);
  const b = loadoutSummary(normalLoadout(J04B));
  assert.equal(needsLine(b.needs, nameOf), 'Wheeled extension and Tracked extension', 'no levels: the Rhino needs only the tracked one');
  const w = loadoutSummary(normalLoadout(['buggy', 'mortar']));
  assert.equal(needsLine(w.needs, nameOf), 'Wheeled extension');
  const h = loadoutSummary(normalLoadout(['heavy', 'breaker']));
  assert.deepEqual(h.first, { kind: 'heavy', cost: RULES.cost.heavy + RULES.structure.extTracked.cost, building: 'extTracked', level: 1 });
  assert.equal(needsLine([], nameOf), '');
});

test('the real tables of this tree: every first-unit cost is the unit plus its building, as the formula says', () => {
  for (const kind of UNIT_KINDS.filter((k) => KINDS[k].level)) {
    const k = KINDS[kind];
    assert.equal(firstUnitOf([kind]).cost, RULES.cost[kind] + buildingCost(k.buyAt), kind);
    assert.equal(buildingCost(k.buyAt), k.buyAt === 'hq' ? 0 : RULES.structure[k.buyAt].cost, kind);
  }
});

test('the first-unit cost follows RULES: a dearer wheeled extension or Hare changes it, a cheaper Lynx path takes over', () => {
  const opts = tables();
  const l = normalLoadout(J04A, opts.kinds);
  opts.rules.structure.extWheeled.cost = 150000;
  assert.equal(firstUnitOf(l, opts).cost, opts.rules.cost.buggy + 150000);
  opts.rules.structure.extTracked.cost = 10000;
  assert.deepEqual(firstUnitOf(l, opts), { kind: 'lynx', cost: opts.rules.cost.lynx + 10000, building: 'extTracked', level: 1 });
  assert.equal(buildingCost('hq', 1, opts.rules), 0, 'the HQ stands from the start');
  assert.equal(firstUnitOf([], opts), null);
  // An unknown kind, or one without a price, gives null: no throw, no NaN.
  assert.equal(firstCostOf('rhino'), null);
  assert.equal(firstCostOf('toString'), null);
  const noPrice = tables();
  delete noPrice.rules.cost.buggy;
  assert.equal(firstCostOf('buggy', noPrice), null);
  assert.equal(firstUnitOf(['buggy', 'mortar'], noPrice).kind, 'mortar');
  assert.equal(firstCostOf('artillery'), RULES.cost.artillery + RULES.structure.extWheeled.cost, 'no level 2 or rack any more');
});

test('the mark: twice the start money, from RULES, else from the named constant', () => {
  assert.equal(BASE_START_MONEY, 150000);
  assert.equal(markOf(RULES), 2 * RULES.startMoney);
  const { rules } = tables();
  rules.startMoney = 200000;
  assert.equal(markOf(rules), 400000, 'read from RULES');
  delete rules.startMoney;
  assert.equal(markOf(rules), 2 * BASE_START_MONEY);
});

test('botLoadout: at most 6, heavies by rank, always a cannon unit, pure and seeded', () => {
  const all = UNIT_KINDS;
  // Never empty, never null: only the Mule (or nothing) owned gives the cheapest light or medium cannon unit by first-unit cost.
  const cannons = UNIT_KINDS.filter((k) => KINDS[k].gun === 'cannon' && KINDS[k].level && KINDS[k].level !== 'heavy');
  const cheapest = Math.min(...cannons.map((k) => firstCostOf(k)));
  for (const units of [[], ['salvage'], null, ['rhino']]) {
    const l = botLoadout(5, units);
    assert.equal(l.length, 1, JSON.stringify(units));
    assert.ok(cannons.includes(l[0]) && firstCostOf(l[0]) === cheapest, `${JSON.stringify(units)}: ${l}`);
  }
  assert.deepEqual(botLoadout(1, ['artillery']), ['artillery'], 'only the Scorpion at rank 1: it comes along anyway');
  assert.deepEqual(botLoadout(1, ['artillery', 'breaker', 'heavy']), ['breaker'], 'only heavies above the cap: one cannon unit comes along');
  for (let rank = 1; rank <= 15; rank++) {
    for (let seed = 0; seed < 30; seed++) {
      const l = botLoadout(rank, all, { seed });
      assert.ok(l.length >= 1 && l.length <= LOADOUT_MAX);
      assert.ok(!l.includes('salvage'));
      assert.ok(l.filter((k) => KINDS[k].level === 'heavy').length <= botHeavyMax(rank), `rank ${rank} seed ${seed}: ${l}`);
      assert.ok(l.some((k) => KINDS[k].gun === 'cannon'), `rank ${rank} seed ${seed}: a cannon unit`);
      assert.deepEqual(botLoadout(rank, all, { seed }), l, 'the same in, the same out');
    }
  }
  assert.deepEqual(botLoadout(1, J04A), ['lynx', 'buggy', 'mortar', 'light'], 'a new player\'s four, the Lynx first');
  assert.deepEqual(botLoadout(1, ['buggy', 'mortar']), ['buggy', 'mortar'], 'no cannon unit owned: what it has');
  assert.deepEqual(botLoadout(1, ['heavy', 'buggy']), ['heavy', 'buggy'], 'the only cannon unit is heavy: it comes along anyway');
  assert.equal(botHeavyMax(1), 0);
  assert.deepEqual([3, 4, 7, 8, 11, 12, 15].map(botHeavyMax), [0, 1, 1, 2, 2, 3, 3]);
  // The seeds give mixed loadouts.
  const seen = new Set();
  for (let seed = 0; seed < 20; seed++) seen.add(botLoadout(8, all, { seed }).join());
  assert.ok(seen.size >= 5, `${seen.size} different loadouts`);
});

// ---------------------------------------------------------------------------
// The match (src/sim/match.js): a loadout per side, fixed at the start; orderBuy refuses a unit outside it.

import { createMatch, orderBuy } from '../src/sim/match.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveTankWorks, giveWorkshop } from './helpers/workshop.js';

const fixture = fixtureLevel();
const duelOn = (opts = {}) => createMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed: 3, ...opts });

test('createMatch: a loadout per side, normalised and frozen; none (or one side none) allows everything', () => {
  const plain = duelOn();
  assert.deepEqual(plain.loadouts, [null, null]);
  const m = duelOn({ loadouts: [['buggy', null, 'salvage', 'lynx'], null] });
  assert.deepEqual(m.loadouts, [['buggy', 'lynx'], null]);
  assert.ok(Object.isFrozen(m.loadouts) && Object.isFrozen(m.loadouts[0]));
  assert.throws(() => { m.loadouts[0].push('heavy'); }, 'fixed at the start');
});

test('orderBuy: a unit outside the loadout is refused with reason \'loadout\' (also a hand-made buy message), the Mule always allowed', () => {
  const m = duelOn({ loadouts: [['buggy', 'lynx'], ['heavy']] });
  m.money = [5e6, 5e6];
  // A hand-made message, as a modified page could send it: the protocol takes it, the match refuses it.
  const msg = parseClientMessage(JSON.stringify({ type: 'buy', kind: 'light' }));
  assert.deepEqual(msg, { type: 'buy', kind: 'light' });
  const money = m.money[0];
  assert.deepEqual(orderBuy(m, 0, msg.kind), { ok: false, reason: 'loadout' });
  assert.equal(m.money[0], money, 'nothing paid');
  assert.equal(m.stats[0].bought, 0, 'nothing bought');
  assert.deepEqual(orderBuy(m, 0, 'heavy'), { ok: false, reason: 'loadout' }, 'before \'locked\': no building for it either');
  assert.deepEqual(orderBuy(m, 0, 'artillery'), { ok: false, reason: 'loadout' });
  assert.deepEqual(orderBuy(m, 1, 'light'), { ok: false, reason: 'loadout' });
  assert.deepEqual(orderBuy(m, 0, 'nonsense'), { ok: false, reason: 'kind' }, 'an unknown kind stays \'kind\'');
  // In the loadout, and the Mule: never 'loadout'. Whether they are bought then depends on the buildings standing (main: the HQ does
  // from the start; base building: nothing stands yet, so 'locked'), as without a loadout.
  for (const [side, kind] of [[0, 'buggy'], [0, 'lynx'], [0, 'salvage'], [1, 'heavy'], [1, 'salvage']]) {
    const plain = duelOn();
    plain.money = [5e6, 5e6];
    assert.deepEqual(orderBuy(duelOn({ loadouts: [['buggy', 'lynx'], ['heavy']] }), side, kind).reason, orderBuy(plain, side, kind).reason, `${kind}: as without a loadout`);
  }
  assert.deepEqual(orderBuy(m, 0, 'buggy'), { ok: false, reason: 'locked' }, 'in the loadout, no wheeled extension: \'locked\'');
  giveWorkshop(m, 0);
  assert.ok(orderBuy(m, 0, 'buggy').ok, 'in the loadout');
  assert.deepEqual(orderBuy(m, 1, 'heavy'), { ok: false, reason: 'locked' }, 'in the loadout, no tracked extension: \'locked\'');
  giveTankWorks(m, 1);
  assert.ok(orderBuy(m, 1, 'heavy').ok);
});

test('orderBuy without a loadout: no unit is ever refused for a loadout', () => {
  const m = duelOn();
  m.money = [5e6, 5e6];
  for (const k of UNIT_KINDS) assert.notEqual(orderBuy(m, 0, k).reason, 'loadout', k);
  const n = duelOn();
  n.money = [5e6, 5e6];
  giveWorkshop(n, 0); giveTankWorks(n, 0);
  for (const k of ['light', 'buggy', 'mortar', 'lynx', 'heavy']) assert.ok(orderBuy(n, 0, k).ok, k);
});
