// The computer's base by a given plan (issue #366, createBot's `plan`): what tools/buildings.mjs uses to measure a late start and what a
// building is worth. Without a plan nothing changes (tests/bot_base.test.js, tests/kinds_determinism.test.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { RULES } from '../src/sim/rules.js';
import { plantGoal } from '../src/sim/bot_raid.js';
import { REAL_HQ_POWER, giveBuilding, hqOf } from './helpers/hq.js';
import { extensionSpot, isExtension } from '../src/sim/structures.js';
import { createTank } from '../src/sim/drive.js';

RULES.power.hq = REAL_HQ_POWER;
const level = await loadLevelFromDisk(new URL('..', import.meta.url).pathname, 'valley_02');

/** The first `seconds` of a duel in which the computer of side 0 has `plan` and side 1 only stands there: when side 0 placed and bought what, [[kind, at]]. */
function opening(plan, seconds, loadouts = null) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3, loadouts }), d = createBotDriver(createBot(0, { seed: 3, plan })), out = [];
  drainEvents(m); // what stands from 0:00 was not bought
  while (m.time < seconds && !m.result) {
    d.step(m); stepMatch(m);
    for (const e of drainEvents(m)) if (e.side === 0 && (e.type === 'placed' || e.type === 'queued') && e.kind !== 'hq') out.push([e.kind, m.time]);
  }
  return out;
}
const when = (list, kind) => list.find(([k]) => k === kind)?.[1] ?? null;

test('late: the first extension that many seconds later, the money for it kept back; everything else follows from that', () => {
  const now = opening(null, 60), late = opening({ late: 25 }, 60);
  assert.ok(when(now, 'extWheeled') < 4, `without a plan at once (${when(now, 'extWheeled')})`);
  assert.ok(Math.abs(when(late, 'extWheeled') - when(now, 'extWheeled') - 25) < 1.5, `25 s later (${when(now, 'extWheeled')} and ${when(late, 'extWheeled')})`);
  assert.equal(late[0][0], 'extWheeled', 'nothing before it');
});

test('idle: it does nothing at all until then', () => {
  const list = opening({ idle: 20 }, 40);
  assert.ok(list.length > 0 && list[0][1] >= 20 && list[0][1] < 22, JSON.stringify(list[0]));
});

test('first: the extension it begins with', () => {
  assert.equal(opening({ first: 'extTracked' }, 10)[0][0], 'extTracked');
  assert.equal(opening({ first: 'extWheeled' }, 10)[0][0], 'extWheeled');
});

test('plant and turret: from a match second on whether anything asks for one or not, or never', () => {
  assert.equal(when(opening(null, 100), 'plant'), null, 'without a plan none while nothing needs it');
  const early = when(opening({ plant: 30 }, 80), 'plant');
  assert.ok(early >= 30 && early <= 30 + RULES.structure.plant.cost / RULES.income, `a Plant from 0:30, as soon as its price is there (${early})`);
  assert.equal(opening({ plant: 1, plants: 2 }, 80).filter(([k]) => k === 'plant').length, 2);
  const both = opening({ turret: 40 }, 100);
  assert.ok(when(both, 'gunTurret') > when(both, 'plant') && when(both, 'plant') >= 40, 'a Badger, and before it the Plant it needs');
  const none = opening({ turret: 40, plant: 'never' }, 100);
  assert.ok(when(none, 'plant') === null && when(none, 'gunTurret') === null, 'never a Plant: no turret that needs one either');
});

/** Runs `fn` with `values` in RULES.build, and puts back what was there. */
function withBuild(values, fn) {
  const was = { ...RULES.build };
  Object.assign(RULES.build, values);
  try { return fn(); } finally { Object.assign(RULES.build, was); }
}

test('second: the other extension from a match second on, or never (the rest of the base as ever)', () => {
  const list = opening({ second: 40 }, 80);
  assert.ok(when(list, 'extTracked') >= 40, JSON.stringify(list));
  const one = opening({ second: 'never', turret: 40 }, 120);
  assert.ok(when(one, 'extTracked') === null && when(one, 'gunTurret') > 40, JSON.stringify(one));
});

