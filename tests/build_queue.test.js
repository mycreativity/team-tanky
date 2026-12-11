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
import { orderAuto, orderSalvage } from '../src/sim/salvage.js';
import { targetOf } from '../src/sim/hq.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, orderBuy, orderMove, spawnSpot, stepMatch } from '../src/sim/match.js';
import { BAY_V, buildBusy, doorWanted, pendingCount } from '../src/sim/build.js';
import { unitNumber } from '../src/sim/unit_numbers.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';
import { buyStateInto, pendingOf, queueInfoInto } from '../src/ui/buy_panel.js';
import { stepUntil, buyOut } from './helpers/queue.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'island_03'); });

const fresh = (opts = {}) => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, ...opts });
  m.money = [1e7, 1e7];
  return m;
};
const live = (m, side) => m.tanks.filter((t) => t.side === side && t.hp > 0);
const exiting = (m, side) => m.tanks.find((t) => t.side === side && t.exit);
const wire = (msg) => JSON.parse(JSON.stringify(msg));

test('RULES: build times 8 / 10 / 15 s and a queue of 5', () => {
  assert.deepEqual(RULES.buildTime, { light: 8, salvage: 10, heavy: 15, buggy: 5, mortar: 7, lynx: 8, artillery: 20 });
  assert.equal(RULES.buildQueueMax, 5);
});

test('a buy pays at once, queues, and spawns nothing until its build time is over', () => {
  const m = fresh({ opening: false });
  drainEvents(m);
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: true, queued: 1 });
  assert.equal(m.money[0], 1e7 - RULES.cost.light);
  assert.deepEqual(drainEvents(m), [{ type: 'queued', side: 0, kind: 'light' }]);
  const before = live(m, 0).length;
  const secs = stepUntil(m, () => live(m, 0).length > before, 30);
  assert.ok(Math.abs(secs - RULES.buildTime.light) < 2 * SIM_DT, `built after ${secs.toFixed(2)} s`);
  assert.equal(m.build[0].queue.length, 0);
});

test('first in first out, one unit builds at a time: the times add up', () => {
  const m = fresh({ opening: false });
  for (const k of ['salvage', 'light', 'buggy']) assert.ok(orderBuy(m, 0, k).ok);
  assert.deepEqual(m.build[0].queue, ['salvage', 'light', 'buggy']);
  assert.equal(m.build[0].left, RULES.buildTime.salvage);
  const order = [], at = [];
  for (let i = 0; i < 40 / SIM_DT && order.length < 3; i++) {
    stepMatch(m);
    for (const e of drainEvents(m)) if (e.type === 'built') { order.push(e.kind); at.push(m.time); }
  }
  assert.deepEqual(order, ['salvage', 'light', 'buggy']);
  const T = RULES.buildTime;
  // Each unit is finished at the sum of the times so far; it leaves at once when the bay is free (the next exit waits for the door).
  assert.ok(Math.abs(at[0] - T.salvage) < 2 * SIM_DT);
  assert.ok(at[1] >= T.salvage + T.light - 2 * SIM_DT);
  assert.ok(at[2] >= T.salvage + T.light + T.buggy - 2 * SIM_DT);
});

test('the queue holds RULES.buildQueueMax: the next buy is refused \'queue\', nothing changes', () => {
  const m = fresh({ opening: false });
  for (let i = 0; i < RULES.buildQueueMax; i++) assert.ok(orderBuy(m, 0, 'light').ok);
  const money = m.money[0], bought = m.stats[0].bought;
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'queue' });
  assert.equal(m.money[0], money);
  assert.equal(m.stats[0].bought, bought);
  assert.ok(orderBuy(m, 1, 'light').ok, 'each side has its own queue');
});

