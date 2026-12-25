import './helpers/old_opening.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { SIM_DT, bodyRadius, createTank } from '../src/sim/drive.js';
import { orderAttack } from '../src/sim/combat.js';
import { orderDeploy } from '../src/sim/deploy.js';
import { orderDrone } from '../src/sim/uav.js';
import { targetOf } from '../src/sim/hq.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS } from '../src/sim/kinds.js';
import { drainEvents, orderBuy, orderMove, spawnSpot, stepMatch } from '../src/sim/match.js';
import { buildBusy, pendingCount } from '../src/sim/build.js';
import { doorPlane, doorWanted } from '../src/sim/doors.js';
import { finishedOf } from '../src/sim/structures.js';
import { unitNumber } from '../src/sim/unit_numbers.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';
import { buyStateInto, pendingOf, queueInfoInto } from '../src/ui/buy_panel.js';
import { stepUntil } from './helpers/queue.js';
import { beside, hqMatch } from './helpers/hq.js';
import { giveTankWorks, giveWorkshop } from './helpers/workshop.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });

/** A duel with a finished HQ and wheeled extension a side and the start tanks beside them; plenty of money. */
const fresh = (opts = {}) => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, ...opts });
  for (const side of [0, 1]) giveWorkshop(m, side);
  m.money = [1e7, 1e7];
  return m;
};
const shop = (m, side) => finishedOf(m, side, 'extWheeled');
const live = (m, side) => m.tanks.filter((t) => t.side === side && t.hp > 0);
const exiting = (m, side) => m.tanks.find((t) => t.side === side && t.exit);
const wire = (msg) => JSON.parse(JSON.stringify(msg));

test('RULES: build times (0.6 times the old ones, issue #297) and a queue of 5', () => {
  assert.deepEqual(RULES.buildTime, { light: 5, heavy: 9, buggy: 3, mortar: 4, lynx: 5, artillery: 12, howitzer: 8, breaker: 13, airdefence: 9, dragonfly: 9, atgm: 5, uav: 8, laser: 3, bomber: 8, radar: 7, raider: 4, picket: 4, superheavy: 30 }); // dragonfly: the sandbox-only trial (issue #265)
  assert.equal(RULES.buildQueueMax, 5);
});

test('a buy pays at once, queues, and spawns nothing until its build time is over', () => {
  const m = fresh({});
  drainEvents(m);
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: true, queued: 1 });
  assert.equal(m.money[0], 1e7 - RULES.cost.light);
  assert.deepEqual(drainEvents(m), [{ type: 'queued', side: 0, kind: 'light' }]);
  const before = live(m, 0).length;
  const secs = stepUntil(m, () => live(m, 0).length > before, 30);
  assert.ok(Math.abs(secs - RULES.buildTime.light) < 2 * SIM_DT, `built after ${secs.toFixed(2)} s`);
  assert.equal(shop(m, 0).build.queue.length, 0);
});

test('first in first out, one unit builds at a time: the times add up', () => {
  const m = fresh({});
  for (const k of ['mortar', 'light', 'buggy']) assert.ok(orderBuy(m, 0, k).ok);
  assert.deepEqual(shop(m, 0).build.queue, ['mortar', 'light', 'buggy']);
  assert.equal(shop(m, 0).build.left, RULES.buildTime.mortar);
  const order = [], at = [];
  for (let i = 0; i < 40 / SIM_DT && order.length < 3; i++) {
    stepMatch(m);
    for (const e of drainEvents(m)) if (e.type === 'built') { order.push(e.kind); at.push(m.time); }
  }
  assert.deepEqual(order, ['mortar', 'light', 'buggy']);
  const T = RULES.buildTime;
  // Each unit is finished at the sum of the times so far; it leaves at once when the bay is free (the next exit waits for the door).
  assert.ok(Math.abs(at[0] - T.mortar) < 2 * SIM_DT);
  assert.ok(at[1] >= T.mortar + T.light - 2 * SIM_DT);
  assert.ok(at[2] >= T.mortar + T.light + T.buggy - 2 * SIM_DT);
});

