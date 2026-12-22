// Issue #366, "buildings that pay for themselves, and a fair start": the rules behind values of RULES, off by default.
//   build.firstExtension  0 a side buys its first HQ extension; 1 the first one is free; 2 it stands at 0:00; 3 both stand at 0:00
//   build.firstAfter      with a free first extension: the match second at which it starts by itself when the side chose none (0: never)
//   build.otherAfter      the match second at which the other extension comes by itself, free (0: never)
//   build.nextExtensionCost  the price of an extension next to a standing one, whichever kind (0: its own price)
//   build.startPlant      1: a Plant stands right behind each HQ from 0:00
//   structure.plant.income   money a second a finished Plant makes
//   plantCap              Plants a side may have standing (0: as many as it likes)
// With the defaults everything is as it was: the first test here, and tests/kinds_determinism.test.js (the recorded match).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { EXTENSIONS, canPlace, capOf, damageStructure, extensionSpot, hqOf, isExtension, orderBuild, placeTerms, structureMaxHp } from '../src/sim/structures.js';
import { STEPS_PER_SECOND, incomeAt } from '../src/sim/money.js';
import { mainExtension } from '../src/sim/loadout.js';
import { pickSite } from '../src/sim/bot_build.js';
import { decodeStructure, encodeFull } from '../src/net/protocol.js';
import { validateDiff } from '../src/sim/rules_diff.js';

const level = await loadLevelFromDisk(new URL('..', import.meta.url).pathname, 'valley_02');
const W = RULES.structure.extWheeled, T = RULES.structure.extTracked;

/** Runs `fn` with `values` {dotted path: number} in RULES, and puts back what was there. */
function withRules(values, fn) {
  const spots = Object.entries(values).map(([where, v]) => { const at = where.split('.'), leaf = at.pop(), o = at.reduce((r, k) => r[k], RULES); return { o, leaf, was: o[leaf], v }; });
  for (const s of spots) { assert.equal(typeof s.was, 'number', `${s.leaf} is a rule`); s.o[s.leaf] = s.v; }
  try { return fn(); } finally { for (const s of spots) s.o[s.leaf] = s.was; }
}
const duel = (loadouts = null) => createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 7, loadouts });
const steps = (m, seconds) => { for (let i = 0; i < Math.round(seconds / SIM_DT); i++) stepMatch(m); return drainEvents(m); };
const place = (m, side, kind) => { const at = isExtension(kind) ? extensionSpot(hqOf(m, side), kind) : pickSite(m, side, kind, 'behind'); return orderBuild(m, side, kind, at.x, at.z, at.dir); };
const mine = (m, side, kind = null) => m.structures.filter((s) => s.side === side && !s.ruin && (kind ? s.kind === kind : isExtension(s.kind)));
const fell = (m, s) => damageStructure(m, s, s.hp, null);

test('with the defaults nothing is free, starts by itself or pays: the rules as they were', () => {
  assert.deepEqual([RULES.build.firstExtension, RULES.build.firstAfter, RULES.build.otherAfter, RULES.build.nextExtensionCost, RULES.build.startPlant, RULES.structure.plant.income, RULES.plantCap], [0, 0, 0, 0, 0, 0, 0]);
  const m = duel();
  for (const kind of EXTENSIONS) assert.deepEqual(placeTerms(m, 0, kind), { cost: RULES.structure[kind].cost, buildTime: RULES.structure[kind].buildTime });
  assert.equal(place(m, 0, 'extWheeled').ok, true);
  assert.equal(m.money[0], RULES.startMoney - W.cost);
  assert.equal(placeTerms(m, 0, 'extTracked').cost, T.cost);
  assert.equal(place(m, 0, 'plant').ok, true);
  steps(m, 30);
  assert.equal(mine(m, 1).length, 0, 'the other side gets none by itself');
  assert.deepEqual(m.rate, [incomeAt(m.time), incomeAt(m.time)], 'a finished Plant pays nothing');
  assert.equal(capOf('plant'), Infinity);
});

