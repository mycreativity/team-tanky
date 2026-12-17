// Story 01: the Scorpion (src/sim/artillery.js). Deploy and fold, auto-fire and manual targets (issue #160; only at what its side sees),
// volleys of 2 (3 with the Rocket rack), scatter that grows with distance, splash, half damage to buildings, the 6 s reveal,
// no fog leak, determinism, the wire and the rule bot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveWorkshop } from './helpers/workshop.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, isManual } from '../src/sim/kinds.js';
import { drainEvents, orderAttack, orderMove, stepMatch } from '../src/sim/match.js';
import { AUTO_EVERY, autoAim, orderAutoFire, orderDeploy, orderFire, spreadAt, volleySize } from '../src/sim/artillery.js';
import { STRUCTURE_ID, orderUpgrade, structureMaxHp } from '../src/sim/structures.js';
import { eventVisibleTo, seesTank, visibleTo } from '../src/sim/vision.js';
import { decodeFull, encodeFull, encodeSnap, parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createSelection } from '../src/input/selection.js';
import { TEXTS, workshopNews } from '../src/ui/moments.js';
import { createBot } from '../src/sim/bot.js';
import { matchBusy } from '../src/sim/combat.js';
import { teacher } from '../tools/ai/teacher.mjs';
import { hqMatch, hqOf } from './helpers/hq.js';

const TEACH = { policy: ({ mask, facts }) => teacher(facts, mask) };

const R = RULES.artillery;
const level = fixtureLevel();
const nav = buildNavGrid(level);

/**
 * A match with only a side-0 Scorpion at (100, 140), its spotter (a side-0 Hare, id 9, at `spot`, null: none; owner, 9 December 2026:
 * it fires only where its side sees now) and whatever `extra` adds.
 */