test('the queue holds RULES.buildQueueMax: the next buy is refused \'queue\', nothing changes', () => {
  const m = fresh({});
  for (let i = 0; i < RULES.buildQueueMax; i++) assert.ok(orderBuy(m, 0, 'light').ok);
  const money = m.money[0], bought = m.stats[0].bought;
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'queue' });
  assert.equal(m.money[0], money);
  assert.equal(m.stats[0].bought, bought);
  assert.ok(orderBuy(m, 1, 'light').ok, 'each side has its own queue');
});

test('unitCap counts live tanks and queued units; a finished unit waiting inside counts too', () => {
  const m = fresh({});
  const have = live(m, 0).length;
  const room = RULES.unitCap - have;
  let bought = 0;
  while (bought < room) {
    if (shop(m, 0).build.queue.length >= RULES.buildQueueMax) { stepUntil(m, () => shop(m, 0).build.queue.length < RULES.buildQueueMax); continue; }
    assert.ok(orderBuy(m, 0, 'light').ok);
    bought++;
  }
  assert.equal(orderBuy(m, 0, 'light').reason, 'cap');
  assert.equal(live(m, 0).length + pendingCount(m, 0), RULES.unitCap);
});

test('two units ready inside drive out one after the other, the second after the first one\'s door cycle', () => {
  const m = fresh(), hq = shop(m, 0), have = live(m, 0).length, mine = () => live(m, 0).slice(have);
  hq.build.ready.push('light', 'light');
  stepMatch(m);
  assert.equal(mine().length, 1, 'only one at a time');
  const first = mine()[0];
  assert.ok(first.exit && !first.exit.arrived);
  assert.ok(baseDistance(hq, first.x, first.z) === 0, 'it starts inside the building footprint');
  const t0 = m.time;
  stepUntil(m, () => mine().length === 2, 30);
  assert.ok(m.time - t0 > 2 * RULES.doorTime, `the second unit leaves after the first one's door cycle (${m.time - t0})`);
  stepUntil(m, () => mine().every((t) => !t.exit), 30);
  for (const t of mine()) assert.ok(!t.exit && baseDistance(hq, t.x, t.z) > 0, 'out of the building');
  assert.equal(hq.build.ready.length, 0);
});

test('a unit rolls out of the bay: inside while the door opens, then out along the heading, the door open until it has cleared', () => {
  const m = fresh({});
  assert.ok(orderBuy(m, 0, 'light').ok);
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0), site = shop(m, 0);
  const x0 = t.x, z0 = t.z;
  assert.equal(baseDistance(site, x0, z0), 0);
  const along = (p) => (p.x - site.x) * Math.cos(site.heading) + (p.z - site.z) * Math.sin(site.heading);
  const tanks = [t], out = new Map();
  assert.deepEqual(doorWanted(tanks, out).get(site.id), [1, 0, 0], 'the door is wanted open');
  // Standing still while the door opens.
  for (let i = 0; i < Math.round(RULES.doorTime / SIM_DT) - 2; i++) stepMatch(m);
  assert.ok(Math.hypot(t.x - x0, t.z - z0) < 1e-9, 'no move while the door opens');
  // Then it rolls out at exitSpeed along the heading.
  let prev = along(t);
  while (t.exit && !t.exit.arrived) {
    stepMatch(m);
    assert.ok(along(t) >= prev - 1e-9 || Math.abs(t.x - t.exit.to.x) < 5, 'forward');
    prev = along(t);
  }
  assert.ok(t.exit === null || t.exit.arrived);
  assert.ok(along(t) > site.length / 2, 'on the apron or beyond');
  // The door closes once it has cleared, and the exit ends after doorTime more.
  stepUntil(m, () => !t.exit, 10);
  assert.equal(t.exit, null);
  assert.deepEqual(doorWanted(live(m, 0), out).get(site.id), [0, 0, 0]);
});

/** A match with a unit of `kind` that has just begun to drive out, bought by side 0. */
function leaving(kind) {
  const m = fresh({});
  if (KINDS[kind].buyAt === 'extTracked') giveTankWorks(m, 0);
  assert.ok(orderBuy(m, 0, kind).ok, kind);
  stepUntil(m, () => exiting(m, 0), 30);
  return { m, t: exiting(m, 0) };
}

