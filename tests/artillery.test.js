// Story 01: the Scorpion (src/sim/artillery.js). Deploy and fold, manual fire only (anywhere on the island, also under the fog),
// volleys of 2 (3 with the Rocket rack), scatter that grows with distance, splash, half damage to buildings, the 6 s reveal,
// no fog leak, determinism, the wire and the rule bot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from './helpers/level_fixture.js';
import { giveWorkshop } from './helpers/workshop.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, isManual } from '../src/sim/kinds.js';
import { createMatch, drainEvents, orderAttack, orderMove, stepMatch } from '../src/sim/match.js';
import { orderDeploy, orderFire, spreadAt, volleySize } from '../src/sim/artillery.js';
import { orderUpgrade, structureMaxHp } from '../src/sim/structures.js';
import { eventVisibleTo, seesTank, visibleTo } from '../src/sim/vision.js';
import { decodeFull, encodeFull, parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createBot } from '../src/sim/bot.js';

const R = RULES.artillery;
const level = fixtureLevel();
const nav = buildNavGrid(level);

/** A match with only a side-0 Scorpion at (100, 140) and whatever `extra` adds. */
function setup({ seed = 1, extra = [] } = {}) {
  const m = createMatch(level, nav, { mode: 'duel', seed, opening: false });
  m.money = [10000000, 10000000]; // 10M (money x1000, issue #32)
  m.tanks = [createTank({ id: 1, side: 0, kind: 'artillery', x: 100, z: 140 })];
  for (const t of extra) m.tanks.push(createTank(t));
  m.nextId = 1000;
  return m;
}
const scorpion = (m) => m.tanks.find((t) => t.id === 1);
function run(m, seconds, events = []) {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepMatch(m); events.push(...drainEvents(m).map((e) => ({ time: m.time, ...e }))); }
  return events;
}
function until(m, pred, max = 60, events = []) {
  for (let s = 0; s < max; s += SIM_DT) { if (pred()) return s; stepMatch(m); events.push(...drainEvents(m).map((e) => ({ time: m.time, ...e }))); }
  return Infinity;
}

test('the kind: manual, bought at a level-2 Workshop, named Scorpion; the rules are the issue\'s', () => {
  assert.equal(isManual('artillery'), true);
  assert.equal(isManual('heavy'), false);
  assert.equal(KINDS.artillery.buyAt, 'workshop');
  assert.equal(KINDS.artillery.needLevel, 2);
  assert.deepEqual([R.volley, R.rackVolley, R.reload, R.damage, R.splash, R.minRange, R.deployTime, R.foldTime, R.revealTime, R.buildingShare],
    [2, 3, 30, 60, 5, 25, 4, 3, 6, 0.5]);
  assert.equal(RULES.vision.artillery, 30);
  assert.ok(R.range >= Math.hypot(level.width, level.depth), 'the whole island is in range');
});

test('[Deploy] unfolds in 4 s, it never fires without an order, [Fold] folds in 3 s; a move order folds it first and drops the fire order', () => {
  const m = setup({ extra: [{ id: 2, side: 1, kind: 'light', x: 160, z: 140 }] });
  const t = scorpion(m), events = [];
  assert.equal(t.deploy, 0);
  assert.ok(orderDeploy(m, 0, [1], true).ok);
  const up = until(m, () => t.deploy === 2, 10, events);
  assert.ok(Math.abs(up - R.deployTime) <= 2 * SIM_DT, `deployed in ${up} s`);
  assert.ok(events.some((e) => e.type === 'deploy' && e.on === true));
  run(m, 40, events); // an enemy 60 m away: a manual unit never picks a target
  assert.ok(!events.some((e) => e.type === 'shot' && e.id === 1), 'no shot without an order');
  assert.equal(m.stats[0].volleys, 0);
  assert.deepEqual(orderAttack(m, 0, [1], 2).ok && t.target === 2, false, 'no attack order takes it');
  // a fire order, then a move: folds (3 s), drives, the order is gone
  assert.ok(orderFire(m, 0, [1], 300, 140).ok);
  assert.ok(orderMove(m, 0, [1], 60, 120).ok);
  assert.equal(t.fire, null);
  const before = { x: t.x, z: t.z };
  const down = until(m, () => t.deploy === 0, 10, events);
  assert.ok(Math.abs(down - R.foldTime) <= 2 * SIM_DT, `folded in ${down} s`);
  assert.deepEqual({ x: t.x, z: t.z }, before, 'it did not drive while folding');
  assert.ok(events.some((e) => e.type === 'deploy' && e.on === false));
  run(m, 3);
  assert.ok(Math.hypot(t.x - before.x, t.z - before.z) > 2, 'it drives once packed');
  assert.ok(!events.some((e) => e.type === 'shot' && e.id === 1), 'the dropped order never fired');
});