function setup({ seed = 1, extra = [], spot = [300, 190], grid = nav } = {}) {
  const m = hqMatch(level, grid, { mode: 'duel', seed });
  m.money = [10000000, 10000000]; // 10M (money x1000, issue #32)
  m.tanks = [createTank({ id: 1, side: 0, kind: 'artillery', x: 100, z: 140 })];
  if (spot) m.tanks.push(createTank({ id: 9, side: 0, kind: 'buggy', x: spot[0], z: spot[1] }));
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

test('the kind: manual, bought at a level-2 Workshop, one per side, named Scorpion; the rules are the issue\'s (owner, 9 December: long range only)', () => {
  assert.equal(isManual('artillery'), true);
  assert.equal(isManual('heavy'), false);
  assert.equal(KINDS.artillery.buyAt, 'workshop');
  assert.equal(KINDS.artillery.needLevel, 2);
  assert.deepEqual([R.salvo, R.rackVolley, R.reload, R.damage, R.splash, R.minRange, R.deployTime, R.foldTime, R.revealTime, R.buildingShare],
    [2, 3, 30, 60, 5, 100, 4, 3, 6, 0.5]);
  assert.equal(KINDS.artillery.max, 1);
  const longest = Math.max(...['light', 'heavy', 'buggy'].map((k) => RULES[k].range), RULES.structure.gunTurret.range, RULES.structure.rocketTurret.range, RULES.hq.defence.range);
  assert.ok(R.minRange > longest && R.minRange > Math.max(...Object.values(RULES.vision)), 'long range only: beyond every gun and every vision radius, so it always needs a spotter');
  assert.equal(RULES.vision.artillery, 30);
  assert.ok(R.range >= Math.hypot(level.width, level.depth), 'the whole island is in range');
});

test('[Deploy] unfolds in 4 s, it never fires inside minRange, [Fold] folds in 3 s; a move order folds it first and drops the manual target', () => {
  const m = setup({ extra: [{ id: 2, side: 1, kind: 'light', x: 160, z: 140 }] });
  const t = scorpion(m), events = [];
  assert.equal(t.deploy, 0);
  assert.ok(orderDeploy(m, 0, [1], true).ok);
  const up = until(m, () => t.deploy === 2, 10, events);
  assert.ok(Math.abs(up - R.deployTime) <= 2 * SIM_DT, `deployed in ${up} s`);
  assert.ok(events.some((e) => e.type === 'deploy' && e.on === true));
  run(m, 40, events); // an enemy 60 m away: inside minRange, no auto target
  assert.ok(!events.some((e) => e.type === 'shot' && e.id === 1), 'no shot inside minRange');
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

test('orderFire (owner, 9 December 2026): only at a point its side sees right now, from minRange to the whole island; refused off the island, in the fog, too close, or once ended; a packed one deploys first', () => {
  const m = setup();
  const t = scorpion(m);
  assert.equal(visibleTo(m, 0, 400, 100), false, 'the point is under the fog');
  assert.deepEqual(orderFire(m, 0, [1], 400, 100), { ok: false, reason: 'fog' });
  assert.equal(t.fire, null, 'nothing changes on a refusal');
  assert.deepEqual(orderFire(m, 0, [1], -50, 100), { ok: false, reason: 'island' });
  assert.ok(visibleTo(m, 0, 120, 140), 'a point it sees itself');
  assert.deepEqual(orderFire(m, 0, [1], 120, 140), { ok: false, reason: 'range' }, 'inside minRange');
  assert.deepEqual(orderFire(m, 1, [1], 300, 140), { ok: false, reason: 'invalid' }, 'not the enemy\'s');
  assert.deepEqual(orderFire(m, 0, [1], NaN, 100), { ok: false, reason: 'island' });
  // The fog memory does not count: seen a moment ago is not seen now.
  const spotter = m.tanks.find((k) => k.id === 9);
  spotter.x = 120; spotter.z = 230;
  assert.deepEqual(orderFire(m, 0, [1], 300, 140), { ok: false, reason: 'fog' }, 'the spotter drove off');
  spotter.x = 300; spotter.z = 190;
  assert.deepEqual(orderFire(m, 0, [1], 300, 140), { ok: true, ids: [1] });
  assert.equal(t.wantDeploy, true);
  const events = run(m, R.deployTime + 2);
  assert.ok(events.some((e) => e.type === 'deploy' && e.on), 'deployed on its own for the order');
  assert.equal(events.filter((e) => e.type === 'shot' && e.id === 1).length, R.salvo);
  m.result = { winner: 0, reason: 'test' };
  assert.deepEqual(orderFire(m, 0, [1], 300, 140), { ok: false, reason: 'ended' });
});

test('a pending fire point that falls back into the fog before the volley is dropped (no firing blind): fireLost, told to its side only', () => {
  const m = setup();
  const t = scorpion(m), spotter = m.tanks.find((k) => k.id === 9);
  assert.ok(orderFire(m, 0, [1], 300, 140).ok);
  run(m, 1); // unfolding
  spotter.hp = 0; // its spotter is gone
  const events = run(m, R.deployTime + 2);
  const lost = events.find((e) => e.type === 'fireLost');
  assert.ok(lost && lost.id === 1 && lost.side === 0);
  assert.equal(t.fire, null);
  assert.ok(!events.some((e) => e.type === 'shot' && e.id === 1), 'no rocket at a point nobody sees');
  assert.equal(eventVisibleTo(m, 0, lost), true);
  assert.equal(eventVisibleTo(m, 1, lost), false, 'the enemy is not told');
  // a volley already flying goes on when the point fogs
  spotter.hp = RULES.buggy.hp;
  until(m, () => t.deploy === 2 && t.reload === 0, 10);
  assert.ok(orderFire(m, 0, [1], 300, 140).ok);
  until(m, () => !!t.volley, 10);
  spotter.hp = 0;
  const ev2 = run(m, 2);
  assert.equal(ev2.filter((e) => e.type === 'shot' && e.id === 1).length, R.salvo - 1, 'the rest of the volley');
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
  assert.ok(Math.abs(shots[1].time - shots[0].time - R.salvoGap) < SIM_DT + 1e-9);
  assert.equal(m.stats[0].volleys, 1);
  assert.ok(t.reload > R.reload * (1 - RULES.reloadJitter) - 3 - 1e-9, `reloading ${t.reload}`);
  assert.ok(orderFire(m, 0, [1], 300, 140).ok, 'a new order waits for the reload');
  run(m, 10);
  assert.equal(m.stats[0].volleys, 1, 'not before the reload');
  until(m, () => m.stats[0].volleys === 2, 40);
  assert.deepEqual(t.fire, { x: 300, z: 140 }, 'a ground target holds across volleys');
  assert.ok(orderAutoFire(m, 0, [1]).ok); // nothing else in sight: auto-fire has no target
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
  for (const [d, out] of [[110, near], [330, far]]) {
    for (let seed = 1; seed <= 12; seed++) {
      const m = setup({ seed, spot: [100 + d, 200] });
      scorpion(m).reload = R.deployTime + 1; // its Hare sees the enemy HQ at 330 m: no auto-fire before the order
      orderDeploy(m, 0, [1], true);
      run(m, R.deployTime + 0.5);
      orderFire(m, 0, [1], 100 + d, 140);
      for (const e of run(m, 2)) if (e.type === 'shot' && e.id === 1) out.push(Math.hypot(e.to.x - (100 + d), e.to.z - 140));
    }
    for (const r of out) assert.ok(r <= spreadAt(d) + 1e-6, `${r} within ${spreadAt(d)} at ${d} m`);
  }
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  assert.ok(mean(far) > 1.6 * mean(near), `wider far (${mean(far).toFixed(1)} m) than near (${mean(near).toFixed(1)} m)`);
});

test('splash: units round the landing point take damage falling to 0 at 5 m; buildings take half', () => {
  const m = setup({ extra: [{ id: 2, side: 1, kind: 'heavy', x: 220, z: 140 }], spot: [220, 220] });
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
  m2.tanks[1].x = ws.x - 70; m2.tanks[1].z = ws.z; // the spotter (out of its machine gun's reach)
  const hp0 = ws.hp;
  orderDeploy(m2, 0, [1], true);
  run(m2, R.deployTime + 0.5);
  assert.ok(orderFire(m2, 0, [1], ws.x, ws.z).ok);
  run(m2, 8);
  const took = hp0 - ws.hp;
  assert.ok(took > 0 && took <= R.salvo * R.damage * R.buildingShare + 1e-9, `the Workshop took ${took}`);
  assert.ok(m2.stats[0].artyDamage >= took);
  assert.equal(t.deploy, 2);
});

test('fog: the enemy sees a launcher in the fog only for 6 s from each volley; the deploy event and the wire follow that; nothing leaks before', () => {
  const m = setup({ extra: [{ id: 2, side: 1, kind: 'light', x: 300, z: 140 }], spot: [290, 215] });
  const t = scorpion(m);
  assert.equal(seesTank(m, 1, t), false, 'the launcher stands in the fog for side 1');
  const ids = () => decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 1)))).tanks.map((u) => u.id);
  t.reload = R.deployTime + 1; // not loaded yet: no auto-fire at the Jackal before the checks below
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
    const m = setup({ seed: 9, extra: [{ id: 2, side: 1, kind: 'heavy', x: 250, z: 150 }], spot: [250, 230] });
    orderFire(m, 0, [1], 250, 150);
    const ev = run(m, 45);
    orderFire(m, 0, [1], 250, 150);
    run(m, 10, ev);
    return JSON.stringify({ shots: ev.filter((e) => e.type === 'shot').map((e) => [e.to.x, e.to.z]), hp: m.tanks.map((t) => [t.id, t.hp]), rng: m.rng() });
  };
  assert.equal(once(), once());
});