test('a tank still driving out takes a move order and rolls on without a stop (#362)', () => {
  for (const kind of ['light', 'heavy']) { // on wheels and on tracks
    const { m, t } = leaving(kind);
    const to = { x: t.exit.to.x + 30 * Math.cos(t.heading), z: t.exit.to.z + 30 * Math.sin(t.heading) };
    const r = orderMove(m, 0, [t.id], to.x, to.z);
    assert.ok(r.ok && r.dests[t.id], JSON.stringify(r));
    const lane = { ...t.exit.to };
    stepUntil(m, () => t.exit.arrived, 20);
    assert.ok(Math.hypot(t.x - lane.x, t.z - lane.z) < 1.5, 'it came out along its own lane');
    let slowest = Infinity;
    for (let i = 0; i < 1.5 / SIM_DT; i++) { const x = t.x, z = t.z; stepMatch(m); slowest = Math.min(slowest, Math.hypot(t.x - x, t.z - z) / SIM_DT); }
    assert.ok(slowest > 2, `${kind}: never slower than 2 m/s at the end of its lane (${slowest.toFixed(1)})`);
    stepUntil(m, () => !t.path, 30);
    assert.ok(Math.hypot(t.x - r.dests[t.id].x, t.z - r.dests[t.id].z) < 1.5, 'and it is where it was sent');
  }
});

test('the last order to a tank driving out counts: another place, an attack, a deploy (#362)', () => {
  const { m, t } = leaving('light');
  const lane = { ...t.exit.to }, c = Math.cos(t.heading), s = Math.sin(t.heading), at = (u, v) => ({ x: lane.x + u * c - v * s, z: lane.z + u * s + v * c }); // from the end of its lane
  const a = at(30, 0), b = at(26, -12);
  assert.ok(orderMove(m, 0, [t.id], a.x, a.z).ok);
  const r = orderMove(m, 0, [t.id], b.x, b.z);
  assert.ok(r.ok);
  stepUntil(m, () => !t.exit && !t.path, 30);
  assert.ok(Math.hypot(t.x - r.dests[t.id].x, t.z - r.dests[t.id].z) < 1.5, 'the second place');

  const gun = leaving('light'), foe = createTank({ id: gun.m.nextId++, side: 1, kind: 'heavy', ...at(28, 0) });
  gun.m.tanks.push(foe);
  const back = { x: gun.t.exit.to.x - 1, z: gun.t.exit.to.z + 20 };
  orderMove(gun.m, 0, [gun.t.id], back.x, back.z);
  assert.ok(orderAttack(gun.m, 0, [gun.t.id], foe.id).ok, 'an attack order is taken in the hall');
  assert.equal(gun.t.target, foe.id);
  let first = null;
  stepUntil(gun.m, () => { for (const e of drainEvents(gun.m)) if (e.type === 'shot' && e.id === gun.t.id) first ??= { free: baseDistance(shop(gun.m, 0), gun.t.x, gun.t.z), target: e.target }; return first; }, 30);
  assert.equal(first.target, foe.id, 'it fires at what it was sent at');
  assert.ok(first.free > 0, 'from outside its hall');

  const arty = leaving('artillery'), out = { ...arty.t.exit.to };
  orderMove(arty.m, 0, [arty.t.id], arty.t.x + 60, arty.t.z);
  assert.ok(orderDeploy(arty.m, 0, [arty.t.id], true).ok, 'a deploy order too');
  stepUntil(arty.m, () => arty.t.deploy === 2, 30);
  assert.ok(Math.hypot(arty.t.x - out.x, arty.t.z - out.z) < 1.5 && !arty.t.path, 'it unfolds at the end of its lane and does not go to the first place');
});

test('a group order gives the tank in the hall a place of its own; a Kestrel in the hall takes a drone order (#362)', () => {
  const { m, t } = leaving('light');
  const near = createTank({ id: m.nextId++, side: 0, kind: 'light', x: t.exit.to.x + 6 * Math.cos(t.heading), z: t.exit.to.z + 6 * Math.sin(t.heading), heading: t.heading });
  m.tanks.push(near);
  const r = orderMove(m, 0, [near.id, t.id], t.exit.to.x + 35 * Math.cos(t.heading), t.exit.to.z + 35 * Math.sin(t.heading));
  assert.ok(r.ok && r.dests[t.id] && r.dests[near.id]);
  assert.ok(Math.hypot(r.dests[t.id].x - r.dests[near.id].x, r.dests[t.id].z - r.dests[near.id].z) > 2 * RULES.light.bodyRadius - 0.1, 'side by side');
  stepUntil(m, () => !t.exit && !t.path && !near.path, 40);
  assert.ok(Math.hypot(t.x - near.x, t.z - near.z) >= 2 * RULES.light.bodyRadius - 0.1);

  const truck = leaving('uav');
  const p = { x: truck.t.exit.to.x + 40 * Math.cos(truck.t.heading), z: truck.t.exit.to.z + 40 * Math.sin(truck.t.heading) };
  assert.ok(orderDrone(truck.m, 0, { ...p, ids: [truck.t.id] }).ok);
  stepUntil(truck.m, () => truck.m.drones.length > 0, 30);
  assert.equal(truck.m.drones[0].truck, truck.t.id);
});

