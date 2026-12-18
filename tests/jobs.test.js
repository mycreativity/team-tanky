// Issue #233: the Mule's jobs (src/sim/jobs.js): build, continue, the queue, paying and refunds, a blocked place; who makes what.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { orderAuto, orderSalvage } from '../src/sim/salvage.js';
import { orderRepair } from '../src/sim/repair.js';
import { STRUCTURES, damageStructure, footprint, hqOf, standing } from '../src/sim/structures.js';
import { keepStepping, stillAt } from '../src/sim/stepping.js';
import { eventVisibleTo } from '../src/sim/vision.js';
import { onJob, orderBuild, orderContinue, plannedOf } from '../src/sim/jobs.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { giveBuilding, giveHq } from './helpers/hq.js';

RULES.power.cost = 0; // these tests are about the money of buildings; tests/power.test.js has the price of cable
const level = fixtureLevel();
// Issue #242: only an upgraded Mule starts a turret; these tests are about the jobs, so their Mules are upgraded (the rule: tests/repair.test.js).
const upgraded = (m) => { for (const t of m.tanks) if (t.kind === 'salvage') t.upgraded = true; return m; };
const fresh = (opts = {}) => upgraded(createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3, scrap: false, ...opts }));
const mule = (m, side = 0) => m.tanks.find((t) => t.side === side && t.kind === 'salvage');
const near = (dx, dz = 0, side = 0) => { const b = baseOf(level, side); return [b.x + (side ? -dx : dx), b.z + dz]; };
const steps = (m, seconds, each = () => {}) => { const ev = []; for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepMatch(m); ev.push(...drainEvents(m)); each(i); } return ev; };
/** Steps until `done()`; returns the events. Fails after `limit` seconds. */
const until = (m, done, limit = 60) => { const ev = []; for (let i = 0; i < limit / SIM_DT; i++) { if (done()) return ev; stepMatch(m); ev.push(...drainEvents(m)); } assert.fail(`not within ${limit} s`); };
const of = (m, kind, side = 0) => m.structures.filter((s) => s.kind === kind && s.side === side);
const ended = (ev) => ev.filter((e) => e.type === 'jobEnded');
/** A match with a finished HQ for side 0, no income (a sandbox) and `money`. */
function based(money = 1e6, opts = {}) {
  const m = fresh({ mode: 'sandbox', ...opts });
  giveHq(m, 0); giveHq(m, 1);
  m.money = [money, money];
  return m;
}
function addMule(m, x, z, side = 0) {
  const t = createTank({ id: m.nextId++, side, kind: 'salvage', x, z });
  t.upgraded = true;
  m.tanks.push(t);
  return t;
}
function addUnit(m, kind, x, z, side = 0) {
  const t = createTank({ id: m.nextId++, side, kind, x, z });
  m.tanks.push(t);
  return t;
}

// ---------- Acceptance: a building rises only while a Mule works on it; another can finish it

test('a building starts when its Mule arrives, and rises only while one works on it; another Mule finishes it', () => {
  const m = fresh(), a = mule(m);
  const r = orderBuild(m, 0, [a.id], 'hq', ...near(20));
  assert.deepEqual(r, { ok: true, id: a.id });
  assert.equal(m.structures.length, 0, 'nothing stands before it has driven there');
  until(m, () => hqOf(m, 0));
  const hq = hqOf(m, 0);
  assert.ok(baseDistance(hq, a.x, a.z) <= 6.01 && baseDistance(hq, a.x, a.z) > 1.9, 'beside it, not in it');
  steps(m, 2);
  assert.ok(hq.built > 0.2 && hq.built < 0.3, `${hq.built}`);
  assert.equal(hq.builder, a.id);
  assert.ok(orderMove(m, 0, [a.id], ...near(0, 40)).ok);
  steps(m, 1);
  const left = hq.built;
  steps(m, 5);
  assert.equal(hq.built, left, 'sent away: it stays half finished');
  assert.equal(hq.builder, null);
  const b = addMule(m, ...near(0, -30));
  assert.deepEqual(orderContinue(m, 0, [b.id], hq.id), { ok: true, id: b.id });
  until(m, () => hq.built === 1);
  steps(m, 0.1);
  assert.equal(b.jobs.length, 0);
  assert.equal(m.structures.length, 1);
});