test('matchBusy (the sandbox sleeps when nothing changes): a resting Scorpion is still; its unfold, fold, volley and reload are busy only while they run', () => {
  const m = setup({ spot: [220, 220] });
  m.mode = 'sandbox';
  const t = scorpion(m);
  until(m, () => !matchBusy(m), 10); // the pod settles at rest (heading + PI) and stays there
  assert.equal(matchBusy(m), false, 'packed, at rest: still');
  run(m, 1);
  assert.equal(matchBusy(m), false, 'and stays still');
  orderDeploy(m, 0, [1], true);
  assert.equal(matchBusy(m), true, 'a deploy wanted');
  stepMatch(m);
  assert.equal(matchBusy(m), true, 'unfolding');
  until(m, () => t.deploy === 2, 10);
  assert.equal(matchBusy(m), false, 'deployed, loaded, no order: still (the pod holds where it is)');
  orderFire(m, 0, [1], 220, 140);
  assert.equal(matchBusy(m), true, 'a manual target');
  until(m, () => !t.volley && t.reload > 0, 20);
  assert.ok(orderAutoFire(m, 0, [1]).ok); // [Auto]: nothing in sight to fire at
  assert.equal(matchBusy(m), true, 'reloading');
  assert.ok(until(m, () => !matchBusy(m), R.reload * 2) < R.reload * 2, 'still again once the shells landed and it reloaded');
  m.tanks.push(createTank({ id: 2, side: 1, kind: 'heavy', x: 220, z: 150 })); // an enemy it sees in range (it drove in: the page steps)
  t.reload = 5; run(m, AUTO_EVERY + SIM_DT); // the cached auto pick (artillery.js autoPoint) sees it; reloading, no volley
  assert.equal(t.autoPick?.id, 2);
  t.reload = 0;
  assert.equal(matchBusy(m), true, 'an auto-fire target keeps the page awake');
  m.tanks.pop();
  run(m, AUTO_EVERY + SIM_DT);
  assert.equal(matchBusy(m), false, 'gone: still again');
  assert.equal(t.reload, 0);
  orderDeploy(m, 0, [1], false);
  stepMatch(m);
  assert.equal(matchBusy(m), true, 'folding');
  assert.ok(until(m, () => !matchBusy(m), 10) < 10, 'packed and the pod back at rest: still');
  assert.equal(t.deploy, 0);
});

test('the wire: protocol 9, the fire (a point or a target) and deploy orders parse; bad ones do not', () => {
  assert.equal(PROTOCOL_VERSION, 9); // 3: the tank tuple's serial (Task 9); 4: fire only at seen ground (story 01); 5: snaps send routes, structures and build queues only on a change (issue #114); 6: the lob flag (#139); 7: auto-fire and target ids (#160); 8: the tank tuple's rank (#169); 9: the HQ as a building (#232)
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'fire', ids: [1, 2], x: 10.5, z: 20 })), { type: 'fire', ids: [1, 2], x: 10.5, z: 20 });
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'fire', ids: [1], target: 7 })), { type: 'fire', ids: [1], target: 7 });
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'fire', ids: [1], target: STRUCTURE_ID })), { type: 'fire', ids: [1], target: STRUCTURE_ID }, 'a building');
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'deploy', ids: [3], on: false })), { type: 'deploy', ids: [3], on: false });
  for (const bad of [{ type: 'fire', ids: [1], x: 'a', z: 0 }, { type: 'fire', ids: 'x', x: 1, z: 1 }, { type: 'fire', ids: [1], target: 1.5 }, { type: 'deploy', ids: [1], on: 'yes' }]) {
    assert.equal(parseClientMessage(JSON.stringify(bad)), null, JSON.stringify(bad));
  }
});