test('a building placed while a unit drives out does not send that unit back to its hall (#362)', () => {
  const { m, t } = leaving('light');
  const lane = { ...t.exit.to };
  giveTankWorks(m, 0); // as in nearly every opening: the second extension, while the first unit is on its way out
  assert.equal(t.path, null);
  stepUntil(m, () => !t.exit, 20);
  for (let i = 0; i < 4 / SIM_DT; i++) stepMatch(m);
  assert.ok(Math.hypot(t.x - lane.x, t.z - lane.z) < 1.5, 'it waits at the end of its lane');
});

test('a unit that dies while driving out frees the bay for the next one', () => {
  const m = fresh({});
  const have = live(m, 0).length;
  orderBuy(m, 0, 'light'); orderBuy(m, 0, 'light');
  stepUntil(m, () => exiting(m, 0), 30);
  exiting(m, 0).hp = 0;
  stepMatch(m);
  assert.equal(shop(m, 0).build.exitId, null);
  stepUntil(m, () => live(m, 0).length === have + 1 && !exiting(m, 0), 40);
  assert.equal(live(m, 0).length, have + 1, 'the second unit came out');
});

test('the queue is deterministic: the same buys and steps give the same match', () => {
  const run = () => {
    const m = fresh();
    const out = [];
    for (let i = 0; i < 25 / SIM_DT; i++) {
      if (i === 30) orderBuy(m, 0, 'buggy');
      if (i === 90) orderBuy(m, 1, 'light');
      if (i === 120) orderBuy(m, 0, 'lynx');
      stepMatch(m);
      for (const e of drainEvents(m)) out.push(e);
    }
    return { tanks: m.tanks.map((t) => [t.id, t.side, t.kind, t.x, t.z, t.heading, !!t.exit]), build: [0, 1].map((s) => shop(m, s).build), out };
  };
  assert.deepEqual(run(), run());
});

test('buildBusy: a queue or an exit keeps a match stepping; an idle one does not', () => {
  const m = fresh({});
  assert.equal(buildBusy(m), false);
  orderBuy(m, 1, 'light');
  assert.equal(buildBusy(m), true);
});

test('the protocol carries the own queue and the exit of a unit; a reconnect gets it back', () => {
  const m = fresh({});
  orderBuy(m, 0, 'mortar'); orderBuy(m, 0, 'light');
  stepUntil(m, () => false, 3);
  const f0 = decodeFull(wire(encodeFull(m, 0)));
  assert.deepEqual(f0.build.extWheeled.queue, ['mortar', 'light']);
  assert.ok(Math.abs(f0.build.extWheeled.left - (RULES.buildTime.mortar - 3)) < 0.1);
  assert.equal(f0.build.extWheeled.ready, 0);
  assert.equal(decodeFull(wire(encodeFull(m, 1))).build.extWheeled.queue.length, 0, 'the other side sees its own queue only');
  assert.equal(decodeFull(wire(encodeFull(m, null))).build, null);
  assert.deepEqual(decodeSnap(wire(encodeSnap(m, [], 0, 0))).build.extWheeled.queue, ['mortar', 'light']);
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0);
  const tuple = wire(encodeSnap(m, [], 0, null)).tanks.find((a) => a[0] === t.id);
  const u = decodeSnap(wire(encodeSnap(m, [], 0, null))).tanks.find((k) => k.id === t.id);
  assert.ok(Array.isArray(tuple[9]) && u.exit && Math.abs(u.exit.clear - t.exit.clear) < 1e-3, 'an onlooker sees the exit (the door follows it)');
  assert.equal(wire(encodeSnap(m, [], 0, 1)).tanks.some((a) => a[0] === t.id), false, 'the enemy in the fog does not');
  assert.deepEqual([...doorWanted([u], new Map())], [[shop(m, 0).id, [1, 0, 0]]]);
});