test('orderFire: anywhere on the island and also under the fog; refused off the island, inside minRange, or once ended; a packed one deploys first', () => {
  const m = setup();
  const t = scorpion(m);
  assert.equal(visibleTo(m, 0, 400, 100), false, 'the point is under the fog');
  assert.deepEqual(orderFire(m, 0, [1], 400, 100), { ok: true, ids: [1] });
  assert.equal(t.wantDeploy, true);
  assert.deepEqual(orderFire(m, 0, [1], -50, 100), { ok: false, reason: 'island' });
  assert.deepEqual(orderFire(m, 0, [1], 100 + R.minRange - 1, 140), { ok: false, reason: 'range' });
  assert.deepEqual(orderFire(m, 1, [1], 400, 100), { ok: false, reason: 'invalid' }, 'not the enemy\'s');
  assert.deepEqual(orderFire(m, 0, [1], NaN, 100), { ok: false, reason: 'island' });
  const events = run(m, R.deployTime + 2);
  assert.ok(events.some((e) => e.type === 'deploy' && e.on), 'deployed on its own for the order');
  assert.equal(events.filter((e) => e.type === 'shot' && e.id === 1).length, R.volley);
  m.result = { winner: 0, reason: 'test' };
  assert.deepEqual(orderFire(m, 0, [1], 400, 100), { ok: false, reason: 'ended' });
});

test('a volley: 2 rockets 0.4 s apart, one per order, then 30 s reload; 3 with the Rocket rack (Workshop level 3)', () => {
  const m = setup();
  const t = scorpion(m);
  orderDeploy(m, 0, [1], true);
  run(m, R.deployTime + 0.5);
  assert.ok(orderFire(m, 0, [1], 300, 140).ok);
  const events = run(m, 3);
  const shots = events.filter((e) => e.type === 'shot' && e.id === 1);
  assert.equal(shots.length, 2);
  assert.ok(Math.abs(shots[1].time - shots[0].time - R.volleyGap) < SIM_DT + 1e-9);
  assert.equal(m.stats[0].volleys, 1);
  assert.ok(t.reload > R.reload * (1 - RULES.reloadJitter) - 3 - 1e-9, `reloading ${t.reload}`);
  assert.ok(orderFire(m, 0, [1], 300, 140).ok, 'a new order waits for the reload');
  run(m, 10);
  assert.equal(m.stats[0].volleys, 1, 'not before the reload');
  until(m, () => m.stats[0].volleys === 2, 40);
  // the Rocket rack
  const ws = giveWorkshop(m, 0, { level: 2 });
  assert.equal(volleySize(m, 0), 2);
  assert.ok(orderUpgrade(m, 0).ok);
  run(m, RULES.structure.workshop.rackTime + 1);
  assert.equal(ws.level, 3);
  assert.equal(volleySize(m, 0), 3);
  until(m, () => t.reload === 0 && !t.volley, 40);
  assert.ok(orderFire(m, 0, [1], 300, 140).ok);
  const ev3 = run(m, 3);
  assert.equal(ev3.filter((e) => e.type === 'shot' && e.id === 1).length, 3);
  assert.equal(structureMaxHp(ws), RULES.structure.workshop.hp + RULES.structure.workshop.upgradeHp);
});

test('scatter grows with distance: every rocket lands within spreadBase + spreadPerM x d of the aim point, and they spread', () => {
  const near = [], far = [];
  for (const [d, out] of [[60, near], [300, far]]) {
    for (let seed = 1; seed <= 12; seed++) {
      const m = setup({ seed });
      orderDeploy(m, 0, [1], true);
      run(m, R.deployTime + 0.5);
      orderFire(m, 0, [1], 100 + d, 140);
      for (const e of run(m, 2)) if (e.type === 'shot' && e.id === 1) out.push(Math.hypot(e.to.x - (100 + d), e.to.z - 140));
    }
    for (const r of out) assert.ok(r <= spreadAt(d) + 1e-6, `${r} within ${spreadAt(d)} at ${d} m`);
  }
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  assert.ok(mean(far) > 2 * mean(near), `wider far (${mean(far).toFixed(1)} m) than near (${mean(near).toFixed(1)} m)`);
});

test('splash: units round the landing point take damage falling to 0 at 5 m; buildings take half', () => {
  const m = setup({ extra: [{ id: 2, side: 1, kind: 'heavy', x: 220, z: 140 }] });
  const foe = m.tanks.find((t) => t.id === 2);
  const t = scorpion(m);
  orderDeploy(m, 0, [1], true);
  run(m, R.deployTime + 0.5);
  orderFire(m, 0, [1], 220, 140);
  run(m, 8);
  const lost = RULES.heavy.hp - foe.hp;
  assert.ok(lost > 0 && lost <= 2 * R.damage, `the Bison took ${lost}`);
  // a building: the same rockets on a Workshop do half
  const m2 = setup();
  const ws = giveWorkshop(m2, 1, { prefer: 'front' }); // the fixture's 'behind' site lies past the level's east edge
  m2.tanks[0].x = ws.x - 120; m2.tanks[0].z = ws.z;
  const hp0 = ws.hp;
  orderDeploy(m2, 0, [1], true);
  run(m2, R.deployTime + 0.5);
  assert.ok(orderFire(m2, 0, [1], ws.x, ws.z).ok);
  run(m2, 8);
  const took = hp0 - ws.hp;
  assert.ok(took > 0 && took <= R.volley * R.damage * R.buildingShare + 1e-9, `the Workshop took ${took}`);
  assert.ok(m2.stats[0].artyDamage >= took);
  assert.equal(t.deploy, 2);
});