test('the bot\'s teacher (story 01, schema version 2): upgrades from minute 7 with a Hare, buys a Scorpion at level 2, deploys it with the enemy HQ in sight (issue #160: it then fires by itself); the Rocket rack only with one', () => {
  const m = hqMatch(level, nav, { mode: 'duel', seed: 3 });
  m.tanks = [];
  const ws = giveWorkshop(m, 0);
  const bot = createBot(0, { seed: 5, ...TEACH });
  const orders = (seconds) => {
    const out = [];
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { out.push(...bot.think(m)); m.time += SIM_DT; }
    return out;
  };
  m.time = 200;
  m.money[0] = 2000000;
  assert.ok(!orders(20).some((o) => o.type === 'upgrade'), 'not before minute 4 (the mask)');
  m.time = 300;
  m.tanks.push(createTank({ id: 70, side: 0, kind: 'buggy', x: hqOf(m, 0).x - 12, z: hqOf(m, 0).z }));
  assert.ok(!orders(10).some((o) => o.type === 'upgrade'), 'not before minute 7 (UPGRADE_AT: earlier cost base kills)');
  m.tanks = m.tanks.filter((t) => t.id !== 70);
  m.time = 430;
  assert.ok(!orders(10).some((o) => o.type === 'upgrade'), 'not without a Hare to spot for it (it fires only at what its side sees)');
  m.tanks.push(createTank({ id: 70, side: 0, kind: 'buggy', x: hqOf(m, 0).x - 12, z: hqOf(m, 0).z }));
  m.money[0] = RULES.structure.workshop.upgradeCost - 1;
  assert.ok(!orders(10).some((o) => o.type === 'upgrade'), 'not without the money');
  m.money[0] = 2000000;
  const up = orders(10).find((o) => o.type === 'upgrade');
  assert.ok(up && up.why === 'upgrade', 'upgrades for the Scorpion');
  ws.level = 2;
  assert.ok(orders(10).some((o) => o.type === 'buy' && o.kind === 'artillery'), 'buys a Scorpion at level 2');
  const s = createTank({ id: 77, side: 0, kind: 'artillery', x: hqOf(m, 0).x + 30, z: hqOf(m, 0).z });
  m.tanks.push(s);
  const volley = () => orders(10).find((o) => o.why === 'volley');
  assert.equal(volley(), undefined, 'nothing to fire at: the enemy HQ is in the fog (owner, 9 December 2026)');
  const foeHq = hqOf(m, 1);
  m.tanks.push(createTank({ id: 78, side: 0, kind: 'buggy', x: foeHq.x - 60, z: foeHq.z })); // its Hare sees the enemy HQ
  const out = orders(10), dep = out.find((o) => o.why === 'volley');
  assert.ok(dep && dep.type === 'deploy' && dep.on === true && dep.ids.includes(77), 'fire_volley deploys it');
  assert.ok(!out.some((o) => o.type === 'fire'), 'no manual target: it fires by itself');
  assert.ok(orderDeploy(m, 0, dep.ids, true).ok, 'an order the match takes');
  s.deploy = 2; s.unfold = 1; s.wantDeploy = false;
  assert.equal(autoAim(m, s)?.id, foeHq.id, 'deployed, auto-fire aims at the enemy HQ (nothing else seen)');
  const later = orders(30);
  assert.ok(!later.some((o) => o.why === 'volley'), 'not again once deployed');
  assert.ok(later.some((o) => o.type === 'upgrade' && o.why === 'rack'), 'the Rocket rack once it has a Scorpion (UPGRADE_RETRY after the upgrade)');
});

test('the bot\'s spotter (story 01, story 04 scout): with a Scorpion its Hare holds in front of the enemy HQ, where the volleys land; without one it tours', async () => {
  const { baseOf } = await import('../src/sim/match.js');
  const watch = (withScorpion) => {
    const m = hqMatch(level, nav, { mode: 'duel', seed: 3 });
    const home = baseOf(level, 0), foe = baseOf(level, 1);
    m.tanks = [createTank({ id: 5, side: 0, kind: 'buggy', x: home.x + 15, z: home.z })];
    if (withScorpion) m.tanks.push(createTank({ id: 6, side: 0, kind: 'artillery', x: home.x + 10, z: home.z + 8 }));
    const bot = createBot(0, { seed: 5, policy: () => 0 }); // the macro waits: no `scout` action sends the Hare
    for (let i = 0; i < Math.round(8 / SIM_DT); i++) {
      const o = bot.think(m).find((k) => k.type === 'move' && k.ids.includes(5));
      if (o) {
        const d = Math.hypot(foe.x - home.x, foe.z - home.z), front = { x: foe.x - (foe.x - home.x) / d * 70, z: foe.z - (foe.z - home.z) / d * 70 };
        return Math.hypot(o.x - front.x, o.z - front.z);
      }
      m.time += SIM_DT;
    }
    return null;
  };
  const off = watch(true);
  assert.ok(off !== null && off <= 15, `the spotter goes to the point 70 m in front of the enemy HQ (${off} m off)`);
  assert.equal(watch(false), null, 'no Scorpion: the Hare waits for the macro\'s `scout`');
});