test('a free first extension: whichever kind the side takes, then the other one costs the price of a second', () => {
  withRules({ 'build.firstExtension': 1, 'build.nextExtensionCost': 200000 }, () => {
    for (const [first, other] of [EXTENSIONS, [...EXTENSIONS].reverse()]) {
      const m = duel();
      for (const kind of EXTENSIONS) assert.deepEqual(placeTerms(m, 0, kind), { cost: 0, buildTime: RULES.structure[kind].buildTime }, `${kind} is free at 0:00`);
      m.money[0] = 0;
      assert.equal(place(m, 0, first).ok, true, 'without a coin');
      assert.deepEqual([m.money[0], m.stats[0].buildSpent], [0, 0]);
      assert.equal(placeTerms(m, 0, other).cost, 200000, 'also while the first still rises');
      assert.equal(place(m, 0, other).reason, 'money');
      m.money[0] = 200000;
      assert.equal(place(m, 0, other).ok, true);
      assert.equal(m.money[0], 0);
      assert.equal(placeTerms(m, 1, first).cost, 0, 'the other side still has its own');
      assert.equal(placeTerms(m, 0, 'plant').cost, RULES.structure.plant.cost, 'only extensions');
    }
  });
  withRules({ 'build.firstExtension': 1 }, () => {
    const m = duel();
    place(m, 0, 'extWheeled');
    assert.equal(placeTerms(m, 0, 'extTracked').cost, T.cost, 'no price of a second: its own');
  });
});

test('the page works out the same price from the buildings it is sent, rising ones included', () => {
  withRules({ 'build.firstExtension': 1, 'build.nextExtensionCost': 200000 }, () => {
    const m = duel(), same = (what) => {
      const known = { structures: encodeFull(m, 0).structures.map(decodeStructure) };
      for (const kind of EXTENSIONS) assert.deepEqual(placeTerms(known, 0, kind), placeTerms(m, 0, kind), `${what}: ${kind}`);
    };
    same('at 0:00');
    place(m, 0, 'extTracked'); same('one rises');
    steps(m, T.buildTime + 1); same('it stands');
  });
});

test('the extension most of a loadout needs; as many of both: the one its first unit needs; no loadout: the wheeled one', () => {
  assert.equal(mainExtension(null), 'extWheeled');
  assert.equal(mainExtension(['lynx', 'laser', 'buggy']), 'extTracked');
  assert.equal(mainExtension(['buggy', 'mortar', 'light', 'lynx', 'laser']), 'extWheeled');
  assert.equal(mainExtension(['lynx', 'buggy']), 'extTracked');
  assert.equal(mainExtension(['buggy', 'lynx']), 'extWheeled');
  assert.equal(mainExtension([]), 'extWheeled', 'an empty one');
});

test('a side that chose none gets one by itself after build.firstAfter seconds; one that chose keeps its choice', () => {
  withRules({ 'build.firstExtension': 1, 'build.firstAfter': 5 }, () => {
    const m = duel([['lynx', 'laser', 'buggy'], ['buggy', 'light', 'lynx']]);
    steps(m, 2);
    place(m, 1, 'extTracked'); // not what most of its loadout needs: its own choice
    steps(m, 2.5);
    assert.equal(mine(m, 0).length, 0, 'not before its time');
    const events = steps(m, 1);
    assert.deepEqual(mine(m, 0).map((s) => s.kind), ['extTracked'], 'what most of the loadout needs');
    assert.ok(events.some((e) => e.type === 'placed' && e.side === 0), 'the page is told as of any building');
    assert.equal(m.money[0] >= RULES.startMoney, true, 'free');
    steps(m, 20);
    assert.deepEqual([mine(m, 0).length, mine(m, 1).length], [1, 1], 'once, and none for the side that chose');
  });
  withRules({ 'build.firstAfter': 5 }, () => { const m = duel(); steps(m, 8); assert.equal(mine(m, 0).length, 0, 'nothing by itself while it is not free'); });
});

test('standing from 0:00: finished, whole, with power, and it sells at once', () => {
  withRules({ 'build.firstExtension': 2, 'build.nextExtensionCost': 200000 }, () => {
    const m = duel([['lynx', 'laser', 'buggy'], null]);
    assert.deepEqual([0, 1].map((side) => mine(m, side).map((s) => [s.kind, s.built, s.hp === structureMaxHp(s), s.powered])), [[['extTracked', 1, true, true]], [['extWheeled', 1, true, true]]]);
    assert.deepEqual([m.money[0], m.stats[0].buildSpent, m.stats[0].builtBy], [RULES.startMoney, 0, {}], 'nothing bought');
    assert.equal(orderBuy(m, 0, 'lynx').ok, true);
    assert.equal(placeTerms(m, 0, 'extWheeled').cost, 200000);
  });
  withRules({ 'build.firstExtension': 2 }, () => {
    const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 7 });
    assert.equal(m.structures.length, 0, 'the sandbox places its own');
  });
});

