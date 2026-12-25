import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid, speedAt } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { orderBuy, orderMove, stepMatch, drainEvents } from '../src/sim/match.js';
import { incomeAt, incomeRate, canAfford, STEPS_PER_SECOND } from '../src/sim/money.js';
import { duelResult } from '../src/sim/result.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { buyOut, stepUntil } from './helpers/queue.js';
import { giveBuilding, hqMatch, hqOf } from './helpers/hq.js';
import { extensionSpot } from '../src/sim/structures.js';

const BIG = { kind: 'capture', x: 240, z: 141, r: 12.5 };
const single = fixtureLevel({ sites: [BIG] });
// #294: the HQ makes no unit; the wheeled extension on each HQ (#295) sells the Jackals these tests buy.
const shop = (m, side) => { const p = extensionSpot(hqOf(m, side), 'extWheeled'); return giveBuilding(m, side, 'extWheeled', p.x, p.z, p.dir); };
const duel = (level) => { const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }); shop(m, 0); shop(m, 1); return m; };

test('income starts at RULES.income (4000, issue #297) a second for both sides; prices are x1000 (issue #32)', () => {
  assert.equal(RULES.income, 4000);
  assert.equal(incomeRate(), 4000);
  assert.deepEqual(RULES.cost, { light: 100000, heavy: 220000, buggy: 60000, mortar: 80000, lynx: 90000, artillery: 450000, howitzer: 200000, breaker: 300000, airdefence: 150000, dragonfly: 300000, atgm: 120000, uav: 200000, laser: 60000, bomber: 200000, radar: 180000, raider: 70000, picket: 70000, superheavy: 400000 }); // the Mantis (#246): 150K (#379) // the Bison 220K (#170) // dragonfly: the sandbox-only trial (issue #265) // the Scorpion (story 01; owner decision of 9 December 2026): 450K
});

test('issue #90: income rises in a straight line from RULES.income (4K/s) at 0:00 to RULES.incomeEnd (6K/s) at 10:00, and stays there', () => {
  assert.equal(RULES.incomeEnd, 6000);
  assert.equal(RULES.matchTime, 600);
  assert.equal(incomeAt(0), 4000, '0:00');
  assert.equal(incomeAt(300), 5000, '5:00');
  assert.equal(incomeAt(600), 6000, '10:00');
  assert.equal(incomeAt(90), 4300, '1:30');
  assert.equal(incomeAt(1000), 6000, 'after the clock: the end rate');
  assert.equal(incomeAt(-5), 4000, 'never below the start');
  for (let t = 0; t < 600; t += 7.5) assert.ok(incomeAt(t + 7.5) >= incomeAt(t) && Number.isInteger(incomeAt(t)), `rising and whole at ${t} s`);
  const { income, incomeEnd } = RULES;
  try {
    RULES.incomeEnd = income; // equal: a flat rate all match
    assert.equal(incomeAt(450), income);
    RULES.income = 1000; RULES.incomeEnd = 1001; // a whole number, rounded down
    assert.equal(incomeAt(450), 1000);
  } finally { Object.assign(RULES, { income, incomeEnd }); }
});

test('issue #90: in a duel the step credits the clock\'s rate: match.rate is rateAt(match.time), the same for both sides', () => {
  const m = duel(single);
  m.tanks = [];
  m.time = 300 - SIM_DT; // the step brings the clock to 5:00
  stepMatch(m);
  assert.deepEqual(m.rate, [incomeAt(m.time), incomeAt(m.time)]);
  assert.ok(Math.abs(m.rate[0] - 5000) <= 1, `about 5000 at 5:00 (${m.rate[0]}; the float clock)`);
  m.time = 600 - 2 * SIM_DT;
  stepMatch(m);
  assert.ok(Math.abs(m.rate[0] - 12000) <= 2, `about 2 x 6000 at 10:00 (#356: the last three minutes) (${m.rate[0]})`);
});