test('with a free first extension the computer takes it at once and spends its money on units; a dear second one only from 3:00 on', () => {
  withBuild({ firstExtension: 1, nextExtensionCost: 200000 }, () => {
    const list = opening(null, 170);
    assert.ok(when(list, 'extWheeled') < 4);
    assert.equal(when(list, 'extTracked'), null, 'not before the first fight');
    assert.ok(list.filter(([k]) => !isExtension(k)).length >= 6, 'units instead');
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3 }), p = extensionSpot(hqOf(m, 0), 'extWheeled'), d = createBotDriver(createBot(0, { seed: 3 }));
    giveBuilding(m, 0, 'extWheeled', p.x, p.z, p.dir);
    m.time = 181; m.money = [200000, 0];
    while (m.time < 186) { d.step(m); stepMatch(m); }
    assert.ok(m.structures.some((s) => s.side === 0 && s.kind === 'extTracked'), 'from 3:00 on');
  });
  withBuild({ firstExtension: 1 }, () => assert.ok(when(opening(null, 60), 'extTracked') < 30, 'at its own price as today'));
});

test('with one that stands from 0:00 it buys units at once, and that one counts as its first, the tracked one too', () => {
  withBuild({ firstExtension: 2, nextExtensionCost: 200000 }, () => {
    for (const [loadout, given] of [[null, 'extWheeled'], [['lynx', 'heavy', 'light'], 'extTracked']]) {
      const list = opening(null, 40, [loadout, null]);
      assert.ok(list[0][1] < 4 && !isExtension(list[0][0]), `a unit first: ${JSON.stringify(list[0])}`);
      assert.equal(when(list, given), null, 'it does not buy what it has');
    }
  });
});

test('where a Plant pays the computer builds one for its money at once, after its first extension, and units from the rest; a new one when it fell, not with an enemy near its base', () => {
  RULES.structure.plant.income = 1000;
  try {
    const list = opening(null, 150), at = when(list, 'plant');
    assert.ok(when(list, 'extWheeled') < at && at < 15, `the next building after its first extension (${at})`); // one building in ten seconds (bot.js PLACE_RETRY)
    assert.ok(list.filter(([k, t]) => !isExtension(k) && k !== 'plant' && t < 60).length >= 2, `units meanwhile (${JSON.stringify(list.filter(([, t]) => t < 60))})`);
    assert.equal(list.filter(([k]) => k === 'plant').length, 1, 'one is enough');
    withBuild({ firstExtension: 3 }, () => {
      const both = opening(null, 30);
      assert.ok(when(both, 'plant') < 4 && both.filter(([k, t]) => k !== 'plant' && t < 10).length >= 2, `with both extensions there: the Plant and two units (${JSON.stringify(both.slice(0, 4))})`);
    });
    withBuild({ firstExtension: 3, startPlant: 1 }, () => {
      const list = opening(null, 60);
      assert.ok(when(list, 'plant') === null && list[0][1] < 4, `one that stands from 0:00: units only (${JSON.stringify(list.slice(0, 3))})`);
    });
    const none = opening({ plant: 'never' }, 150);
    assert.equal(when(none, 'plant'), null);
    // A side with all it needs and money for a Plant: with a Jackal of the enemy before its HQ it buys none, without it does.
    for (const [raider, wants] of [[false, true], [true, false]]) {
      const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3 }), hq = hqOf(m, 0), d = createBotDriver(createBot(0, { seed: 3 }));
      for (const kind of ['extWheeled', 'extTracked']) { const p = extensionSpot(hq, kind); giveBuilding(m, 0, kind, p.x, p.z, p.dir); }
      m.time = 100; m.money = [RULES.structure.plant.cost, 0];
      if (raider) { const c = Math.cos(hq.heading), s = Math.sin(hq.heading); m.tanks.push(createTank({ id: m.nextId++, side: 1, kind: 'light', x: hq.x + c * 30, z: hq.z + s * 30, heading: 0 })); }
      let placed = false;
      while (m.time < 104) { d.step(m); stepMatch(m); placed ||= drainEvents(m).some((e) => e.type === 'placed' && e.kind === 'plant'); }
      assert.equal(placed, wants, raider ? 'under attack' : 'calm');
    }
  } finally { RULES.structure.plant.income = 0; }
});

test('a strike takes a Plant that makes money first only when a plan says so; one that feeds a turret as before', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3 }), hq = hqOf(m, 1), told = new Map();
  const plant = giveBuilding(m, 1, 'plant', hq.x + 30, hq.z);
  for (const s of m.structures) s.seen = [true, true];
  assert.equal(plantGoal(m, 0, told, true), null, 'a Plant that pays nothing');
  RULES.structure.plant.income = 1000;
  try {
    assert.equal(plantGoal(m, 0, told), null);
    assert.equal(plantGoal(m, 0, told, true), plant);
    plant.seen = [false, true];
    assert.equal(plantGoal(m, 0, told, true), null, 'not one its side has not seen');
  } finally { RULES.structure.plant.income = 0; }
});