test('buy panel helpers: counts per kind, the head\'s progress, a full queue and the limit', () => {
  const out = { light: 0, heavy: 0, salvage: 0, buggy: 0, head: null, progress: 0 };
  assert.deepEqual(queueInfoInto(null, out), { light: 0, heavy: 0, salvage: 0, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, airdefence: 0, atgm: 0, uav: 0, laser: 0, bomber: 0, radar: 0, raider: 0, picket: 0, superheavy: 0, head: null, progress: 0 });
  queueInfoInto({ queue: ['heavy', 'light', 'light'], left: RULES.buildTime.heavy / 4, ready: 1 }, out);
  assert.deepEqual([out.light, out.heavy, out.salvage, out.head], [2, 1, 0, 'heavy']);
  assert.ok(Math.abs(out.progress - 0.75) < 1e-9);
  assert.equal(pendingOf({ hq: { queue: ['buggy'], left: 1, ready: 0 }, extWheeled: { queue: ['light'], left: 1, ready: 2 }, extTracked: null }), 4, 'every queue');
  assert.equal(pendingOf({ extWheeled: { queue: ['light'], left: 1, ready: ['light', 'buggy'] } }), 3, 'the match\'s own build state works too');
  assert.equal(pendingOf(null), 0);
  const s = { state: '', fill: 0 };
  assert.equal(buyStateInto(1e6, 2, 'light', s, RULES.buildQueueMax).state, 'queue');
  assert.equal(buyStateInto(1e6, 2, 'light', s, RULES.buildQueueMax - 1).state, 'ready');
  assert.equal(buyStateInto(1e6, RULES.unitCap, 'light', s, RULES.buildQueueMax).state, 'full', 'the limit comes first');
});

test('the bot uses the same queue: it buys through orderBuy, one unit in the queue at a time, and stays within the cap', () => {
  const m = fresh();
  m.money = [0, 0];
  const driver = createBotDriver(createBot(1, { seed: 5 }));
  let maxPending = 0, queued = 0;
  for (let i = 0; i < 400 / SIM_DT && !m.result; i++) {
    driver.step(m);
    stepMatch(m);
    for (const e of drainEvents(m)) if (e.type === 'queued' && e.side === 1) queued++;
    maxPending = Math.max(maxPending, pendingCount(m, 1));
    assert.ok(live(m, 1).length + pendingCount(m, 1) <= RULES.unitCap);
  }
  assert.ok(queued >= 2, `the bot queued ${queued} units`);
  assert.ok(maxPending <= 1);
});

test('the bot counts a unit still driving out against the cap', () => {
  const m = fresh({});
  m.money = [0, 1e7];
  const bot = createBot(1, { seed: 5 });
  const have = live(m, 1).length;
  const extra = RULES.unitCap - have - 1;
  for (let i = 0; i < extra; i++) buyOutFor(m, 1);
  orderBuy(m, 1, 'light');
  stepUntil(m, () => exiting(m, 1), 30);
  assert.equal(live(m, 1).length, RULES.unitCap);
  for (let i = 0; i < 20; i++) {
    const orders = bot.think(m);
    assert.ok(!orders.some((o) => o.type === 'buy'), 'no buy at the cap');
    m.time += 2;
  }
});
const buyOutFor = (m, side) => { orderBuy(m, side, 'light'); stepUntil(m, () => shop(m, side).build.queue.length === 0 && shop(m, side).build.ready.length === 0 && !exiting(m, side), 60); };

test('enemies cannot target a tank still driving out', () => {
  const m = fresh({});
  orderBuy(m, 0, 'buggy');
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0);
  assert.equal(targetOf(m, t.id), null, 'not a target inside the bay');
  assert.deepEqual(orderAttack(m, 1, [m.tanks.find((k) => k.side === 1 && k.hp > 0 && !k.exit)?.id ?? -99], t.id), { ok: false, reason: 'invalid' });
});

test('a unit finding its spot taken on arrival picks a free one: no overlap', () => {
  const m = fresh({});
  orderBuy(m, 0, 'buggy');
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0);
  const squatter = buyOutSquat(m, t);
  stepUntil(m, () => !t.exit, 20);
  assert.ok(Math.hypot(t.x - squatter.x, t.z - squatter.z) >= RULES.buggy.bodyRadius + RULES.light.bodyRadius, 'no overlap');
});