test('unitCap counts live tanks and queued units; a finished unit waiting inside counts too', () => {
  const m = fresh({ opening: false });
  const have = live(m, 0).length;
  const room = RULES.unitCap - have;
  let bought = 0;
  while (bought < room) {
    if (m.build[0].queue.length >= RULES.buildQueueMax) { stepUntil(m, () => m.build[0].queue.length < RULES.buildQueueMax); continue; }
    assert.ok(orderBuy(m, 0, 'light').ok);
    bought++;
  }
  assert.equal(orderBuy(m, 0, 'light').reason, 'cap');
  assert.equal(live(m, 0).length + pendingCount(m, 0), RULES.unitCap);
});

test('the match starts with the opening units inside the bases; they drive out one after the other', () => {
  const m = fresh();
  assert.equal(m.tanks.length, 0);
  assert.deepEqual(m.build[0].ready, ['light', 'light']);
  assert.equal(m.build[0].queue.length, 0);
  const site = level.baseSites[0];
  stepMatch(m);
  assert.equal(live(m, 0).length, 1, 'only one at a time');
  const first = live(m, 0)[0];
  assert.ok(first.exit && !first.exit.arrived);
  assert.ok(baseDistance(site, first.x, first.z) === 0, 'it starts inside the building footprint');
  let secondAt = null;
  for (let i = 0; i < 30 / SIM_DT; i++) {
    stepMatch(m);
    if (secondAt === null && live(m, 0).length === 2) secondAt = m.time;
    if (live(m, 0).length === 2 && live(m, 1).length === 2 && live(m, 0).every((t) => !t.exit) && live(m, 1).every((t) => !t.exit)) break;
  }
  assert.ok(secondAt > 2 * RULES.doorTime, `the second unit leaves after the first one's door cycle (${secondAt})`);
  for (const s of [0, 1]) {
    assert.equal(live(m, s).length, RULES.duelStart.light + RULES.duelStart.heavy);
    for (const t of live(m, s)) {
      assert.ok(baseDistance(level.baseSites[s], t.x, t.z) > 0, 'out of the building');
      assert.equal(t.exit, null);
    }
  }
  assert.equal(m.build[0].ready.length + m.build[1].ready.length, 0);
});

test('a unit rolls out of the bay: inside while the door opens, then out along the heading, the door open until it has cleared', () => {
  const m = fresh({ opening: false });
  assert.ok(orderBuy(m, 0, 'light').ok);
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0), site = level.baseSites[0];
  const x0 = t.x, z0 = t.z;
  assert.equal(baseDistance(site, x0, z0), 0);
  const along = (p) => (p.x - site.x) * Math.cos(site.heading) + (p.z - site.z) * Math.sin(site.heading);
  const tanks = [t], out = [0, 0, 0, 0, 0, 0];
  assert.deepEqual(doorWanted(tanks, out), [1, 0, 0, 0, 0, 0], 'the door is wanted open');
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
  assert.deepEqual(doorWanted(live(m, 0), out), [0, 0, 0, 0, 0, 0]);
});

test('a tank still driving out takes no move order; once out it does', () => {
  const m = fresh({ opening: false });
  orderBuy(m, 0, 'light');
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0);
  assert.ok(t.exit);
  assert.deepEqual(orderMove(m, 0, [t.id], t.x + 40, t.z), { ok: false, reason: 'no tanks' });
  stepUntil(m, () => t.exit === null || t.exit.arrived, 20);
  const r = orderMove(m, 0, [t.id], t.x + 20, t.z);
  assert.ok(r.ok, JSON.stringify(r));
});