test('a killed Mule stops the work; two Mules on one building are not quicker than one', () => {
  const times = [1, 2].map((n) => {
    const m = based(), a = mule(m);
    const s = giveBuilding(m, 0, 'workshop', ...near(40, 30));
    s.built = 0.1; s.buildTime = 60;
    const all = [a, ...Array.from({ length: n - 1 }, () => addMule(m, ...near(5, 8)))];
    for (const t of all) assert.ok(orderContinue(m, 0, [t.id], s.id).ok);
    until(m, () => all.every((t) => t.jobs[0]?.state === 'work'));
    const from = s.built, t0 = m.time;
    steps(m, 3);
    return (s.built - from) / (m.time - t0);
  });
  assert.ok(Math.abs(times[0] - times[1]) < 1e-9, `${times}`);
  const m = fresh(), a = mule(m);
  orderBuild(m, 0, null, 'hq', ...near(20));
  until(m, () => hqOf(m, 0)?.built > 0.1);
  a.hp = 0; m.tanks = m.tanks.filter((t) => t !== a);
  const { built } = hqOf(m, 0);
  steps(m, 1);
  assert.equal(hqOf(m, 0).built, built);
});

// ---------- Acceptance: the opening

test('HQ, then Workshop, then a Hare: it is on the field by 0:40', (t) => {
  const m = fresh();
  assert.equal(m.money[0], 150000);
  assert.ok(orderBuild(m, 0, null, 'hq', ...near(20)).ok);
  assert.ok(orderBuild(m, 0, null, 'workshop', ...near(16, 34)).ok, 'ordered at once, before the HQ stands');
  let bought = false;
  until(m, () => {
    if (!bought && of(m, 'workshop')[0]?.built === 1) bought = orderBuy(m, 0, 'buggy').ok;
    return m.tanks.some((t) => t.side === 0 && t.kind === 'buggy' && !t.exit);
  });
  t.diagnostic(`a Hare on the field at ${m.time.toFixed(1)} s`);
  assert.ok(m.time <= 40, `a Hare at ${m.time.toFixed(1)} s`);
});

// ---------- Acceptance: paying and refunds

test('a job is paid when its Mule sets off, not before; a Mule without the money waits and says so', () => {
  const m = based(100000), t = mule(m);
  assert.ok(orderBuild(m, 0, null, 'gunTurret', ...near(30, 20)).ok, 'the order is taken without the money');
  assert.equal(m.money[0], 100000);
  let ev = steps(m, 3);
  assert.equal(m.money[0], 100000);
  assert.deepEqual([t.jobs[0].state, t.jobs[0].wait], ['wait', 'money']);
  assert.deepEqual(ev.filter((e) => e.type === 'jobWaits').map((e) => [e.side, e.id, e.kind, e.reason]), [[0, t.id, 'gunTurret', 'money']], 'said once');
  m.money[0] = 160000;
  stepMatch(m);
  assert.equal(m.money[0], 160000 - RULES.structure.gunTurret.cost);
  assert.equal(t.jobs[0].state, 'go');
  assert.equal(m.stats[0].buildSpent, 0, 'counted once it stands');
  until(m, () => of(m, 'gunTurret').length);
  assert.equal(m.stats[0].buildSpent, RULES.structure.gunTurret.cost);
});

test('waiting jobs reserve no money: a unit bought meanwhile comes first', () => {
  const m = based(RULES.structure.gunTurret.cost + RULES.cost.salvage);
  orderBuild(m, 0, null, 'gunTurret', ...near(30, 20)); orderBuild(m, 0, null, 'gunTurret', ...near(30, -20));
  stepMatch(m);
  assert.equal(m.money[0], RULES.cost.salvage);
  assert.ok(orderBuy(m, 0, 'salvage').ok);
});

// Every way a job can end before and after its building started: [name, what happens, the reason].
const ENDS = [
  ['a move order', (m, t) => assert.ok(orderMove(m, 0, [t.id], ...near(0, 10)).ok), 'order'],
  ['a salvage order', (m, t) => { m.wrecks.push({ id: 900, side: 1, kind: 'light', x: near(10, 12)[0], z: near(10, 12)[1], heading: 0, turret: 0 }); assert.ok(orderSalvage(m, 0, [t.id], 900).ok); }, 'order'],
  ['a repair order', (m, t) => { t.hp = 50; giveBuilding(m, 0, 'repairBay', ...near(20, -60)); const r = orderRepair(m, 0, [t.id]); assert.ok(r.ok, r.reason); }, 'order'],
  ['its Mule destroyed', (m, t) => { m.shells.push({ id: m.nextId++, by: 999, side: 1, target: t.id, from: { x: t.x, y: 2, z: t.z }, to: { x: t.x, y: 1, z: t.z }, t0: m.time - 1, flight: 0.5, hit: true, damage: 1e4 }); }, 'dead'],
];
for (const [name, act, reason] of ENDS) {
  test(`refund: ${name} gives the price back before the start, nothing after it`, () => {
    for (const started of [false, true]) {
      const cost = RULES.structure.workshop.cost, m = based(500000), t = mule(m);
      orderBuild(m, 0, [t.id], 'workshop', ...near(50, 30));
      orderBuild(m, 0, [t.id], 'gunTurret', ...near(50, -30));
      if (started) until(m, () => of(m, 'workshop')[0]?.built > 0.1); else steps(m, 1);
      assert.equal(m.money[0], 500000 - cost);
      act(m, t);
      const ev = steps(m, 0.2);
      assert.equal(m.money[0], started ? 500000 - cost : 500000, started ? 'started: no refund' : 'not started: all of it');
      assert.equal(of(m, 'workshop').length, started ? 1 : 0);
      assert.deepEqual(ended(ev).map((e) => [e.kind, e.reason, e.refund]), [['workshop', reason, started ? 0 : cost], ['gunTurret', reason, 0]]);
      if (t.hp > 0) assert.equal(t.jobs.length, 0);
    }
  });
}