test('one Scorpion a side (owner, 9 December 2026): a second is refused \'max\' while one is queued, waiting or alive; the buy button says "Max 1"', async () => {
  const { orderBuy, ownedCount } = await import('../src/sim/match.js');
  const { buyStateInto, lockNote, ownedOf } = await import('../src/ui/buy_panel.js');
  const m = hqMatch(level, nav, { mode: 'duel', seed: 3 });
  m.tanks = [];
  m.money = [10000000, 10000000];
  giveWorkshop(m, 0, { level: 2 });
  assert.ok(orderBuy(m, 0, 'artillery').ok);
  assert.equal(ownedCount(m, 0, 'artillery'), 1);
  assert.deepEqual(orderBuy(m, 0, 'artillery'), { ok: false, reason: 'max' }, 'one queued');
  const money = m.money[0];
  run(m, RULES.buildTime.artillery + 1);
  assert.equal(m.money[0] >= money, true, 'nothing paid for the refusal');
  assert.equal(ownedCount(m, 0, 'artillery'), 1, 'built: waiting or out');
  assert.deepEqual(orderBuy(m, 0, 'artillery'), { ok: false, reason: 'max' });
  const ws = m.structures.find((k) => k.kind === 'workshop');
  ws.build.queue.length = 0; ws.build.ready.length = 0; // as if it drove out
  m.tanks = []; // it did: only the one below is alive
  const t = createTank({ id: 50, side: 0, kind: 'artillery', x: 100, z: 140 });
  m.tanks.push(t);
  assert.deepEqual(orderBuy(m, 0, 'artillery'), { ok: false, reason: 'max' }, 'one alive');
  t.hp = 0;
  assert.ok(orderBuy(m, 0, 'artillery').ok, 'lost: the next one may be bought');
  // the page
  const units = [{ id: 5, side: 0, kind: 'artillery', hp: 90 }];
  assert.equal(ownedOf('artillery', units, 0), 1);
  assert.equal(ownedOf('artillery', [], 0, null, { queue: ['artillery'], ready: 0 }), 1, 'queued at the Workshop');
  assert.equal(buyStateInto(5000000, 2, 'artillery', {}, 0, 2, true, 1).state, 'locked');
  assert.equal(lockNote('artillery', 2, true, 1), 'Max 1');
  assert.equal(lockNote('artillery', 1, true, 1), 'Needs Workshop upgrade', 'the Workshop first');
  assert.equal(buyStateInto(5000000, 2, 'artillery', {}, 0, 2, true, 0).state, 'ready');
});

test('the page\'s aim check (ui/aim.js) says what the sim refuses, from its own vision only; the refusal lines; the min-range rings', async () => {
  const { aimRefusal, aimRings, AIM_NOTES } = await import('../src/ui/aim.js');
  const { workshopNews, TEXTS } = await import('../src/ui/moments.js');
  const m = setup();
  const aimed = [scorpion(m)];
  for (const [x, z] of [[400, 100], [-50, 100], [120, 140], [300, 140]]) {
    const r = orderFire(setup(), 0, [1], x, z);
    assert.equal(aimRefusal(m, 0, aimed, x, z), r.ok ? null : r.reason, `(${x}, ${z})`);
  }
  // an enemy unit standing at the point adds nothing: only the side's own viewers count
  m.tanks.push(createTank({ id: 3, side: 1, kind: 'light', x: 400, z: 100 }));
  assert.equal(aimRefusal(m, 0, aimed, 400, 100), 'fog');
  assert.match(AIM_NOTES.fog, /Scout it first/);
  assert.match(AIM_NOTES.range, new RegExp(`${R.minRange} m`));
  assert.deepEqual(aimRings(aimed), [{ x: 100, z: 140, r: R.minRange }]);
  assert.equal(workshopNews([{ type: 'fireLost', id: 1, side: 0, x: 0, z: 0 }], 0), 'fireLost');
  assert.match(TEXTS.lines.fireLost, /lost from sight/);
});

// Issue #160: auto-fire when deployed, a tapped target, [Auto].
/** A Scorpion stood up at once (deployed, loaded, the pod at rest), its Hare at (260, 190) and these side-1 units (an own nav grid: wrecks block it). */
function deployedScene(extra, seed = 1) {
  const m = setup({ seed, spot: [260, 190], extra, grid: buildNavGrid(level) });
  const t = scorpion(m);
  t.deploy = 2; t.unfold = 1;
  return { m, t, unit: (id) => m.tanks.find((k) => k.id === id) };
}
const GROUPS = [ // two Jackals 2 m apart (100K + 100K x 0.6), and a Bison with a Jackal 3 m from it (250K + 100K x 0.4): the Bison's point is worth more
  { id: 2, side: 1, kind: 'light', x: 260, z: 120 }, { id: 3, side: 1, kind: 'light', x: 262, z: 120 },
  { id: 4, side: 1, kind: 'heavy', x: 200, z: 230 }, { id: 5, side: 1, kind: 'light', x: 203, z: 230 },
];
const shotsOf = (events) => events.filter((e) => e.type === 'shot' && e.id === 1);

