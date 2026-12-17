// The loadout in the battle (issue #271, src/sim/loadout.js): the level per unit, what a loadout needs and what its first unit costs
// (today's main, base building #224's tables, and #249's level 2 of the Tank Works), the mark, and the computer opponent's loadout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, UNIT_KINDS, LEVELS, levelOf } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import {
  LOADOUT_MAX, BASE_START_MONEY, allows, botHeavyMax, botLoadout, buildingCost, firstUnitOf, loadoutSummary, markOf, needsLine, needsOf, normalLoadout,
} from '../src/sim/loadout.js';

const NAMES = { workshop: 'Workshop', tankWorks: 'Tank Works' };
const nameOf = (b) => NAMES[b];
const clone = (o) => structuredClone(o);

// J04a: a new player's loadout (Hare, Beetle, Lynx, Jackal); J04b: Hare, Jackal, Bison, Rhino, Scorpion.
const J04A = ['buggy', 'mortar', 'lynx', 'light'];
const J04B = ['buggy', 'light', 'heavy', 'rhino', 'artillery'];

// Base building's tables (origin/feat/t224-base-building, src/sim/kinds.js buyAt/needLevel and src/sim/rules.js structure, startMoney).
function baseBuilding() {
  const kinds = clone(KINDS), rules = clone(RULES);
  Object.assign(kinds.light, { buyAt: 'workshop', needLevel: 1 });
  Object.assign(kinds.heavy, { buyAt: 'tankWorks', needLevel: 1 });
  Object.assign(kinds.buggy, { buyAt: 'workshop', needLevel: 1 });
  Object.assign(kinds.mortar, { buyAt: 'workshop', needLevel: 1 });
  Object.assign(kinds.lynx, { buyAt: 'tankWorks', needLevel: 1 });
  Object.assign(kinds.artillery, { buyAt: 'workshop', needLevel: 2 });
  rules.structure = { ...rules.structure,
    hq: { hp: 1500, firstCost: 0, firstBuildTime: 8, cost: 150000, buildTime: 20 },
    workshop: { ...rules.structure.workshop, cost: 100000, buildTime: 12, upgradeCost: 200000 },
    tankWorks: { hp: 900, cost: 200000, buildTime: 20 } };
  rules.startMoney = 150000;
  return { kinds, rules };
}
// #249 on top: the Tank Works gets a level 2 that every heavy tracked unit needs, and the Rhino exists (wiki table: 400K, draft).
function withLevel2() {
  const { kinds, rules } = baseBuilding();
  kinds.heavy.needLevel = 2;
  kinds.rhino = { ...kinds.heavy, level: 'heavy', buyAt: 'tankWorks', needLevel: 2 };
  rules.cost = { ...rules.cost, rhino: 400000 };
  rules.structure.tankWorks.upgradeCost = 150000; // a stand-in: #249 sets it
  return { kinds, rules };
}