test('an order the match refuses leaves the jobs alone', () => {
  const m = based(), t = mule(m);
  orderBuild(m, 0, [t.id], 'workshop', ...near(50, 30));
  steps(m, 1);
  assert.equal(orderMove(m, 0, [t.id], -5000, -5000).ok, false);
  assert.equal(t.jobs.length, 1);
});

// ---------- Acceptance: two Mules on one spot, a blocked place (review focus 2)

test('two Mules sent to one spot: the second order is refused, one building, paid once', () => {
  const m = based(), a = mule(m), b = addMule(m, ...near(8, 8));
  const at = near(40, 20);
  assert.ok(orderBuild(m, 0, [a.id], 'gunTurret', ...at).ok);
  assert.deepEqual(orderBuild(m, 0, [b.id], 'gunTurret', ...at), { ok: false, reason: 'planned' });
  assert.deepEqual(orderBuild(m, 0, [b.id], 'rocketTurret', at[0] + 4, at[1]), { ok: false, reason: 'planned' }, 'nor against it');
  until(m, () => of(m, 'gunTurret')[0]?.built === 1);
  assert.equal(m.money[0], 1e6 - RULES.structure.gunTurret.cost);
});

test('two Mules under way to one spot (both sides): one building, one payment, the other gets its money back', () => {
  const m = based(), a = mule(m, 0), b = mule(m, 1);
  const x = (baseOf(level, 0).x + baseOf(level, 1).x) / 2, z = baseOf(level, 0).z + 20;
  Object.assign(a, { x: x - 90, z }); Object.assign(b, { x: x + 30, z }); // each drives to its own HQ and lays its cable from there: the first is nearer
  assert.ok(orderBuild(m, 0, [a.id], 'gunTurret', x, z).ok);
  assert.ok(orderBuild(m, 1, [b.id], 'gunTurret', x, z).ok, 'it knows nothing of the enemy\'s plan');
  steps(m, 0.2);
  assert.deepEqual(m.money, [1e6 - 150000, 1e6 - 150000]);
  a.hp = b.hp = 1e6;
  const ev = until(m, () => !b.jobs.length, 90);
  assert.equal(m.structures.filter((s) => s.kind === 'gunTurret').length, 1);
  assert.deepEqual(m.money, [1e6 - 150000, 1e6]);
  assert.deepEqual(ended(ev).map((e) => [e.side, e.reason, e.refund]), [[1, 'blocked', 150000]]);
});

test('a wreck or an enemy on the place at arrival: after 5 s the job is off with the money back', () => {
  for (const what of ['wreck', 'enemy']) {
    const m = based(), t = mule(m), [x, z] = near(50, 20);
    m.combat = false;
    orderBuild(m, 0, null, 'gunTurret', x, z);
    steps(m, 1);
    if (what === 'wreck') m.wrecks.push({ id: 900, side: 1, kind: 'heavy', x, z, heading: 0, turret: 0 }); else addUnit(m, 'heavy', x, z, 1);
    const ev = until(m, () => t.jobs[0]?.wait === 'blocked'), at = m.time;
    ev.push(...until(m, () => !t.jobs.length));
    assert.ok(Math.abs(m.time - at - RULES.build.blockedFor) < 0.6, `${what}: ${m.time - at}`);
    assert.equal(m.money[0], 1e6); assert.equal(of(m, 'gunTurret').length, 0);
    assert.deepEqual(ended(ev).map((e) => [e.reason, e.why, e.refund]), [['blocked', what === 'wreck' ? 'blocked' : 'unit', 150000]]);
  }
});