test('both standing from 0:00: only those that make something of the loadout, and nothing paid', () => {
  withRules({ 'build.firstExtension': 3 }, () => {
    const m = duel([null, ['buggy', 'light']]);
    assert.deepEqual([0, 1].map((side) => mine(m, side).map((s) => [s.kind, s.built, s.powered])), [[['extWheeled', 1, true], ['extTracked', 1, true]], [['extWheeled', 1, true]]]);
    assert.deepEqual(m.money, [RULES.startMoney, RULES.startMoney]);
  });
});

test('the other extension by itself, free, after build.otherAfter seconds: once, and not one that makes nothing of the loadout', () => {
  withRules({ 'build.firstExtension': 2, 'build.otherAfter': 10, 'build.nextExtensionCost': 200000 }, () => {
    const m = duel([['lynx', 'laser', 'buggy'], ['buggy', 'light']]);
    m.money = [0, 0];
    steps(m, 9.5);
    assert.deepEqual([0, 1].map((side) => mine(m, side).map((s) => s.kind)), [['extTracked'], ['extWheeled']]);
    const money = m.money[0];
    steps(m, 1);
    assert.deepEqual([0, 1].map((side) => mine(m, side).map((s) => s.kind)), [['extTracked', 'extWheeled'], ['extWheeled']]);
    assert.ok(m.money[0] > money, 'free');
    steps(m, W.buildTime + 11);
    assert.equal(mine(m, 0).length, 2, 'once');
  });
});

test('a Plant that pays: from the step it is finished until it falls, for its own side, in whole money and in the rate the page is sent', () => {
  withRules({ 'structure.plant.income': 1000 }, () => {
    const m = duel();
    assert.equal(place(m, 0, 'plant').ok, true);
    steps(m, RULES.structure.plant.buildTime - 1);
    assert.deepEqual(m.rate, [incomeAt(m.time), incomeAt(m.time)], 'not while it rises');
    steps(m, 1.2);
    assert.deepEqual(m.rate, [incomeAt(m.time) + 1000, incomeAt(m.time)]);
    m.money = [0, 0]; m.moneyCarry = [0, 0];
    let own = 0;
    for (let i = 0; i < 10 * STEPS_PER_SECOND; i++) { stepMatch(m); own += incomeAt(m.time); assert.ok(m.money.every(Number.isInteger)); }
    assert.deepEqual(m.money, [Math.floor((own + 10 * STEPS_PER_SECOND * 1000) / STEPS_PER_SECOND), Math.floor(own / STEPS_PER_SECOND)]);
    assert.deepEqual(encodeFull(m, 0).rate, [m.rate[0], null], 'a player is sent only its own rate');
    fell(m, mine(m, 0, 'plant')[0]);
    steps(m, 1);
    assert.deepEqual(m.rate, [incomeAt(m.time), incomeAt(m.time)], 'nothing once it fell');
    m.money[0] = 1e6;
    for (let i = 0; i < 2; i++) assert.equal(place(m, 0, 'plant').ok, true);
    steps(m, RULES.structure.plant.buildTime + 0.5);
    assert.equal(m.rate[0], incomeAt(m.time) + 2000, 'two pay twice');
  });
});