test('a blocked exit makes the finished unit wait inside; the next build goes on, and it leaves when the way is clear', () => {
  const m = fresh({ opening: false });
  const site = level.baseSites[0];
  const wall = { id: 9999, side: 1, kind: 'heavy', x: site.x + Math.cos(site.heading) * 14, z: site.z + Math.sin(site.heading) * 14, r: 60 }; // covers the apron's front
  m.wrecks.push(wall);
  const have = live(m, 0).length;
  orderBuy(m, 0, 'light'); orderBuy(m, 0, 'light');
  stepUntil(m, () => false, RULES.buildTime.light + 1);
  assert.equal(live(m, 0).length, have, 'nobody left through the wreck');
  assert.deepEqual(m.build[0].ready, ['light'], 'the finished unit waits inside');
  assert.equal(m.build[0].queue.length, 1, 'the next is being built');
  assert.equal(pendingCount(m, 0), 2);
  stepUntil(m, () => false, RULES.buildTime.light + 1);
  assert.deepEqual(m.build[0].ready, ['light', 'light'], 'the second waits too (the build went on)');
  m.wrecks.length = 0; // the way is clear
  stepUntil(m, () => live(m, 0).length === have + 2 && live(m, 0).every((t) => !t.exit), 30);
  assert.equal(live(m, 0).length, have + 2);
  assert.equal(m.build[0].ready.length, 0);
});

test('a unit that dies while driving out frees the bay for the next one', () => {
  const m = fresh({ opening: false });
  const have = live(m, 0).length;
  orderBuy(m, 0, 'light'); orderBuy(m, 0, 'light');
  stepUntil(m, () => exiting(m, 0), 30);
  exiting(m, 0).hp = 0;
  stepMatch(m);
  assert.equal(m.build[0].exitId, null);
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
      if (i === 120) orderBuy(m, 0, 'salvage');
      stepMatch(m);
      for (const e of drainEvents(m)) out.push(e);
    }
    return { tanks: m.tanks.map((t) => [t.id, t.side, t.kind, t.x, t.z, t.heading, !!t.exit]), build: m.build, out };
  };
  assert.deepEqual(run(), run());
});

test('buildBusy: a queue or an exit keeps a match stepping; an idle one does not', () => {
  const m = fresh({ opening: false });
  assert.equal(buildBusy(m), false);
  orderBuy(m, 1, 'light');
  assert.equal(buildBusy(m), true);
});

test('the protocol carries the own queue and the exit of a unit; a reconnect gets it back', () => {
  const m = fresh({ opening: false });
  orderBuy(m, 0, 'salvage'); orderBuy(m, 0, 'light');
  stepUntil(m, () => false, 3);
  const f0 = decodeFull(wire(encodeFull(m, 0)));
  assert.deepEqual(f0.build.queue, ['salvage', 'light']);
  assert.ok(Math.abs(f0.build.left - (RULES.buildTime.salvage - 3)) < 0.1);
  assert.equal(f0.build.ready, 0);
  assert.equal(decodeFull(wire(encodeFull(m, 1))).build.queue.length, 0, 'the other side sees its own queue only');
  assert.equal(decodeFull(wire(encodeFull(m, null))).build, null);
  assert.deepEqual(decodeSnap(wire(encodeSnap(m, [], 0, 0))).build.queue, ['salvage', 'light']);
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0);
  const tuple = wire(encodeSnap(m, [], 0, null)).tanks.find((a) => a[0] === t.id);
  const u = decodeSnap(wire(encodeSnap(m, [], 0, null))).tanks.find((k) => k.id === t.id);
  assert.ok(Array.isArray(tuple[11]) && u.exit && Math.abs(u.exit.clear - t.exit.clear) < 1e-3, 'an onlooker sees the exit (the door follows it)');
  assert.equal(wire(encodeSnap(m, [], 0, 1)).tanks.some((a) => a[0] === t.id), false, 'the enemy in the fog does not');
  assert.deepEqual(doorWanted([u], [0, 0, 0, 0, 0, 0]), [1, 0, 0, 0, 0, 0]);
});