for (const when of ['before', 'after']) test(`an unseen enemy building on the place, put there ${when} the order: seen at arrival, the job ends with the money back`, () => {
  const m = based(), t = mule(m), [x, z] = near(150, 0);
  m.combat = false;
  let foe = null;
  const put = () => { foe = giveBuilding(m, 1, 'rocketTurret', x + 4, z, 0); };
  if (when === 'before') put();
  const r = orderBuild(m, 0, null, 'gunTurret', x, z);
  assert.equal(r.ok, true, `the order must not tell that something stands there: ${r.reason}`);
  if (when === 'after') put();
  assert.equal(foe.seen[0], false);
  const ev = until(m, () => t.jobs[0]?.wait === 'blocked'), at = m.time;
  ev.push(...until(m, () => !t.jobs.length));
  assert.ok(Math.abs(m.time - at - RULES.build.blockedFor) < 0.6);
  assert.equal(foe.seen[0], true, 'it is seen from there');
  assert.equal(m.money[0], 1e6); assert.equal(of(m, 'gunTurret').length, 0);
  assert.deepEqual(ended(ev).map((e) => [e.reason, e.why, e.refund]), [['blocked', 'blocked', 150000]]);
});

test('an unseen enemy building in one gap of a wall, the job in the other: off after 5 s with the money back, the building stays unseen', () => {
  const x = 205, gaps = [101, 181], wall = (z0, z1) => ({ x0: x - 5, z0, x1: x + 5, z1 });
  const walled = fixtureLevel({ cliffs: [wall(0, gaps[0] - 7), wall(gaps[0] + 7, gaps[1] - 7), wall(gaps[1] + 7, 400)] });
  const m = upgraded(createMatch(walled, buildNavGrid(walled), { mode: 'sandbox', seed: 3, scrap: false }));
  giveHq(m, 0); giveHq(m, 1);
  m.money = [1e6, 1e6]; m.combat = false;
  const foe = giveBuilding(m, 1, 'gunTurret', x, gaps[0], 0), sight = RULES.vision.salvage;
  foe.seen[0] = false;
  RULES.vision.salvage = 20;
  try {
    assert.ok(orderBuild(m, 0, null, 'gunTurret', x, gaps[1]).ok, 'the order tells nothing');
    const ev = until(m, () => !mule(m).jobs.length);
    assert.deepEqual(ended(ev).map((e) => [e.reason, e.why, e.refund]), [['blocked', 'cut', 150000]]);
    assert.equal(foe.seen[0], false);
    assert.equal(m.money[0], 1e6);
  } finally { RULES.vision.salvage = sight; }
});

test('a place that comes free within the 5 s is built on', () => {
  const m = based(), t = mule(m), [x, z] = near(50, 20);
  m.combat = false;
  orderBuild(m, 0, null, 'gunTurret', x, z);
  const foe = addUnit(m, 'light', x, z, 1);
  foe.x = x + 40; steps(m, 1); foe.x = x;
  until(m, () => t.jobs[0]?.wait === 'blocked');
  steps(m, 3);
  foe.x = x + 40;
  until(m, () => of(m, 'gunTurret').length, 2);
  assert.equal(m.money[0], 1e6 - 150000);
});

test('own idle units step aside, also the Mule itself and the whole start on an HQ\'s place', () => {
  const m = based(), [x, z] = near(50, 20);
  const own = [addUnit(m, 'heavy', x, z), addUnit(m, 'light', x - 5, z + 4), addUnit(m, 'buggy', x + 5, z - 3)];
  assert.ok(orderBuild(m, 0, null, 'workshop', x, z).ok, 'own units do not refuse the place');
  const ev = until(m, () => of(m, 'workshop')[0]?.built === 1);
  assert.equal(ended(ev).length, 0);
  for (const t of own) assert.ok(baseDistance(of(m, 'workshop')[0], t.x, t.z) > 1.9, t.kind);
  const n = fresh(), t = mule(n);
  assert.ok(orderBuild(n, 0, null, 'hq', t.x, t.z).ok, 'right on the Mule');
  until(n, () => hqOf(n, 0)?.built === 1, 25);
});

