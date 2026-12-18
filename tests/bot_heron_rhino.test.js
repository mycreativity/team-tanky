// The computer opponent and the Heron (#179) and the Rhino (#180): the hand-written rules of src/sim/bot.js (ruleBuy, beetleStep with
// HERON, rhinoBehind, heronHunt; wiki Spec-2026-12-17-heron-and-rhino-design, "The computer opponent"). The trained model has no action
// for them until #251.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveBuilding, hqMatch, hqOf } from './helpers/hq.js';
import { giveTankWorks, giveWorkshop } from './helpers/workshop.js';

const level = fixtureLevel();

const BOT = 1;

/** A duel on the fixture: side 1 (the bot) with its HQ, a Workshop and a Tank Works, `money`, and `tanks`; side 0 idle with what `foe` gives it. */
function setup({ money = 2e6, tanks = [], foe = () => {}, works = 1 } = {}) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3 }); // a grid of its own: buildings block cells in it
  m.tanks = [];
  giveWorkshop(m, BOT);
  giveTankWorks(m, BOT).level = works;
  m.money = [0, money];
  for (const t of tanks) m.tanks.push(createTank({ id: m.nextId++, side: BOT, heading: Math.PI, ...t }));
  foe(m);
  return m;
}
/** Runs the bot for `seconds`: the events and the bot's orders. */
function run(m, seconds, { from = 0, each = null } = {}) {
  const bot = createBot(BOT, { seed: 5 }), driver = createBotDriver(bot), events = [];
  m.time = from;
  for (let i = 0; i < Math.round(seconds / SIM_DT) && !m.result; i++) {
    driver.step(m); stepMatch(m);
    const got = drainEvents(m);
    for (const e of got) each?.(m, e);
    events.push(...got);
  }
  return events;
}
const bought = (events, kind) => events.filter((e) => e.type === 'queued' && e.side === BOT && e.kind === kind).length;
const hqAt = (m, side) => hqOf(m, side);
/** Two finished enemy turrets that side 1 has seen, in front of side 0's HQ. */
function turrets(m) {
  const hq = hqAt(m, 0);
  for (const dz of [-12, 12]) giveBuilding(m, 0, 'gunTurret', hq.x + 30, hq.z + dz).seen[BOT] = true;
}

test('it buys one Heron when it has seen two enemy turrets and owns a Hare; not without the Hare, never a second', () => {
  const hare = { kind: 'buggy', x: 330, z: 141 };
  const m = setup({ tanks: [hare, { kind: 'light', x: 340, z: 150 }], foe: turrets });
  assert.equal(bought(run(m, 60), 'howitzer'), 1);
  const none = setup({ tanks: [{ kind: 'light', x: 340, z: 150 }], foe: turrets });
  run(none, 60, { each: (mm, e) => { if (e.type === 'queued' && e.kind === 'howitzer') assert.ok(mm.tanks.some((t) => t.side === BOT && t.hp > 0 && t.kind === 'buggy'), 'not before it owns a Hare to spot for it'); } });
  const quiet = setup({ tanks: [hare] });
  assert.equal(bought(run(quiet, 60), 'howitzer'), 0, 'no turret seen');
});

test('the Rhino: with the Tank Works at level 2 (at level 1 it upgrades it first, #249), after minute 8, with four other fighting units, saving from 200K', () => {
  const army = [0, 1, 2, 3].map((i) => ({ kind: 'light', x: 340, z: 130 + 6 * i }));
  const rich = setup({ tanks: army, works: 2 });
  const n = bought(run(rich, 40, { from: 500 }), 'breaker');
  assert.equal(n, 2, 'two Rhinos, the most a side may have (deterministic: seed 5)');
  const low = setup({ tanks: army, works: 1 }); // issue #249: a level 1 Tank Works is upgraded first, then the Rhino comes
  const lowEvents = run(low, 40, { from: 500 });
  const up = lowEvents.findIndex((e) => e.type === 'upgrading' && e.side === BOT && e.kind === 'tankWorks'), first = lowEvents.findIndex((e) => e.type === 'queued' && e.side === BOT && e.kind === 'breaker');
  assert.ok(up >= 0, 'it upgrades its Tank Works for the Rhino');
  assert.ok(first > up && lowEvents.some((e, i) => i < first && e.type === 'upgraded' && e.kind === 'tankWorks'), 'the Rhino only after the upgrade is done');
  assert.equal(lowEvents.filter((e) => e.type === 'upgrading' && e.side === BOT).length, 1, 'one upgrade, not the Workshop\'s');
  assert.equal(bought(run(setup({ tanks: army, works: 2 }), 40, { from: 100 }), 'breaker'), 0, 'too early');
  assert.equal(bought(run(setup({ tanks: army.slice(0, 2), works: 2 }), 40, { from: 500 }), 'breaker'), 0, 'no escort');
  assert.equal(bought(run(setup({ tanks: army, works: 2, money: 150000 }), 40, { from: 500 }), 'breaker'), 0, 'too little money to start saving');
  const poor = setup({ tanks: army, works: 2, money: 350000 }); // no income here: it saves (its base rules still build), then 500K in hand pays the Rhino
  const saving = run(poor, 30, { from: 500 });
  assert.deepEqual(saving.filter((e) => e.type === 'queued' && e.side === BOT && e.kind !== 'salvage').map((e) => e.kind), [], 'while it saves for the Rhino it buys no other unit');
  poor.money[BOT] = 500000;
  assert.equal(bought(run(poor, 20, { from: poor.time }), 'breaker'), 1, 'saved up: it buys the Rhino');
});

test('a Heron keeps 70 to 90 m from a seen enemy turret behind its spotter, and shells it from there', () => {
  const m = setup({ tanks: [{ kind: 'howitzer', x: 360, z: 141 }, { kind: 'light', x: 320, z: 141 }], foe: turrets });
  const events = run(m, 90);
  const heron = m.tanks.find((t) => t.kind === 'howitzer' && t.side === BOT);
  assert.ok(heron && heron.hp > 0);
  const badger = m.structures.filter((k) => k.kind === 'gunTurret').sort((a, b) => Math.hypot(a.x - heron.x, a.z - heron.z) - Math.hypot(b.x - heron.x, b.z - heron.z))[0];
  const d = Math.hypot(badger.x - heron.x, badger.z - heron.z);
  assert.ok(d >= 70 && d <= 90, `it holds ${d.toFixed(0)} m from the Badger, in its siege band (bot.js HERON.siege)`);
  assert.ok(events.some((e) => e.type === 'shot' && e.id === heron.id), 'it fired');
});

test('a Heron drives away from an enemy within 40 m', () => {
  const m = setup({ tanks: [{ kind: 'howitzer', x: 300, z: 141 }] });
  m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: 270, z: 141, heading: 0 }));
  const heron = m.tanks[0], foe = m.tanks[1];
  const d0 = Math.hypot(heron.x - foe.x, heron.z - foe.z);
  run(m, 12);
  const d = Math.hypot(heron.x - foe.x, heron.z - foe.z);
  assert.ok(d0 < 40 && d > 55, `it drove off from ${d0.toFixed(0)} m to ${d.toFixed(0)} m, well past the 40 m it flees from`);
});