test('auto-fire (issue #160): deployed with no manual target it fires at the highest-scoring seen point in range, no order needed', () => {
  const { m, t, unit } = deployedScene(GROUPS);
  for (const id of [2, 3, 4, 5]) assert.ok(visibleTo(m, 0, unit(id).x, unit(id).z), `its side sees ${id}`);
  assert.equal(autoAim(m, t).id, 4, 'the Bison with a Jackal beside it, not the pair of Jackals');
  const at = (u) => ({ x: u.x, z: u.z });
  let launched = null;
  const events = [];
  until(m, () => { if (t.volley && !launched) launched = { x: t.volley.x, z: t.volley.z, bison: at(unit(4)) }; return !!launched; }, 5, events);
  assert.ok(launched, 'a volley without any order');
  assert.deepEqual({ x: launched.x, z: launched.z }, launched.bison, 'at the Bison where it stood at launch');
  for (const e of shotsOf(events)) assert.ok(Math.hypot(e.to.x - launched.x, e.to.z - launched.z) <= spreadAt(Math.hypot(launched.x - t.x, launched.z - t.z)) + 1e-6);
  assert.equal(m.stats[0].volleys, 1);
  // the price decides: two Jackals alone are worth less than one Bison alone
  const two = deployedScene([GROUPS[0], GROUPS[1], { ...GROUPS[2], x: 200, z: 230 }]);
  assert.equal(autoAim(two.m, two.t).id, 4);
  // a tie goes to the nearest point, then the lowest id
  const tie = deployedScene([{ id: 6, side: 1, kind: 'light', x: 262, z: 120 }, { id: 7, side: 1, kind: 'light', x: 200, z: 230 }]);
  assert.equal(autoAim(tie.m, tie.t).id, 7, 'equal value: the nearer one');
  const same = deployedScene([{ id: 8, side: 1, kind: 'light', x: 200, z: 230 }, { id: 7, side: 1, kind: 'light', x: 200, z: 230 }]);
  assert.equal(autoAim(same.m, same.t).id, 7, 'equal value and distance: the lower id');
  // buildings count at their price: the enemy HQ at RULES.artillery.hqValue
  const hq = deployedScene([]);
  hq.m.tanks.find((k) => k.id === 9).x = hqOf(hq.m, 1).x - 60; // the Hare sees the enemy HQ
  assert.equal(autoAim(hq.m, hq.t).id, hqOf(hq.m, 1).id);
  assert.ok(R.hqValue > 0 && R.hqValue > RULES.cost.artillery, 'the HQ outweighs any single unit');
});

test('auto-fire never fires packed, deploying or folding (issue #160)', () => {
  const { m, t } = deployedScene(GROUPS);
  t.deploy = 0; t.unfold = 0;
  assert.equal(shotsOf(run(m, 3)).length, 0, 'packed: no shot, though targets are in range');
  assert.equal(t.deploy, 0, 'and it does not unfold by itself');
  orderDeploy(m, 0, [1], true);
  const events = [];
  until(m, () => t.deploy === 2, 10, events);
  assert.equal(shotsOf(events).length, 0, 'none while deploying');
  until(m, () => m.stats[0].volleys === 1 && !t.volley, 6);
  assert.equal(m.stats[0].volleys, 1, 'deployed: it fires');
  orderDeploy(m, 0, [1], false);
  assert.equal(t.deploy, 3);
  t.reload = 0;
  const fold = [];
  until(m, () => t.deploy === 0, 10, fold);
  assert.equal(shotsOf(fold).length, 0, 'none while folding, loaded or not');
  assert.equal(m.stats[0].volleys, 1);
});

test('auto-fire only aims at a point its side sees now, from minRange to range, on the island (issue #160)', () => {
  const fog = deployedScene([{ id: 2, side: 1, kind: 'heavy', x: 260, z: 260 }]);
  assert.equal(visibleTo(fog.m, 0, 260, 260), false);
  assert.equal(autoAim(fog.m, fog.t), null, 'in the fog');
  assert.equal(shotsOf(run(fog.m, 6)).length, 0);
  const near = deployedScene([{ id: 2, side: 1, kind: 'heavy', x: 160, z: 140 }]);
  near.m.tanks.find((k) => k.id === 9).x = 170; near.m.tanks.find((k) => k.id === 9).z = 150;
  assert.ok(visibleTo(near.m, 0, 160, 140));
  assert.equal(autoAim(near.m, near.t), null, 'nearer than minRange');
  const far = deployedScene([{ id: 2, side: 1, kind: 'heavy', x: 260, z: 120 }]);
  const range = R.range;
  try { R.range = 150; assert.equal(autoAim(far.m, far.t), null, 'beyond range'); } finally { R.range = range; }
  assert.equal(autoAim(far.m, far.t).id, 2);
  const off = deployedScene([{ id: 2, side: 1, kind: 'heavy', x: -20, z: 140 }]);
  off.m.tanks.find((k) => k.id === 9).x = 20; off.m.tanks.find((k) => k.id === 9).z = 140;
  assert.ok(visibleTo(off.m, 0, -20, 140), 'seen, but off the island');
  assert.equal(autoAim(off.m, off.t), null, 'off the island');
});

test('the target choice draws nothing from match.rng; two runs with the same seed fire the same volleys (issue #160)', () => {
  const { m, t } = deployedScene(GROUPS, 5);
  const probe = hqMatch(level, nav, { mode: 'duel', seed: 5 });
  for (let i = 0; i < 20; i++) autoAim(m, t);
  assert.equal(m.rng(), probe.rng(), 'autoAim took no draw');
  const once = () => {
    const s = deployedScene(GROUPS, 7);
    const ev = run(s.m, 40);
    return JSON.stringify({ shots: shotsOf(ev).map((e) => [e.time, e.to.x, e.to.z]), hp: s.m.tanks.map((k) => [k.id, k.hp]), rng: s.m.rng() });
  };
  const a = once();
  assert.ok(JSON.parse(a).shots.length >= 2, 'it fired');
  assert.equal(a, once());
});