test('the spot is taken on arrival and an order waits: it goes on from the other spot (#362)', () => {
  const { m, t } = leaving('buggy');
  const r = orderMove(m, 0, [t.id], t.exit.to.x + 25 * Math.cos(t.heading), t.exit.to.z + 25 * Math.sin(t.heading));
  buyOutSquat(m, t);
  stepUntil(m, () => !t.exit && !t.path, 30);
  assert.ok(Math.hypot(t.x - r.dests[t.id].x, t.z - r.dests[t.id].z) < 1.5);
});
function buyOutSquat(m, t) {
  const sq = createTank({ id: m.nextId++, side: 0, kind: 'light', x: t.exit.to.x + 0.5, z: t.exit.to.z, heading: 0 });
  m.tanks.push(sq);
  return sq;
}

test('a saturated apron: idle heavies and scouts in front of the bay give way to a waiting unit', () => {
  const m = fresh({});
  m.tanks = m.tanks.filter((t) => t.side !== 0); // the two opening lights out of the way
  const site = shop(m, 0), h = site.heading, { x: fx, z: fz } = doorPlane(site, 0);
  // Idle tanks in a tight block just beyond the building's front, across the lane.
  const spots = [[3, 0], [3, 4], [3, -4], [7, 0], [7, 4], [7, -4], [11, 0]];
  const parked = spots.map(([a, l], i) => {
    const t = createTank({ id: m.nextId++, side: 0, kind: i % 2 ? 'buggy' : 'heavy', x: fx + Math.cos(h) * a - Math.sin(h) * l, z: fz + Math.sin(h) * a + Math.cos(h) * l, heading: h });
    m.tanks.push(t);
    return t;
  });
  const before = live(m, 0).length;
  orderBuy(m, 0, 'light');
  stepUntil(m, () => shop(m, 0).build.ready.length, 30);
  assert.equal(spawnSpot(m, site, 'light'), null, 'no free spot: the apron is full');
  stepUntil(m, () => live(m, 0).length === before + 1 && !live(m, 0).some((t) => t.exit), 90);
  assert.equal(live(m, 0).length, before + 1, 'the new unit got out');
  assert.ok(parked.some((t) => t.path || Math.hypot(t.x - fx, t.z - fz) > 14), 'an idle tank gave way');
  const all = live(m, 0);
  for (const a of all) for (const b of all) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= bodyRadius(a) + bodyRadius(b) - 0.05, `no overlap ${a.id}/${b.id}`);
});

test('the other side does not get my queued event', () => {
  const m = fresh({});
  orderBuy(m, 0, 'light');
  const events = drainEvents(m);
  assert.equal(encodeSnap(m, events, 0, 0).events.filter((e) => e.type === 'queued').length, 1);
  assert.equal(encodeSnap(m, events, 0, 1).events.filter((e) => e.type === 'queued').length, 0);
  assert.equal(encodeSnap(m, events, 0, null).events.filter((e) => e.type === 'queued').length, 1);
});

test('serials: the start units get 1..n, a unit built later the next, never reused', () => {
  const m = fresh();
  const start = [0, 1].map((s) => live(m, s).map((t) => t.serial).sort((a, b) => a - b));
  const shown = (side, k) => unitNumber(m.seed, side, k); // the plates show the count offset per match
  for (const side of [0, 1]) assert.deepEqual(start[side], start[side].map((_, i) => shown(side, i + 1)).sort((a, b) => a - b), `side ${side}`);
  m.tanks.find((t) => t.side === 0).hp = 0; // a loss does not free its number
  assert.ok(orderBuy(m, 0, 'light').ok);
  const before = new Set(m.tanks.map((t) => t.id));
  stepUntil(m, () => m.tanks.some((t) => !before.has(t.id)), 30);
  const built = m.tanks.find((t) => !before.has(t.id));
  assert.equal(built.serial, shown(0, start[0].length + 1));
  assert.equal(m.serials[0], start[0].length + 1);
  assert.equal(m.serials[1], start[1].length, 'the other side counts on its own');
  const u = decodeSnap(wire(encodeSnap(m, [], 0, null))).tanks.find((k) => k.id === built.id);
  assert.equal(u.serial, built.serial);
});