test('many own idle units on the place clear it: none stands in the Mule\'s way, and the time they drive does not count as blocked', () => {
  for (const [n, seed] of [[8, 1], [8, 2], [12, 1], [12, 2], [12, 3]]) {
    const m = based(1e6, { seed }), t = mule(m), [x, z] = near(50, 24);
    t.x = x - 10; t.z = z - 24;
    for (let i = 0; i < n; i++) addUnit(m, ['light', 'heavy', 'buggy', 'lynx', 'mortar'][i % 5], x - 7.5 + (i % 4) * 5, z - 5 + Math.floor(i / 4) * 5);
    assert.ok(orderBuild(m, 0, [t.id], 'workshop', x, z).ok);
    const ev = until(m, () => of(m, 'workshop').length || !t.jobs.length, 25);
    assert.deepEqual([of(m, 'workshop').length, ended(ev).length], [1, 0], `${n} units, seed ${seed}`);
  }
});

test('own units that keep moving on the place, or a Mule on a job there, hold the Mule up for a limited time', () => {
  for (const [busy, limit] of [[(u) => { u.path = [{ x: u.x, z: u.z }]; u.dest = { x: u.x, z: u.z }; u.target = null; u.held = 0; }, 15], [(u) => { u.jobs = [{ type: 'build', state: 'work', kind: 'gunTurret', structure: -1 }]; }, 30]]) {
    const m = based(), t = mule(m), [x, z] = near(50, 24);
    m.combat = false;
    orderBuild(m, 0, [t.id], 'workshop', x, z);
    const u = addMule(m, x, z);
    const pin = () => { busy(u); u.x = x; u.z = z; };
    let from = null; // it stands at the place
    const ev = until(m, () => { if (!t.jobs.length) return true; pin(); if (t.jobs[0].state === 'work') from ??= m.time; return false; }, 60).filter((e) => e.id === t.id);
    assert.ok(Math.abs(m.time - from - limit) < 1, `${(m.time - from).toFixed(1)} s, limit ${limit}`);
    assert.deepEqual(ended(ev).map((e) => [e.reason, e.why, e.refund]), [['blocked', 'unit', 100000]]);
  }
});

test('a Mule that arrived has all its tries again when it is pushed away later', () => {
  const m = based(), t = mule(m);
  orderBuild(m, 0, null, 'workshop', ...near(50, 24));
  t.jobs[0].tries = 4;
  until(m, () => of(m, 'workshop').length);
  assert.equal(t.jobs[0].tries, 0);
  t.x -= 20;
  until(m, () => of(m, 'workshop')[0].built === 1);
});

// ---------- The queue and the choice of the Mule

test('the queue: three jobs after the current one, built in order; waiting jobs count against the maximum', () => {
  const m = based(2e6), t = mule(m);
  const spots = [near(40, 24), near(40, 12), near(40, -12), near(40, -24)];
  for (const p of spots) assert.ok(orderBuild(m, 0, [t.id], 'gunTurret', ...p).ok);
  assert.deepEqual(orderBuild(m, 0, [t.id], 'gunTurret', ...near(60, 0)), { ok: false, reason: 'queue' });
  assert.equal(plannedOf(m, 0).length, 4);
  const was = RULES.turretCap;
  try {
    RULES.turretCap = 4;
    const b = addMule(m, ...near(5, 8));
    assert.deepEqual(orderBuild(m, 0, [b.id], 'gunTurret', ...near(60, 0)), { ok: false, reason: 'cap' });
  } finally { RULES.turretCap = was; }
  until(m, () => !t.jobs.length, 150);
  assert.deepEqual(of(m, 'gunTurret').map((s) => s.built), [1, 1, 1, 1]);
  spots.forEach(([, z], i) => assert.ok(Math.abs(of(m, 'gunTurret')[i].z - z) <= 1.01, 'in the order given'));
  assert.ok(orderBuild(m, 0, [t.id], 'workshop', ...near(70, 30)).ok);
  assert.deepEqual(orderBuild(m, 0, null, 'workshop', ...near(70, -30)), { ok: false, reason: 'cap' });
});

test('the nearest of the Mules without a job takes it; with none free the one with the fewest jobs', () => {
  const m = based(3e6), a = mule(m), b = addMule(m, ...near(60, 30));
  assert.equal(orderBuild(m, 0, null, 'gunTurret', ...near(60, 20)).id, b.id, 'the nearest');
  assert.equal(orderBuild(m, 0, [a.id, b.id], 'gunTurret', ...near(60, 10)).id, a.id, 'b is at work');
  assert.equal(orderBuild(m, 0, [b.id], 'gunTurret', ...near(60, 0)).id, b.id, 'the selected one only');
  assert.equal(orderBuild(m, 0, null, 'gunTurret', ...near(60, -10)).id, a.id);
  assert.deepEqual(orderBuild(m, 0, [mule(m, 1).id], 'gunTurret', ...near(60, -20)), { ok: false, reason: 'mule' }, 'never the enemy\'s');
});