test('fog: the enemy sees a launcher in the fog only for 6 s from each volley; the deploy event and the wire follow that; nothing leaks before', () => {
  const m = setup({ extra: [{ id: 2, side: 1, kind: 'light', x: 300, z: 140 }] });
  const t = scorpion(m);
  assert.equal(seesTank(m, 1, t), false, 'the launcher stands in the fog for side 1');
  const ids = () => decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 1)))).tanks.map((u) => u.id);
  orderDeploy(m, 0, [1], true);
  const events = run(m, R.deployTime + 0.5);
  const dep = events.find((e) => e.type === 'deploy');
  assert.equal(eventVisibleTo(m, 1, dep), false, 'no deploy news from the fog');
  assert.equal(eventVisibleTo(m, 0, dep), true);
  assert.ok(!ids().includes(1));
  const own = encodeFull(m, 0);
  assert.ok(own.routes[1] && 'reload' in own.routes[1], 'own routes carry the reload');
  assert.ok(!encodeFull(m, 1).routes[1], 'never the enemy\'s');
  orderFire(m, 0, [1], 290, 140);
  const t0 = m.time;
  until(m, () => m.stats[0].volleys === 1, 5);
  assert.equal(seesTank(m, 1, t), true, 'revealed by the volley');
  assert.ok(ids().includes(1));
  const tuple = decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 1)))).tanks.find((u) => u.id === 1);
  assert.equal(tuple.deploy, 2);
  run(m, R.revealTime - (m.time - t0) - 0.5);
  assert.equal(seesTank(m, 1, t), true, 'still within 6 s');
  run(m, 1.5);
  assert.equal(seesTank(m, 1, t), false, 'hidden again after 6 s');
  assert.ok(!ids().includes(1));
});

test('two runs with the same seed agree (rockets draw from the match rng only)', () => {
  const once = () => {
    const m = setup({ seed: 9, extra: [{ id: 2, side: 1, kind: 'heavy', x: 250, z: 150 }] });
    orderFire(m, 0, [1], 250, 150);
    const ev = run(m, 45);
    orderFire(m, 0, [1], 250, 150);
    run(m, 10, ev);
    return JSON.stringify({ shots: ev.filter((e) => e.type === 'shot').map((e) => [e.to.x, e.to.z]), hp: m.tanks.map((t) => [t.id, t.hp]), rng: m.rng() });
  };
  assert.equal(once(), once());
});

test('the wire: protocol 3, the fire and deploy orders parse; bad ones do not', () => {
  assert.equal(PROTOCOL_VERSION, 3); // 3: the tank tuple's serial (Task 9)
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'fire', ids: [1, 2], x: 10.5, z: 20 })), { type: 'fire', ids: [1, 2], x: 10.5, z: 20 });
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'deploy', ids: [3], on: false })), { type: 'deploy', ids: [3], on: false });
  for (const bad of [{ type: 'fire', ids: [1], x: 'a', z: 0 }, { type: 'fire', ids: 'x', x: 1, z: 1 }, { type: 'deploy', ids: [1], on: 'yes' }]) {
    assert.equal(parseClientMessage(JSON.stringify(bad)), null, JSON.stringify(bad));
  }
});

test('the rule bot: upgrades and buys a Scorpion only with the money for both, then fires it at the enemy HQ', () => {
  const m = createMatch(level, nav, { mode: 'duel', seed: 3, opening: false });
  m.tanks = [];
  const ws = giveWorkshop(m, 0);
  const bot = createBot(0, { seed: 5 });
  const orders = (seconds) => {
    const out = [];
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { out.push(...bot.think(m)); m.time += SIM_DT; }
    return out;
  };
  m.time = 300;
  m.money[0] = RULES.structure.workshop.upgradeCost + RULES.cost.artillery - 1;
  assert.ok(!orders(20).some((o) => o.type === 'upgrade'), 'not with money for the upgrade alone');
  m.money[0] = 2000000;
  const up = orders(20).find((o) => o.type === 'upgrade');
  assert.ok(up, 'upgrades with the Scorpion\'s money too');
  ws.level = 2;
  assert.ok(orders(20).some((o) => o.type === 'buy' && o.kind === 'artillery'), 'buys a Scorpion at level 2');
  const s = createTank({ id: 77, side: 0, kind: 'artillery', x: m.hqs[0].x + 30, z: m.hqs[0].z });
  m.tanks.push(s);
  const fire = orders(20).find((o) => o.type === 'fire');
  assert.ok(fire && fire.ids.includes(77), 'fires it');
  assert.ok(Math.hypot(fire.x - m.hqs[1].x, fire.z - m.hqs[1].z) <= 3, 'at the enemy HQ');
  assert.ok(orderFire(m, 0, fire.ids, fire.x, fire.z).ok, 'an order the match takes');
});