test('a tapped enemy unit is the manual target: each volley at its position at launch; dead or out of sight, back to auto (issue #160)', () => {
  const { m, t, unit } = deployedScene(GROUPS);
  assert.deepEqual(orderFire(m, 0, [1], 0, 0, 2), { ok: true, ids: [1] });
  assert.deepEqual([t.fire.id, t.fire.kind], [2, 'light']);
  const jackal = unit(2);
  jackal.x = 255; jackal.z = 118; jackal.prevX = 255; jackal.prevZ = 118; // it moved after the tap
  until(m, () => !!t.volley, 5);
  assert.deepEqual({ x: t.volley.x, z: t.volley.z }, { x: jackal.x, z: jackal.z }, 'at the Jackal where it is at launch, not the Bison');
  until(m, () => !t.volley, 5);
  assert.equal(t.fire?.id, 2, 'it holds across volleys');
  // out of sight: dropped ('fireLost' to its side, at the point where its side last saw it: no fog leak), back to auto
  const last = { x: jackal.x, z: jackal.z };
  jackal.x = 260; jackal.z = 260; jackal.prevX = 260; jackal.prevZ = 260;
  const ev = run(m, SIM_DT);
  assert.equal(t.fire, null);
  const lost = ev.find((e) => e.type === 'fireLost' && e.id === 1);
  assert.ok(lost);
  assert.deepEqual({ x: lost.x, z: lost.z }, last, 'where it was last seen');
  assert.notDeepEqual({ x: lost.x, z: lost.z }, { x: jackal.x, z: jackal.z }, 'not where the hidden Jackal is now');
  assert.equal(eventVisibleTo(m, 1, lost), false, 'and not told to the enemy');
  assert.equal(autoAim(m, t).id, 4, 'auto-fire picks again');
  // destroyed: dropped too, with 'fireEnded' (no position) to its side
  assert.ok(orderFire(m, 0, [1], 0, 0, 3).ok);
  unit(3).hp = 0;
  const ev2 = run(m, SIM_DT);
  assert.equal(t.fire, null, 'the target died: back to auto');
  const ended = ev2.find((e) => e.type === 'fireEnded');
  assert.deepEqual(ended && { ...ended, time: 0 }, { time: 0, type: 'fireEnded', id: 1, side: 0, reason: 'destroyed' });
  assert.equal(eventVisibleTo(m, 0, ended), true);
  assert.equal(eventVisibleTo(m, 1, ended), false);
  // out of range: dropped with 'fireEnded' too
  assert.ok(orderFire(m, 0, [1], 0, 0, 5).ok);
  unit(5).x = 150; unit(5).z = 160; unit(5).prevX = 150; unit(5).prevZ = 160; // inside minRange, still seen
  assert.ok(visibleTo(m, 0, 150, 160));
  const ev3 = run(m, SIM_DT);
  assert.equal(t.fire, null);
  assert.equal(ev3.find((e) => e.type === 'fireEnded')?.reason, 'range');
  assert.equal(TEXTS.lines.fireEnded, 'Scorpion target gone: back on Auto');
  assert.equal(workshopNews([ended], 0), 'fireEnded');
  // a tapped target must be a live enemy its side sees now; else 'fog' (no tell whether the id exists)
  for (const id of [2, 9, 1, 3, 12345]) assert.deepEqual(orderFire(m, 0, [1], 0, 0, id), { ok: false, reason: 'fog' }, `target ${id}`);
  unit(4).x = 150; unit(4).z = 150;
  assert.deepEqual(orderFire(m, 0, [1], 0, 0, 4), { ok: false, reason: 'range' });
});

test('a tapped ground point is the manual target: it holds across volleys until [Auto] (issue #160)', () => {
  const m = setup();
  const t = scorpion(m);
  t.deploy = 2; t.unfold = 1;
  assert.equal(autoAim(m, t), null, 'nothing in sight');
  assert.ok(orderFire(m, 0, [1], 300, 140).ok);
  const ev = [];
  until(m, () => m.stats[0].volleys === 2, 45, ev);
  assert.deepEqual(t.fire, { x: 300, z: 140 }, 'still the target after two volleys');
  for (const e of shotsOf(ev)) assert.ok(Math.hypot(e.to.x - 300, e.to.z - 140) <= spreadAt(200) + 1e-6);
  assert.deepEqual(orderAutoFire(m, 0, [1]), { ok: true });
  assert.equal(t.fire, null);
  run(m, 40);
  assert.equal(m.stats[0].volleys, 2, 'on auto with nothing in sight: no more volleys');
  assert.deepEqual(orderAutoFire(m, 1, [1]), { ok: false, reason: 'invalid' }, 'not the enemy\'s');
});