test('buy panel helpers: counts per kind, the head\'s progress, a full queue and the limit', () => {
  const out = { light: 0, heavy: 0, salvage: 0, buggy: 0, head: null, progress: 0 };
  assert.deepEqual(queueInfoInto(null, out), { light: 0, heavy: 0, salvage: 0, buggy: 0, mortar: 0, lynx: 0, artillery: 0, head: null, progress: 0, wsHead: null, wsProgress: 0 });
  queueInfoInto({ queue: ['heavy', 'light', 'light'], left: RULES.buildTime.heavy / 4, ready: 1 }, out);
  assert.deepEqual([out.light, out.heavy, out.salvage, out.head], [2, 1, 0, 'heavy']);
  assert.ok(Math.abs(out.progress - 0.75) < 1e-9);
  assert.equal(pendingOf({ queue: ['light'], left: 1, ready: 2 }), 3);
  assert.equal(pendingOf({ queue: ['light'], left: 1, ready: ['light', 'heavy'] }), 3, 'the match\'s own build state works too');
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
    maxPending = Math.max(maxPending, m.build[1].queue.length);
    assert.ok(live(m, 1).length + pendingCount(m, 1) <= RULES.unitCap);
  }
  assert.ok(queued >= 2, `the bot queued ${queued} units`);
  assert.ok(maxPending <= 1);
});

test('the bot counts a unit still driving out against the cap', () => {
  const m = fresh({ opening: false });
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
const buyOutFor = (m, side) => { orderBuy(m, side, 'light'); stepUntil(m, () => m.build[side].queue.length === 0 && m.build[side].ready.length === 0 && !exiting(m, side), 60); };

test('attack, salvage and auto orders ignore a tank still driving out; enemies cannot target it', () => {
  const m = fresh({ opening: false });
  orderBuy(m, 0, 'salvage');
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0);
  assert.equal(orderAuto(m, 0, [t.id], false).ok, false);
  assert.equal(t.auto, true, 'a newly built salvage tank is in automatic mode (story 15) and keeps it');
  assert.equal(orderSalvage(m, 0, [t.id], 1).ok, false);
  assert.equal(t.fetch ?? null, null);
  assert.equal(targetOf(m, t.id), null, 'not a target inside the bay');
  assert.deepEqual(orderAttack(m, 1, [m.tanks.find((k) => k.side === 1 && k.hp > 0 && !k.exit)?.id ?? -99], t.id), { ok: false, reason: 'invalid' });
});

test('story 15: a newly built salvage tank starts in automatic mode (the opening ones too, they leave the bay as built ones); other kinds do not', () => {
  const m = fresh({ opening: false });
  const before = new Set(m.tanks.map((t) => t.id));
  orderBuy(m, 0, 'salvage'); orderBuy(m, 0, 'light');
  const mine = () => m.tanks.filter((t) => t.side === 0 && !before.has(t.id));
  stepUntil(m, () => mine().length === 2, 60);
  assert.equal(mine().find((t) => t.kind === 'salvage').auto, true);
  assert.equal(mine().find((t) => t.kind === 'light').auto, false);
  const o = fresh();
  stepUntil(o, () => o.build.every((b) => !b.ready.length) && !o.tanks.some((t) => t.exit && !t.exit.arrived), 60);
  assert.ok(o.tanks.every((t) => t.auto === (t.kind === 'salvage')), 'opening units: the Mules automatic, the rest not');
});

test('story 15: the bot drives its Mules as before: once a new one is out of the bay its driver switches Automatic off', () => {
  const m = fresh({ opening: false });
  const driver = createBotDriver(createBot(0, { seed: 5 }));
  const before = new Set(m.tanks.map((t) => t.id));
  orderBuy(m, 0, 'salvage');
  const mule = () => m.tanks.find((t) => t.side === 0 && t.kind === 'salvage' && !before.has(t.id));
  stepUntil(m, () => mule() && !(mule().exit && !mule().exit.arrived), 60);
  assert.equal(mule().auto, true, 'out of the bay in Automatic');
  assert.equal(mule().fetch ?? null, null, 'no decision yet in the step it left');
  driver.step(m);
  assert.equal(mule().auto, false, 'the bot switched it off, as a player could');
});

test('an exiting light tank cannot be ordered to attack', () => {
  const m = fresh({ opening: false });
  orderBuy(m, 0, 'light');
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0);
  const foe = m.tanks.find((k) => k.side === 1 && k.hp > 0);
  assert.equal(orderAttack(m, 0, [t.id], foe.id).ok, false);
  assert.equal(t.target, null);
});