test('orderBuild refuses: ended, kind, locked, cap, mule, then the place; nothing changes', () => {
  const m = fresh(), at = near(20);
  const state = () => JSON.stringify([m.money, m.structures, m.tanks.map((t) => t.jobs)]);
  const was = state();
  assert.equal(orderBuild(m, 0, null, 'castle', ...at).reason, 'kind');
  assert.equal(orderBuild(m, 2, null, 'hq', ...at).reason, 'kind');
  assert.equal(orderBuild(m, 0, null, 'workshop', ...at).reason, 'locked', 'no HQ, not even a planned one');
  assert.equal(orderBuild(m, 0, [], 'hq', ...at).reason, 'mule');
  assert.equal(orderBuild(m, 0, null, 'hq', NaN, 0).reason, 'kind');
  assert.equal(orderBuild(m, 0, null, 'hq', ...near(5, 0, 1)).reason, 'start');
  assert.equal(orderContinue(m, 0, null, 12345).reason, 'invalid');
  assert.equal(state(), was);
  m.result = { winner: 0, reason: 'base' };
  assert.equal(orderBuild(m, 0, null, 'hq', ...at).reason, 'ended');
  assert.equal(orderContinue(m, 0, null, 1).reason, 'ended');
});

test('orderContinue: only an own building that is not finished and no ruin', () => {
  const m = based(), t = mule(m);
  assert.equal(orderContinue(m, 0, null, hqOf(m, 0).id).reason, 'invalid', 'finished');
  assert.equal(orderContinue(m, 0, null, hqOf(m, 1).id).reason, 'invalid', 'the enemy\'s');
  const s = giveBuilding(m, 0, 'workshop', ...near(50, 30)); s.built = 0.5;
  assert.ok(orderContinue(m, 0, null, s.id).ok); assert.ok(orderContinue(m, 0, null, s.id).ok);
  assert.equal(t.jobs.length, 1, 'told twice: one job');
  damageStructure(m, s, 1e5, 1);
  steps(m, 1);
  assert.equal(t.jobs.length, 0, 'it fell: the job is over');
});

test('a job that waits for the HQ: another Mule builds that first; with the HQ gone it ends', () => {
  const m = fresh(), a = mule(m), b = addMule(m, ...near(0, -20));
  m.money[0] = 1e6;
  orderBuild(m, 0, [a.id], 'hq', ...near(20));
  assert.ok(orderBuild(m, 0, [b.id], 'gunTurret', ...near(40, 32)).ok);
  until(m, () => hqOf(m, 0)?.built > 0.5);
  assert.deepEqual([b.jobs[0].state, b.jobs[0].wait, m.money[0] > 1e6], ['wait', 'needs', true]);
  // a leaves; b is told to finish the HQ: that goes before the job that waits for it.
  orderMove(m, 0, [a.id], ...near(0, 30));
  assert.ok(orderContinue(m, 0, [b.id], hqOf(m, 0).id).ok);
  until(m, () => of(m, 'gunTurret')[0]?.built === 1);
  const n = fresh(), c = mule(n);
  orderBuild(n, 0, null, 'hq', ...near(20)); orderBuild(n, 0, null, 'workshop', ...near(16, 34));
  until(n, () => hqOf(n, 0)?.built > 0.5);
  damageStructure(n, hqOf(n, 0), 1e5, 1);
  // The duel is over for side 0 then; a sandbox goes on.
  n.mode = 'sandbox';
  const ev = steps(n, 1);
  assert.deepEqual(ended(ev).map((e) => [e.kind, e.reason, e.refund]), [['hq', 'gone', 0], ['workshop', 'locked', 0]]);
  assert.equal(c.jobs.length, 0);
});

// ---------- Towing, automatic mode, giving way

test('a Mule with a load puts it down and builds; afterwards Automatic resumes', () => {
  const m = based(), t = mule(m), [x, z] = near(30, 10);
  m.wrecks.push({ id: 900, side: 1, kind: 'light', x, z, heading: 0, turret: 0 });
  assert.ok(orderSalvage(m, 0, [t.id], 900).ok);
  orderAuto(m, 0, [t.id], true);
  until(m, () => t.tow && t.tow.lift === undefined);
  assert.ok(orderBuild(m, 0, null, 'gunTurret', ...near(60, 30)).ok);
  const ev = steps(m, 0.1);
  assert.equal(t.tow, null);
  assert.deepEqual(m.wrecks.map((w) => w.id), [900]);
  assert.ok(ev.some((e) => e.type === 'dropped'));
  until(m, () => of(m, 'gunTurret')[0]?.built === 1);
  assert.equal(t.auto, true);
  until(m, () => t.fetch === 900 || t.tow, 5);
});