test('level: every unit has light, medium or heavy as in the wiki table, apart from the armour class; the Mule none', () => {
  const want = { buggy: 'light', mortar: 'light', lynx: 'medium', light: 'medium', heavy: 'heavy', artillery: 'heavy' };
  for (const kind of UNIT_KINDS) {
    if (kind === 'salvage') { assert.equal(KINDS[kind].level, undefined, 'the Mule has no level'); assert.equal(levelOf(kind), null); continue; }
    assert.ok(LEVELS.includes(KINDS[kind].level), `${kind}: a level`);
    assert.equal(KINDS[kind].level, want[kind], `${kind}: the wiki table`);
    assert.equal(levelOf(kind), want[kind]);
  }
  assert.equal(KINDS.artillery.armour, 'light', 'the Scorpion: light armour, a heavy unit');
  // The level follows the price (light up to 80K, medium up to 200K, heavy from 250K).
  for (const kind of UNIT_KINDS.filter((k) => KINDS[k].level)) {
    const c = RULES.cost[kind], l = KINDS[kind].level;
    assert.ok(l === 'light' ? c <= 80000 : l === 'medium' ? c > 80000 && c <= 200000 : c >= 250000, `${kind}: ${c} fits ${l}`);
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

test('today\'s main: the HQ makes the Hare, Beetle, Lynx and Jackal (nothing needed), the Workshop the Bison and at level 2 the Scorpion', () => {
  const a = loadoutSummary(normalLoadout(J04A));
  assert.deepEqual(a.needs, []);
  assert.deepEqual(a.first, { kind: 'buggy', cost: RULES.cost.buggy, building: 'hq', level: 1 });
  const b = loadoutSummary(normalLoadout(['heavy', 'artillery']));
  assert.deepEqual(b.needs, [{ building: 'workshop', level: 2 }]);
  assert.equal(needsLine(b.needs, nameOf), 'Workshop level 2');
  assert.deepEqual(b.first, { kind: 'heavy', cost: RULES.cost.heavy + RULES.structure.workshop.cost, building: 'workshop', level: 1 });
  const s = firstUnitOf(normalLoadout(['artillery']));
  assert.equal(s.cost, RULES.cost.artillery + RULES.structure.workshop.cost + RULES.structure.workshop.upgradeCost, 'level 2 included');
});

test('base building (#224): J04a needs the Workshop and the Tank Works, first unit 160K building included (Hare 60K + Workshop 100K)', () => {
  const opts = baseBuilding();
  const a = loadoutSummary(normalLoadout(J04A, opts.kinds), opts);
  assert.equal(needsLine(a.needs, nameOf), 'Workshop and Tank Works');
  assert.deepEqual(a.first, { kind: 'buggy', cost: 160000, building: 'workshop', level: 1 });
  assert.equal(a.mark, 300000);
  assert.equal(a.marked, false);
  // J04b without #249: the Rhino does not exist and the Bison keeps needLevel 1, so the Tank Works is needed at level 1.
  const b = loadoutSummary(normalLoadout(J04B, opts.kinds), opts);
  assert.equal(needsLine(b.needs, nameOf), 'Workshop level 2 and Tank Works');
  assert.equal(b.first.cost, 160000);
});

test('with #249 (Tank Works level 2, the Rhino): J04b needs Workshop level 2 and Tank Works level 2, first unit 160K', () => {
  const opts = withLevel2();
  const b = loadoutSummary(normalLoadout(J04B, opts.kinds), opts);
  assert.equal(needsLine(b.needs, nameOf), 'Workshop level 2 and Tank Works level 2');
  assert.deepEqual(b.first, { kind: 'buggy', cost: 160000, building: 'workshop', level: 1 });
  // Only heavy units: the first is the Bison with the Tank Works and its level 2, marked.
  const h = loadoutSummary(normalLoadout(['heavy', 'rhino', 'artillery'], opts.kinds), opts);
  assert.deepEqual(h.first, { kind: 'heavy', cost: 250000 + 200000 + 150000, building: 'tankWorks', level: 2 });
  assert.equal(h.marked, true);
});

test('the first-unit cost follows RULES: a dearer Workshop or Hare changes it, a cheaper Lynx path takes over', () => {
  const opts = baseBuilding();
  const l = normalLoadout(J04A, opts.kinds);
  opts.rules.structure.workshop.cost = 150000;
  assert.equal(firstUnitOf(l, opts).cost, 210000);
  opts.rules.structure.tankWorks.cost = 50000; // Lynx 90K + Tank Works 50K
  assert.deepEqual(firstUnitOf(l, opts), { kind: 'lynx', cost: 140000, building: 'tankWorks', level: 1 });
  const main = clone(RULES);
  main.cost.buggy = 70000;
  assert.equal(firstUnitOf(normalLoadout(J04A), { rules: main }).cost, 70000);
  assert.equal(buildingCost('hq', 1, main), 0, 'main has no HQ entry');
  assert.equal(firstUnitOf([], opts), null);
});

test('the mark: twice base building\'s start money, from RULES once base building is in it, else the named constant', () => {
  assert.equal(BASE_START_MONEY, 150000);
  assert.equal(markOf(RULES), RULES.structure.tankWorks ? 2 * RULES.startMoney : 300000);
  const { rules } = baseBuilding();
  assert.equal(markOf(rules), 300000);
  rules.startMoney = 200000;
  assert.equal(markOf(rules), 400000, 'read from RULES with base building');
  const main = clone(RULES);
  delete main.structure.tankWorks;
  main.startMoney = 999000;
  assert.equal(markOf(main), 300000, 'main: not its own start money');
});

test('when base building is on main, the real tables give J04a\'s 160K (switches on by itself)', { skip: !RULES.structure.tankWorks && 'base building (#224) is not on this branch' }, () => {
  const a = loadoutSummary(normalLoadout(J04A));
  assert.equal(needsLine(a.needs, nameOf), 'Workshop and Tank Works');
  assert.equal(a.first.cost, RULES.cost.buggy + RULES.structure.workshop.cost);
  assert.equal(a.first.cost, 160000);
});

test('botLoadout: at most 6, heavies by rank, always a cannon unit it can buy without level 2, pure and seeded', () => {
  const all = UNIT_KINDS;
  assert.equal(botLoadout(5, []), null);
  assert.equal(botLoadout(5, ['salvage']), null);
  for (let rank = 1; rank <= 10; rank++) {
    for (let seed = 0; seed < 30; seed++) {
      const l = botLoadout(rank, all, { seed });
      assert.ok(l.length >= 1 && l.length <= LOADOUT_MAX);
      assert.ok(!l.includes('salvage'));
      assert.ok(l.filter((k) => KINDS[k].level === 'heavy').length <= botHeavyMax(rank), `rank ${rank} seed ${seed}: ${l}`);
      assert.ok(l.some((k) => KINDS[k].gun === 'cannon' && KINDS[k].needLevel < 2), `rank ${rank} seed ${seed}: a cannon unit`);
      assert.deepEqual(botLoadout(rank, all, { seed }), l, 'the same in, the same out');
    }
  }
  assert.deepEqual(botLoadout(1, J04A), ['lynx', 'buggy', 'mortar', 'light'], 'a new player\'s four, the Lynx first');
  assert.deepEqual(botLoadout(1, ['buggy', 'mortar']), ['buggy', 'mortar'], 'no cannon unit owned: what it has');
  assert.deepEqual(botLoadout(1, ['heavy', 'buggy']), ['heavy', 'buggy'], 'the only cannon unit is heavy: it comes along anyway');
  assert.equal(botHeavyMax(1), 0);
  assert.equal(botHeavyMax(10), 3);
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
import { giveWorkshop } from './helpers/workshop.js';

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
  assert.deepEqual(orderBuy(m, 0, 'heavy'), { ok: false, reason: 'loadout' }, 'before \'locked\': no Workshop either');
  assert.deepEqual(orderBuy(m, 0, 'artillery'), { ok: false, reason: 'loadout' });
  assert.ok(orderBuy(m, 0, 'buggy').ok, 'in the loadout');
  assert.ok(orderBuy(m, 0, 'salvage').ok, 'the Mule always');
  assert.deepEqual(orderBuy(m, 0, 'nonsense'), { ok: false, reason: 'kind' }, 'an unknown kind stays \'kind\'');
  // Side 1: only the Bison. Without a Workshop it is 'locked', as before; the Jackal is outside.
  assert.deepEqual(orderBuy(m, 1, 'heavy'), { ok: false, reason: 'locked' });
  assert.deepEqual(orderBuy(m, 1, 'light'), { ok: false, reason: 'loadout' });
  giveWorkshop(m, 1);
  assert.ok(orderBuy(m, 1, 'heavy').ok);
  assert.ok(orderBuy(m, 1, 'salvage').ok);
});

test('orderBuy without a loadout: every unit as before', () => {
  const m = duelOn();
  m.money = [5e6, 5e6];
  for (const k of ['light', 'buggy', 'mortar', 'lynx', 'salvage']) assert.ok(orderBuy(m, 0, k).ok, k);
  assert.deepEqual(orderBuy(m, 0, 'heavy'), { ok: false, reason: 'locked' });
});