test('money stays a whole number: every step pays whole units and a second pays exactly the rate', () => {
  const m = duel(single);
  m.tanks = [];
  m.money = [0, 0];
  let owed = 0; // in 1/STEPS_PER_SECOND units, as the carry
  for (let i = 1; i <= 3 * STEPS_PER_SECOND; i++) {
    stepMatch(m);
    owed += incomeAt(m.time);
    assert.ok(Number.isInteger(m.money[0]) && Number.isInteger(m.money[1]), `step ${i}: ${m.money}`);
    if (i % STEPS_PER_SECOND === 0) assert.deepEqual(m.money, [owed / STEPS_PER_SECOND, owed / STEPS_PER_SECOND].map(Math.floor));
  }
  const { income, incomeEnd } = RULES;
  RULES.income = 7; RULES.incomeEnd = 7; // a published income below the steps a second still adds up exactly
  try {
    m.money = [0, 0];
    for (let i = 0; i < 10 * STEPS_PER_SECOND; i++) stepMatch(m);
    assert.deepEqual(m.money, [70, 70]);
  } finally { Object.assign(RULES, { income, incomeEnd }); }
});

test('the step credits the rate every SIM_DT: the first ten seconds pay 40K and a little (the rate rises 3.3 a second)', () => {
  const m = duel(single);
  assert.deepEqual(m.money, [RULES.startMoney, RULES.startMoney]);
  assert.deepEqual(m.rate, [RULES.income, RULES.income]);
  m.tanks = [];
  m.money = [100000, 100000]; // nobody is out: both can buy a light tank
  let owed = 0;
  for (let i = 0; i < Math.round(10 / SIM_DT); i++) { stepMatch(m); owed += incomeAt(m.time); }
  assert.equal(m.result, null);
  assert.deepEqual(m.rate, [incomeAt(m.time), incomeAt(m.time)]);
  assert.equal(m.rate[0], 4033);
  const paid = Math.floor(owed / STEPS_PER_SECOND);
  assert.deepEqual(m.money, [100000 + paid, 100000 + paid]);
  assert.ok(paid > 40000 && paid < 40300, `${paid}`);
});

test('a buy takes the money, queues, and the tank appears at the spawn spot in front of the base building after its build time', () => {
  const m = duel(single);
  drainEvents(m);
  m.money = [300000, 300000];
  const before = m.tanks.length, id = m.nextId;
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: true, queued: 1 });
  assert.equal(m.money[0], 300000 - RULES.cost.light);
  assert.equal(m.money[1], 300000);
  assert.equal(m.tanks.length, before); // nothing spawns at once
  assert.deepEqual(drainEvents(m), [{ type: 'queued', side: 0, kind: 'light' }]);
  assert.equal(m.stats[0].bought, 1);
  assert.equal(m.stats[1].bought, 0);
  const secs = stepUntil(m, () => m.tanks.length > before);
  assert.ok(Math.abs(secs - RULES.buildTime.light) < 0.2, `built after ${secs.toFixed(2)} s`);
  const t = m.tanks.at(-1);
  assert.ok(t.id >= id); assert.equal(t.side, 0); assert.equal(t.kind, 'light'); assert.equal(t.hp, RULES.light.hp);
  assert.equal(t.path, null); assert.equal(t.target, null);
  const hq = m.structures.find((k) => k.side === 0 && k.kind === 'extWheeled'), out = [];
  stepUntil(m, () => { out.push(...drainEvents(m)); return !t.exit; }, 20); // it drives out of the bay
  const d = Math.hypot(t.x - hq.x, t.z - hq.z);
  assert.ok(d >= 10 + RULES.light.bodyRadius && d <= 30, `spawned ${d.toFixed(1)} m from the building`);
  assert.ok((t.x - hq.x) * Math.cos(hq.heading) + (t.z - hq.z) * Math.sin(hq.heading) > hq.length / 2, 'in front of it');
  assert.ok(speedAt(m.nav, t.x, t.z) > 0);
  for (const o of m.tanks) if (o !== t) assert.ok(Math.hypot(o.x - t.x, o.z - t.z) >= RULES.light.bodyRadius + RULES[o.kind].bodyRadius);
  assert.ok(out.some((e) => e.type === 'built' && e.id === t.id && e.kind === 'light'));
  // A second unit stands beside the first, not on it.
  m.money[0] = RULES.cost.light;
  const u = buyOut(m, 0, 'light');
  assert.ok(Math.hypot(u.x - t.x, u.z - t.z) >= RULES.light.bodyRadius + RULES.light.bodyRadius);
});