test('a job given during the lift waits until the wreck hangs', () => {
  const m = based(), t = mule(m), [x, z] = near(30, 10);
  m.wrecks.push({ id: 900, side: 1, kind: 'light', x, z, heading: 0, turret: 0 });
  orderSalvage(m, 0, [t.id], 900);
  until(m, () => t.tow?.lift !== undefined);
  assert.ok(orderBuild(m, 0, null, 'gunTurret', ...near(60, 30)).ok);
  stepMatch(m);
  assert.equal(t.jobs[0].state, 'wait'); assert.equal(m.money[0], 1e6);
  until(m, () => of(m, 'gunTurret')[0]?.built === 1);
});

test('a working Mule is not asked to give way, and does not go for scrap', () => {
  const m = based(), t = mule(m);
  t.auto = true;
  m.wrecks.push({ id: 900, side: 1, kind: 'light', x: near(20, -30)[0], z: near(20, -30)[1], heading: 0, turret: 0 });
  orderBuild(m, 0, null, 'workshop', ...near(50, 30));
  until(m, () => t.jobs[0].state === 'work');
  assert.equal(onJob(t), true);
  const at = { x: t.x, z: t.z }, u = addUnit(m, 'light', t.x - 14, t.z);
  orderMove(m, 0, [u.id], t.x + 14, t.z);
  until(m, () => of(m, 'workshop')[0].built === 1, 15);
  assert.ok(Math.hypot(t.x - at.x, t.z - at.z) < 0.01);
});

test('a Mule asked to build while it drives out of the HQ sets off once it is out', () => {
  const m = based(), t = mule(m);
  t.hp = 0; m.tanks = m.tanks.filter((k) => k !== t);
  assert.equal(orderBuild(m, 0, null, 'workshop', ...near(50, 30)).reason, 'mule');
  orderBuy(m, 0, 'salvage');
  until(m, () => mule(m));
  assert.ok(orderBuild(m, 0, null, 'workshop', ...near(50, 30)).ok);
  until(m, () => of(m, 'workshop')[0]?.built === 1);
});

test('the page keeps stepping while a Mule builds, and sleeps while one waits for money', () => {
  const m = based(0), t = mule(m), still = stillAt(m);
  t.auto = false;
  orderBuild(m, 0, null, 'tankWorks', ...near(50, 30));
  steps(m, 6); // the enemy Mule has driven off its new HQ's ground
  assert.equal(keepStepping(m, still), false, 'no income in a sandbox: nothing will change');
  m.money[0] = 1e6;
  until(m, () => { keepStepping(m, still); return t.jobs[0].state === 'work'; });
  for (let i = 0; i < 15 / SIM_DT; i++) { assert.equal(keepStepping(m, still), true, `${i}`); stepMatch(m); }
});

// ---------- The only Mule, the enemy, the same match twice

test('the only Mule destroyed on its way to the first HQ: the side is out then', () => {
  const m = fresh(), t = mule(m);
  orderBuild(m, 0, null, 'hq', ...near(40));
  steps(m, 1);
  assert.ok(standing(m, 0));
  ENDS[3][1](m, t);
  steps(m, 0.2);
  assert.deepEqual(m.result, { winner: 1, reason: 'base' });
});

test('the enemy is told nothing of a side\'s jobs', () => {
  const m = based();
  for (const type of ['jobWaits', 'jobEnded']) {
    const e = { type, side: 0, id: 1, kind: 'workshop', x: baseOf(level, 1).x, z: baseOf(level, 1).z };
    assert.equal(eventVisibleTo(m, 0, e), true); assert.equal(eventVisibleTo(m, 1, e), false);
  }
});

test('the same orders give the same match, step for step, and money is never made or lost', () => {
  const play = () => {
    const m = fresh({ seed: 7 }), log = [];
    m.mode = 'sandbox'; m.money = [900000, 900000];
    for (const side of [0, 1]) { orderBuild(m, side, null, 'hq', ...near(24, 0, side)); orderBuild(m, side, null, 'workshop', ...near(20, 32, side)); orderBuild(m, side, null, 'tankWorks', ...near(20, -32, side)); }
    for (let i = 0; i < 70 / SIM_DT; i++) {
      stepMatch(m);
      if (i === 900) orderMove(m, 1, [mule(m, 1).id], ...near(10, 10, 1));
      log.push(m.tanks.map((t) => [t.x, t.z, t.heading, t.jobs?.length]), m.structures.map((s) => [s.id, s.built, s.builder]), [...m.money]);
      for (const side of [0, 1]) {
        const paid = m.tanks.filter((t) => t.side === side).flatMap((t) => t.jobs).reduce((n, j) => n + (j.terms && j.structure === null ? j.terms.cost : 0), 0);
        assert.equal(m.money[side] + m.stats[side].buildSpent + paid, 900000);
      }
    }
    return JSON.stringify(log);
  };
  assert.equal(play(), play());
});