test('a unit finding its spot taken on arrival picks a free one: no overlap', () => {
  const m = fresh({ opening: false });
  orderBuy(m, 0, 'salvage');
  stepUntil(m, () => exiting(m, 0), 30);
  const t = exiting(m, 0);
  const squatter = buyOutSquat(m, t);
  stepUntil(m, () => !t.exit, 20);
  assert.ok(Math.hypot(t.x - squatter.x, t.z - squatter.z) >= RULES.salvage.bodyRadius + RULES.light.bodyRadius, 'no overlap');
});
function buyOutSquat(m, t) {
  const sq = createTank({ id: m.nextId++, side: 0, kind: 'light', x: t.exit.to.x + 0.5, z: t.exit.to.z, heading: 0 });
  m.tanks.push(sq);
  return sq;
}

test('a saturated apron: idle heavies and salvage tanks in front of the bay give way to a waiting unit', () => {
  const m = fresh({ opening: false });
  m.tanks = m.tanks.filter((t) => t.side !== 0); // the two opening lights out of the way
  const site = level.baseSites[0], h = site.heading;
  const fx = site.x + Math.cos(h) * site.length / 2 - Math.sin(h) * BAY_V, fz = site.z + Math.sin(h) * site.length / 2 + Math.cos(h) * BAY_V;
  // Idle tanks in a tight block just beyond the building's front, across the lane.
  const spots = [[3, 0], [3, 4], [3, -4], [7, 0], [7, 4], [7, -4], [11, 0]];
  const parked = spots.map(([a, l], i) => {
    const t = createTank({ id: m.nextId++, side: 0, kind: i % 2 ? 'salvage' : 'heavy', x: fx + Math.cos(h) * a - Math.sin(h) * l, z: fz + Math.sin(h) * a + Math.cos(h) * l, heading: h });
    m.tanks.push(t);
    return t;
  });
  const before = live(m, 0).length;
  orderBuy(m, 0, 'light');
  stepUntil(m, () => m.build[0].ready.length, 30);
  assert.equal(spawnSpot(m, 0, 'light'), null, 'no free spot: the apron is full');
  stepUntil(m, () => live(m, 0).length === before + 1 && !live(m, 0).some((t) => t.exit), 90);
  assert.equal(live(m, 0).length, before + 1, 'the new unit got out');
  assert.ok(parked.some((t) => t.path || Math.hypot(t.x - fx, t.z - fz) > 14), 'an idle tank gave way');
  const all = live(m, 0);
  for (const a of all) for (const b of all) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= bodyRadius(a) + bodyRadius(b) - 0.05, `no overlap ${a.id}/${b.id}`);
});

test('the other side does not get my queued event', () => {
  const m = fresh({ opening: false });
  orderBuy(m, 0, 'light');
  const events = drainEvents(m);
  assert.equal(encodeSnap(m, events, 0, 0).events.filter((e) => e.type === 'queued').length, 1);
  assert.equal(encodeSnap(m, events, 0, 1).events.filter((e) => e.type === 'queued').length, 0);
  assert.equal(encodeSnap(m, events, 0, null).events.filter((e) => e.type === 'queued').length, 1);
});

test('serials: the opening units get 1..n as they drive out, a unit built later the next, never reused', () => {
  const m = fresh();
  stepUntil(m, () => m.build[0].ready.length === 0 && m.build[1].ready.length === 0 && !exiting(m, 0) && !exiting(m, 1), 120);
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