test('a Plant that stands from 0:00: right behind the HQ on ground a player may build on, the same for both sides; it earns at once, and a new one has its price', () => {
  const off = (m, side, s) => { const hq = hqOf(m, side), c = Math.cos(hq.heading), n = Math.sin(hq.heading); return Math.max(Math.abs(s.x - hq.x + 24 * c), Math.abs(s.z - hq.z + 24 * n)); };
  withRules({ 'build.startPlant': 1, 'structure.plant.income': 1000, plantCap: 1 }, () => {
    const m = duel();
    const plants = [0, 1].map((side) => mine(m, side, 'plant'));
    assert.deepEqual(plants.map((l) => l.map((s) => [s.built, s.hp])), [[[1, RULES.structure.plant.hp]], [[1, RULES.structure.plant.hp]]]);
    for (const side of [0, 1]) assert.ok(off(m, side, plants[side][0]) <= 1 + 1e-9, `side ${side}: 24 m behind its HQ, on whole squares`);
    assert.deepEqual([m.money[0], m.stats[0].buildSpent, m.stats[0].builtBy], [RULES.startMoney, 0, {}], 'nothing bought');
    assert.equal(mine(m, 0).length, 0, 'the extensions are a rule of their own');
    steps(m, 1);
    assert.deepEqual(m.rate, [incomeAt(m.time) + 1000, incomeAt(m.time) + 1000]);
    assert.equal(place(m, 0, 'plant').reason, 'cap');
    fell(m, plants[0][0]);
    const before = m.money[0];
    assert.equal(place(m, 0, 'plant').ok, true);
    assert.equal(m.money[0], before - RULES.structure.plant.cost);
  });
  const m = duel();
  for (const side of [0, 1]) { const hq = hqOf(m, side); assert.equal(canPlace(m, side, 'plant', hq.x - 24 * Math.cos(hq.heading), hq.z - 24 * Math.sin(hq.heading), hq.dir).ok, true, `side ${side}`); }
});

test('plantCap: so many Plants standing or rising at a time; a fallen one makes room', () => {
  withRules({ plantCap: 1 }, () => {
    const m = duel();
    m.money = [1e6, 1e6];
    assert.equal(capOf('plant'), 1);
    assert.equal(place(m, 0, 'plant').ok, true);
    assert.equal(place(m, 0, 'plant').reason, 'cap');
    assert.equal(place(m, 1, 'plant').ok, true);
    fell(m, mine(m, 0, 'plant')[0]);
    assert.equal(place(m, 0, 'plant').ok, true);
  });
});

test('the whole plan the way /admin publishes it: the values pass, both sides have both extensions and a Plant at 0:00 and only their own player is told, a turret works by itself', () => {
  const diff = { startMoney: 100000, build: { firstExtension: 3, startPlant: 1 }, power: { use: 0 }, structure: { plant: { income: 1000, hp: 1000, cost: 50000 } }, plantCap: 1 };
  assert.deepEqual(validateDiff(diff, structuredClone(RULES)), { diff });
  withRules({ startMoney: 100000, 'build.firstExtension': 3, 'build.startPlant': 1, 'power.use': 0, 'structure.plant.income': 1000, 'structure.plant.hp': 1000, 'structure.plant.cost': 50000, plantCap: 1 }, () => {
    const m = duel(), standing = [...EXTENSIONS, 'plant'];
    for (const side of [0, 1]) assert.deepEqual(m.structures.filter((s) => s.side === side && s.kind !== 'hq').map((s) => [s.kind, s.built]), standing.map((k) => [k, 1]));
    assert.equal(mine(m, 0, 'plant')[0].hp, 1000);
    assert.deepEqual(m.money, [100000, 100000]);
    const sent = encodeFull(m, 0).structures.map(decodeStructure).filter((s) => s.kind !== 'hq');
    assert.deepEqual(sent.map((s) => [s.side, s.kind]), standing.map((k) => [0, k]), 'nothing of the enemy\'s from the fog');
    assert.equal(orderBuy(m, 0, 'light').ok, true, 'a unit from the first money');
    m.money[0] = RULES.cost.lynx + RULES.structure.gunTurret.cost;
    assert.equal(orderBuy(m, 0, 'lynx').ok, true, 'from both at once');
    assert.equal(place(m, 0, 'gunTurret').ok, true);
    steps(m, RULES.structure.gunTurret.buildTime + 1);
    const [turret] = mine(m, 0, 'gunTurret');
    assert.deepEqual([turret.built, turret.powered], [1, true]);
    fell(m, mine(m, 0, 'plant')[0]);
    steps(m, 1);
    assert.ok(turret.powered && mine(m, 0).every((s) => s.powered), 'nothing stops without the Plant either');
    m.money[0] = 50000;
    assert.equal(place(m, 0, 'plant').ok, true, 'a new one at half the price of today');
  });
});