test('without a finished HQ extension nothing is for sale (#294: the HQ makes no unit)', () => {
  const m = hqMatch(single, buildNavGrid(single), { mode: 'duel', seed: 1 });
  m.money[0] = 1e7;
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'locked' });
  const ws = shop(m, 0);
  ws.built = 0.5;
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'locked' }, 'still rising');
  ws.built = 1;
  assert.ok(orderBuy(m, 0, 'light').ok);
});

test('refusals: money, cap, a full queue; nothing changes', () => {
  const m = duel(single);
  drainEvents(m);
  m.money[0] = RULES.cost.light - 1;
  assert.deepEqual(orderBuy(m, 0, 'heavy'), { ok: false, reason: 'locked' }, 'no Bison without the tracked extension');
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'money' });
  m.money[0]++;
  assert.ok(orderBuy(m, 0, 'light').ok);
  m.money[0] = 10000000;
  for (let i = 1; i < RULES.buildQueueMax; i++) assert.ok(orderBuy(m, 0, 'light').ok);
  const money = m.money[0];
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'queue' });
  assert.equal(m.money[0], money);
  assert.equal(m.stats[0].bought, RULES.buildQueueMax);
  assert.deepEqual(orderBuy(m, 1, 'tank'), { ok: false, reason: 'kind' });
  m.result = { winner: 0, reason: 'eliminated' };
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'ended' });
});

test('the cap counts live tanks and queued units: a destroyed unit frees a place', () => {
  const m = duel(single);
  m.money[0] = 10000000;
  const queueMax = RULES.buildQueueMax;
  RULES.buildQueueMax = RULES.unitCap; // issue #138: the cap is above the queue, and stepping to drain it would end the duel
  try {
    const live = m.tanks.filter((t) => t.side === 0).length;
    for (let i = 0; i < RULES.unitCap - live; i++) {
      const r = orderBuy(m, 0, 'light');
      assert.ok(r.ok, `${i}: ${r.reason}`);
    }
    assert.equal(orderBuy(m, 0, 'light').reason, 'cap');
    const t = m.tanks.find((k) => k.side === 0);
    t.hp = 0; // destroyed (still in the list until combat moves it, and it does not count either)
    assert.ok(orderBuy(m, 0, 'light').ok);
  } finally { RULES.buildQueueMax = queueMax; }
});

test('a side without tanks or money is not out: income comes on and it can buy again', () => {
  const m = duel(single);
  for (const t of m.tanks) if (t.side === 1) t.hp = 0;
  m.money[1] = 0;
  assert.equal(duelResult(m), null);
  for (let i = 0; i < 30 * 50; i++) stepMatch(m); // 50 s of income at 4000 a second
  assert.equal(m.result, null);
  assert.ok(canAfford(m.money[1], 'light'));
});

test('a bought tank takes orders and drives', () => {
  const m = duel(single);
  m.money[0] = RULES.cost.light;
  const t = buyOut(m, 0, 'light'), id = t.id;
  const r = orderMove(m, 0, [id], t.x + 40, t.z);
  assert.ok(r.ok, JSON.stringify(r));
  const x0 = t.x;
  for (let i = 0; i < 60; i++) stepMatch(m);
  assert.ok(t.x > x0 + 5, `drove ${(t.x - x0).toFixed(1)} m`);
});

test('a buy is deterministic and its id never repeats a destroyed unit\'s (#294: no wreck is left)', () => {
  const a = duel(single), b = duel(single);
  const wreck = a.tanks.find((t) => t.side === 1);
  a.tanks = a.tanks.filter((t) => t !== wreck);
  b.tanks = b.tanks.filter((t) => t.id !== wreck.id);
  a.money[1] = b.money[1] = 100000;
  const ta = buyOut(a, 1, 'light'), tb = buyOut(b, 1, 'light');
  assert.notEqual(ta.id, wreck.id);
  assert.deepEqual(ta, tb);
});