test('a tap with a Scorpion selected (issue #160): packed, the ground is a move; deploying or deployed, the ground or an enemy is its target', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const u = (id, side, kind, sx, sy, extra = {}) => ({ id, side, kind, x: sx, z: sy, sx, sy, hp: 100, ...extra });
  const s = u(1, 0, 'artillery', 100, 100, { deploy: 0 }), jackal = u(2, 0, 'light', 300, 100), foe = u(5, 1, 'heavy', 500, 500);
  const units = [s, jackal, foe], ground = { x: 900, y: 0, z: 700 };
  const tap = (x, y, now) => sel.tap({ x, y, units, side: 0, screenOf: (k) => ({ x: k.sx, y: k.sy }), visibleIds: units.map((k) => k.id), ground, now });
  assert.deepEqual(tap(100, 100, 0), { select: [1] });
  assert.deepEqual(tap(800, 800, 1000), { move: { ids: [1], x: 900, z: 700 } }, 'packed: a move order');
  assert.equal(tap(500, 500, 2000), null, 'packed: an enemy tap does nothing (no gun)');
  for (const deploy of [1, 2]) {
    s.deploy = deploy;
    assert.deepEqual(tap(800, 800, 3000 + deploy * 1000), { fire: { ids: [1], x: 900, z: 700 } }, `deploy ${deploy}: the ground is its target`);
    assert.deepEqual(tap(500, 500, 3500 + deploy * 1000), { fire: { ids: [1], target: 5 } }, `deploy ${deploy}: the enemy is its target`);
  }
  s.deploy = 3;
  assert.deepEqual(tap(800, 800, 6000), { move: { ids: [1], x: 900, z: 700 } }, 'folding: a move, as packed');
  s.deploy = 2;
  sel.set([1, 2]);
  assert.deepEqual(tap(800, 800, 7000), { move: { ids: [2], x: 900, z: 700 }, fire: { ids: [1], x: 900, z: 700 } }, 'with a Jackal: it drives, the Scorpion aims');
  assert.deepEqual(tap(500, 500, 8000), { attack: { ids: [2], target: 5 }, fire: { ids: [1], target: 5 } });
});

test('the wire (issue #160): the own routes carry the manual target, the enemy\'s full and snap never do', () => {
  const { m, t } = deployedScene(GROUPS);
  assert.ok(orderFire(m, 0, [1], 0, 0, 4).ok);
  run(m, 2 * SIM_DT);
  assert.deepEqual(encodeFull(m, 0).routes[1].fire, { id: 4, kind: 'heavy' });
  m.tanks[0].revealUntil = m.time + 5; // even while the enemy sees the launcher
  const enemy = [JSON.stringify(encodeFull(m, 1)), JSON.stringify(encodeSnap(m, [], 0, 1))];
  for (const text of enemy) {
    assert.ok(!/"fire"/.test(text), 'no fire field for the enemy');
    assert.ok(!JSON.parse(text).routes?.[1] && !JSON.parse(text).routesChanged?.[1], 'no route of the enemy\'s Scorpion');
  }
  assert.ok(decodeFull(JSON.parse(enemy[0])).tanks.some((k) => k.id === 1), 'the enemy does see the launcher itself');
  assert.ok(orderAutoFire(m, 0, [1]).ok);
  assert.equal(encodeFull(m, 0).routes[1].fire, null, 'auto: null');
  t.fire = { x: 300.123, z: 140.456 };
  assert.deepEqual(encodeFull(m, 0).routes[1].fire, { x: 300.12, z: 140.46 });
});

test('the auto pick (issue #160): at most every AUTO_EVERY s, the pod pre-aims while it reloads, and once loaded the pick holds until the volley', () => {
  const { m, t, unit } = deployedScene([{ id: 2, side: 1, kind: 'light', x: 260, z: 120 }]);
  t.reload = 6;
  run(m, 0.1);
  const pick = t.autoPick;
  assert.equal(pick.id, 2);
  assert.ok(pick.next > m.time && pick.next - m.time <= AUTO_EVERY + 1e-9, 'the next pick within AUTO_EVERY s');
  run(m, 0.1);
  assert.equal(t.autoPick, pick, 'not picked again before AUTO_EVERY');
  run(m, 3);
  const want = Math.atan2(unit(2).z - t.z, unit(2).x - t.x), off = Math.atan2(Math.sin(t.turret - want), Math.cos(t.turret - want));
  assert.ok(t.reload > 0 && Math.abs(off) <= 0.05, 'the pod pre-aimed while reloading');
  // loaded: the pick made then is kept while it turns, though a richer target shows up
  t.reload = 0; t.turret = want + Math.PI; // the pod has to swing round: about 2.6 s
  run(m, SIM_DT);
  assert.equal(t.autoPick.id, 2);
  m.tanks.push(createTank({ id: 4, side: 1, kind: 'heavy', x: 200, z: 230 }));
  assert.equal(autoAim(m, t).id, 4, 'the Bison is worth more now');
  until(m, () => !!t.volley, 5);
  assert.deepEqual({ x: t.volley.x, z: t.volley.z }, { x: unit(2).x, z: unit(2).z }, 'the volley at the pick kept since it was loaded');
  until(m, () => !t.volley, 5);
  run(m, AUTO_EVERY + SIM_DT);
  assert.equal(t.autoPick.id, 4, 'the next volley picks again');
});