// ---------- Who makes what

test('each producer accepts only its own units', () => {
  const MAKES = { hq: ['salvage'], workshop: ['airdefence', 'artillery', 'atgm', 'buggy', 'jammer', 'light', 'mortar', 'uav'], tankWorks: ['breaker', 'heavy', 'howitzer', 'lynx'] };
  assert.deepEqual(Object.values(MAKES).flat().sort(), [...UNIT_KINDS].sort());
  for (const have of Object.keys(MAKES)) {
    const m = fresh({ mode: 'sandbox' });
    m.money[0] = 1e7;
    const s = giveBuilding(m, 0, have, ...near(40));
    if (have === 'workshop' || have === 'tankWorks') s.level = 2; // the Scorpion's and the Rhino's level (#180: the Tank Works' level 2 comes with #249)
    for (const k of UNIT_KINDS) {
      const r = orderBuy(m, 0, k);
      assert.equal(r.ok, KINDS[k].buyAt === have, `${have}: ${k}`);
      if (!r.ok) assert.equal(r.reason, 'locked');
      s.build.queue.length = 0;
    }
    assert.deepEqual(UNIT_KINDS.filter((k) => KINDS[k].buyAt === have).sort(), MAKES[have]);
  }
});

test('the Tank Works: one a side, 7 x 6 squares, higher than its roof, vital; its tanks leave by its front (and are mended only at a repair bay, #242)', () => {
  const m = based(3e6), k = STRUCTURES.tankWorks;
  assert.deepEqual([k.length / 2, k.width / 2, k.cap, k.vital, k.vision, k.height >= 12.8], [7, 6, 1, true, true, true]);
  assert.deepEqual([RULES.structure.tankWorks.hp, RULES.structure.tankWorks.cost, RULES.structure.tankWorks.buildTime, RULES.vision.tankWorks], [900, 200000, 20, 40]);
  assert.ok(orderBuild(m, 0, null, 'tankWorks', ...near(50, 30)).ok, 'no Workshop needed');
  assert.equal(orderBuild(m, 0, null, 'tankWorks', ...near(50, -30)).reason, 'cap');
  until(m, () => of(m, 'tankWorks')[0]?.built === 1);
  const s = of(m, 'tankWorks')[0];
  assert.ok(orderBuy(m, 0, 'lynx').ok); assert.equal(s.build.queue.length, 1);
  until(m, () => m.tanks.some((t) => t.kind === 'lynx' && !t.exit));
  const t = m.tanks.find((u) => u.kind === 'lynx');
  assert.ok((t.x - s.x) * Math.cos(s.heading) + (t.z - s.z) * Math.sin(s.heading) > s.length / 2);
  t.hp = 60;
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: false, reason: 'bay' }, 'no repair door any more (issue #242)');
  damageStructure(m, hqOf(m, 0), 1e5, 1);
  assert.ok(standing(m, 0));
  damageStructure(m, s, 1e5, 1);
  assert.ok(!standing(m, 0));
});

test('the prices and build times of the design', () => {
  const s = RULES.structure;
  assert.deepEqual([s.hq.firstCost, s.hq.firstBuildTime, s.workshop.cost, s.workshop.buildTime, RULES.cost.salvage, RULES.buildTime.salvage, RULES.turretCap], [0, 8, 100000, 12, 75000, 10, 10]);
  assert.deepEqual([RULES.build.queueMax, RULES.build.blockedFor], [3, 5]);
  assert.equal(footprint(level, 'tankWorks', 0, 0).length, 14);
});

test('the messages: place with or without Mules, continue; bad ones are dropped', () => {
  const parse = (o) => parseClientMessage(JSON.stringify(o));
  const place = { type: 'place', kind: 'tankWorks', x: 10, z: 20, dir: 1 }, go = { type: 'continue', id: 200001 };
  for (const o of [place, { ...place, ids: [3, 4] }, go, { ...go, ids: [3] }]) assert.deepEqual(parse(o), o);
  for (const o of [{ ...place, ids: [] }, { ...place, ids: ['3'] }, { ...place, dir: 4 }, { type: 'continue' }, { ...go, id: 1.5 }, { ...go, ids: 3 }]) assert.equal(parse(o), null, JSON.stringify(o));
});
