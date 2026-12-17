// Story 06: the Workshop. Level 1 unlocks the Bison (queued, built and repaired there, in parallel with the HQ), a paid upgrade
// makes it level 2, losing it refunds what was not started and locks the Bison again.
import { test, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS } from '../src/sim/kinds.js';
import { drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { pendingCount } from '../src/sim/build.js';
import { WORKSHOP_DOORS, doorPlane, doorWanted, newDoorFlags } from '../src/sim/doors.js';
import { orderRepair, repairDoor, repairDoorFor } from '../src/sim/repair.js';
import { APRON, DOOR_OUT, STRUCTURES, canPlace, candidateHexes, footprint, damageStructure, orderPlace, orderUpgrade, structureMaxHp, workshopLevel } from '../src/sim/structures.js';
import { decodeFull, decodeSnap, encodeFull, encodeSnap, parseClientMessage } from '../src/net/protocol.js';
import { eventVisibleTo } from '../src/sim/vision.js';
import { giveWorkshop } from './helpers/workshop.js';
import { stepUntil } from './helpers/queue.js';
import { hqMatch } from './helpers/hq.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });
afterEach(() => { delete KINDS.testArty; });

const fresh = () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  m.money = [1e7, 1e7];
  return m;
};
const wire = (msg) => JSON.parse(JSON.stringify(msg));

test('the table: a 14 x 12 x 5 Workshop, one per side, by the HQ; the Bison is bought there at level 1; every kind needs level 1 or 2', () => {
  assert.deepEqual(STRUCTURES.workshop, { length: 14, width: 12, height: 5, cap: 1, near: ['hq'], vision: true, vital: true });
  assert.deepEqual(RULES.structure.workshop, { hp: 900, cost: 300000, buildTime: 30, upgradeCost: 200000, upgradeTime: 20, upgradeHp: 200, rackCost: 200000, rackTime: 20 });
  assert.equal(RULES.vision.workshop, 40);
  assert.equal(KINDS.heavy.buyAt, 'workshop');
  for (const k of Object.keys(KINDS)) assert.ok(KINDS[k].needLevel === 1 || KINDS[k].needLevel === 2, k);
});

test('a Bison without a finished Workshop is refused \'locked\' (nothing changes); with one it is queued there, drives out of its door while a Jackal builds at the HQ in parallel; the cap counts both queues', () => {
  const m = fresh();
  const money = m.money[0];
  assert.deepEqual(orderBuy(m, 0, 'heavy'), { ok: false, reason: 'locked' });
  assert.equal(m.money[0], money);
  const rising = giveWorkshop(m, 0);
  rising.built = 0.5;
  assert.deepEqual(orderBuy(m, 0, 'heavy'), { ok: false, reason: 'locked' }, 'still rising');
  rising.built = 1;
  const ws = rising;
  assert.ok(orderBuy(m, 0, 'heavy').ok);
  assert.ok(orderBuy(m, 0, 'light').ok);
  assert.deepEqual(ws.build.queue, ['heavy']);
  assert.deepEqual(m.build[0].queue, ['light']);
  assert.equal(pendingCount(m, 0), 2);
  const built = {};
  const flags = newDoorFlags(), byWs = new Map();
  let hqDoorForBison = false, wsDoor = false;
  stepUntil(m, () => {
    for (const e of drainEvents(m)) if (e.type === 'built') built[e.kind] = { at: m.time, t: m.tanks.find((k) => k.id === e.id) };
    doorWanted(m.tanks, flags, byWs);
    const bison = built.heavy?.t;
    if (bison?.exit && flags[0] && !m.tanks.some((k) => k.kind === 'light' && k.exit)) hqDoorForBison = true;
    if (byWs.get(ws.id)?.[0]) wsDoor = true;
    return built.heavy && built.light && !built.heavy.t.exit;
  }, 40);
  assert.ok(Math.abs(built.light.at - RULES.buildTime.light) < 0.1, 'the Jackal on its own clock');
  assert.ok(Math.abs(built.heavy.at - RULES.buildTime.heavy) < 0.1, 'the Bison in parallel, not after it');
  assert.ok(wsDoor, 'the Workshop\'s build door opened');
  assert.ok(!hqDoorForBison, 'the HQ\'s door did not open for the Bison');
  const t = built.heavy.t, d = doorPlane(ws, 0, 'workshop');
  assert.ok(baseDistance(ws, t.x, t.z) >= RULES.heavy.bodyRadius - 1e-6, 'it stands outside the Workshop');
  assert.ok((t.x - d.x) * d.nx + (t.z - d.z) * d.nz > 0, 'in front of its build door');
  // The cap: live plus both queues.
  const room = RULES.unitCap - m.tanks.filter((k) => k.side === 0 && k.hp > 0).length;
  // Issue #138: the cap is above buildQueueMax, so the queues are widened for this check (draining them by stepping is slow).
  const queueMax = RULES.buildQueueMax;
  RULES.buildQueueMax = RULES.unitCap;
  try {
    for (let i = 0; i < room - 1; i++) assert.ok(orderBuy(m, 0, i % 2 ? 'heavy' : 'light').ok);
    assert.ok(orderBuy(m, 0, 'heavy').ok);
    assert.equal(orderBuy(m, 0, 'light').reason, 'cap');
    assert.equal(orderBuy(m, 0, 'heavy').reason, 'cap');
  } finally { RULES.buildQueueMax = queueMax; }
});

test('the queue limit is per building: a full HQ queue does not stop a Bison', () => {
  const m = fresh();
  giveWorkshop(m, 0);
  RULES.unitCap += 10;
  try {
    for (let i = 0; i < RULES.buildQueueMax; i++) assert.ok(orderBuy(m, 0, 'light').ok);
    assert.equal(orderBuy(m, 0, 'light').reason, 'queue');
    assert.ok(orderBuy(m, 0, 'heavy').ok);
  } finally { RULES.unitCap -= 10; }
});

test('the Workshop destroyed: queued and ready units refunded, the one in progress lost, the Bison locked, the level gone; a unit driving out keeps going', () => {
  const m = fresh();
  const ws = giveWorkshop(m, 0, { level: 2 });
  for (let i = 0; i < 3; i++) assert.ok(orderBuy(m, 0, 'heavy').ok);
  ws.build.ready.push('heavy'); // one finished, waiting inside
  const before = m.money[0];
  damageStructure(m, ws, 1e6, null);
  assert.equal(m.money[0], before + 3 * RULES.cost.heavy, 'queue[1], queue[2] and the ready one');
  assert.deepEqual([ws.build.queue, ws.build.ready], [[], []]);
  assert.equal(workshopLevel(m, 0), 0);
  assert.equal(ws.level, 1);
  assert.equal(orderBuy(m, 0, 'heavy').reason, 'locked');
  const again = giveWorkshop(m, 0);
  assert.equal(again.level, 1, 'a new Workshop starts at level 1');
  // A unit driving out of a Workshop that falls keeps driving.
  assert.ok(orderBuy(m, 0, 'heavy').ok);
  let t = null;
  stepUntil(m, () => (t = m.tanks.find((k) => k.kind === 'heavy' && k.exit)), 30);
  damageStructure(m, again, 1e6, null);
  stepUntil(m, () => !t.exit, 20);
  assert.equal(t.exit, null, 'it drove out');
  assert.ok(t.hp > 0);
});

test('the upgrade: refusals in order, the price at once, 20 s, the Bison queue keeps building, a level-2 kind locked until done, the health grows; a fall mid-upgrade refunds nothing; two runs agree', () => {
  const run = () => {
    const m = fresh();
    KINDS.testArty = { ...KINDS.heavy, needLevel: 2 };
    RULES.cost.testArty = 300000; RULES.buildTime.testArty = 5; RULES.testArty = RULES.heavy;
    try {
      assert.deepEqual(orderUpgrade(m, 0), { ok: false, reason: 'invalid' }, 'no Workshop');
      const ws = giveWorkshop(m, 0);
      ws.built = 0.5;
      assert.deepEqual(orderUpgrade(m, 0), { ok: false, reason: 'invalid' }, 'not finished');
      ws.built = 1;
      m.money[0] = 199000;
      assert.deepEqual(orderUpgrade(m, 0), { ok: false, reason: 'money' });
      m.money[0] = 1e7;
      ws.hp -= 100; // damage taken stays taken
      assert.ok(orderBuy(m, 0, 'heavy').ok);
      assert.equal(orderBuy(m, 0, 'testArty').reason, 'locked');
      assert.ok(orderUpgrade(m, 0).ok);
      assert.equal(m.money[0], 1e7 - RULES.cost.heavy - 200000);
      assert.deepEqual(orderUpgrade(m, 0), { ok: false, reason: 'max' }, 'running');
      assert.equal(orderBuy(m, 0, 'testArty').reason, 'locked', 'an upgrade under way counts as level 1');
      const events = [];
      const secs = stepUntil(m, () => { events.push(...drainEvents(m)); return ws.level === 2; }, 30);
      assert.ok(Math.abs(secs - RULES.structure.workshop.upgradeTime) < 2 * SIM_DT, `took ${secs}`);
      assert.ok(events.some((e) => e.type === 'built' && e.kind === 'heavy'), 'the Bison was built meanwhile');
      assert.ok(events.some((e) => e.type === 'upgrading') && events.some((e) => e.type === 'upgraded' && e.level === 2));
      assert.equal(ws.hp, 900 - 100 + 200);
      assert.equal(structureMaxHp(ws), 1100);
      assert.ok(orderBuy(m, 0, 'testArty').ok);
      assert.equal(m.stats[0].workshopL2At !== null, true);
      const l2At = m.stats[0].workshopL2At, before = m.money[0];
      assert.ok(orderUpgrade(m, 0).ok, 'level 2: the Rocket rack (story 01)');
      assert.equal(m.money[0], before - RULES.structure.workshop.rackCost);
      const rackSecs = stepUntil(m, () => { events.push(...drainEvents(m)); return ws.level === 3; }, 30);
      assert.ok(Math.abs(rackSecs - RULES.structure.workshop.rackTime) < 2 * SIM_DT, `rack took ${rackSecs}`);
      assert.ok(events.some((e) => e.type === 'upgraded' && e.level === 3));
      assert.equal(structureMaxHp(ws), 1100, 'the rack adds no health');
      assert.equal(m.stats[0].workshopL2At, l2At, 'level 3 is not a second level-2 time');
      assert.deepEqual(orderUpgrade(m, 0), { ok: false, reason: 'max' }, 'level 3 is the last');
      // Mid-upgrade fall: nothing back.
      const n = fresh();
      const w2 = giveWorkshop(n, 0);
      orderUpgrade(n, 0);
      const money = n.money[0];
      damageStructure(n, w2, 1e6, null);
      assert.equal(n.money[0], money);
      assert.equal(w2.upgrade, 0);
      return { tanks: m.tanks.map((t) => [t.id, t.x, t.z]), money: m.money, hp: ws.hp };
    } finally { delete KINDS.testArty; delete RULES.cost.testArty; delete RULES.buildTime.testArty; delete RULES.testArty; }
  };
  assert.deepEqual(run(), run());
});

test('repair: a damaged Bison goes to the Workshop\'s repair door, a Jackal to the HQ\'s; a Bison without a Workshop is refused; a fallen Workshop puts a mending Bison out', () => {
  const m = fresh();
  const site = level.baseSites[0];
  const bison = createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: site.x + 25, z: site.z, heading: 0 });
  const jackal = createTank({ id: m.nextId++, side: 0, kind: 'light', x: site.x + 25, z: site.z + 10, heading: 0 });
  bison.hp = 100; jackal.hp = 50;
  m.tanks.push(bison, jackal);
  assert.deepEqual(orderRepair(m, 0, [bison.id]), { ok: false, reason: 'invalid' }, 'no Workshop');
  assert.ok(orderRepair(m, 0, [bison.id, jackal.id]).ok, 'a mixed selection still sends the Jackal');
  assert.equal(bison.repair, null);
  assert.ok(jackal.repair);
  const ws = giveWorkshop(m, 0);
  assert.deepEqual(repairDoorFor(m, jackal), repairDoor(m, 0));
  assert.deepEqual(repairDoorFor(m, bison), doorPlane(ws, 1, 'workshop'));
  assert.ok(orderRepair(m, 0, [bison.id]).ok);
  assert.equal(bison.repair.building, ws.id);
  assert.equal(bison.repair.k, 0, 'the Jackal at the HQ does not count in the Workshop\'s queue');
  stepUntil(m, () => bison.exit?.fix, 120);
  assert.ok(bison.exit?.fix, 'mending inside');
  assert.equal(bison.exit.building, ws.id);
  const byWs = new Map();
  doorWanted(m.tanks, newDoorFlags(), byWs);
  const hp = bison.hp;
  damageStructure(m, ws, 1e6, null);
  stepUntil(m, () => !bison.exit, 20);
  assert.equal(bison.exit, null, 'out of the ruin');
  assert.ok(bison.hp < RULES.heavy.hp && bison.hp >= hp, 'not mended to full');
});

test('the door apron: a building cannot stand in front of the Workshop\'s build or repair door', () => {
  const m = fresh();
  const ws = giveWorkshop(m, 0);
  STRUCTURES.test = { length: 4, width: 4, height: 3, cap: 4, near: ['hq', 'workshop'], vision: false };
  RULES.structure.test = { hp: 100, cost: 10, buildTime: 1 };
  try {
    for (let i = 0; i < WORKSHOP_DOORS.length; i++) {
      const d = doorPlane(ws, i, 'workshop');
      const x = d.x + d.nx * (DOOR_OUT + 4), z = d.z + d.nz * (DOOR_OUT + 4);
      assert.ok(!canPlace(m, 0, 'test', x, z), `door ${WORKSHOP_DOORS[i].name}`);
    }
    assert.ok(APRON > 0);
  } finally { delete STRUCTURES.test; delete RULES.structure.test; }
});

test('the door apron the other way: a new Workshop\'s own doors may not face an own building, a known enemy one or any ruin', () => {
  const m = fresh();
  const h = candidateHexes(m, 0, 'workshop').find((c) => canPlace(m, 0, 'workshop', c.x, c.z, { connect: false }));
  assert.ok(h, 'a free hex');
  const fp = footprint(m.level, 'workshop', h.x, h.z);
  for (let i = 0; i < WORKSHOP_DOORS.length; i++) {
    const d = doorPlane({ ...fp, side: 0 }, i, 'workshop');
    const x = d.x + d.nx * (DOOR_OUT + 4), z = d.z + d.nz * (DOOR_OUT + 4);
    const block = (o) => { m.structures = [{ id: 299999, side: 0, kind: 'test', x, z, heading: 0, length: 4, width: 4, height: 3, hp: 1, built: 1, ruin: false, seen: [true, false], ...o }]; return canPlace(m, 0, 'workshop', h.x, h.z, { connect: false }); };
    const name = WORKSHOP_DOORS[i].name;
    assert.ok(!block({}), `${name}: an own building`);
    assert.ok(!block({ side: 1, seen: [true, true] }), `${name}: a known enemy building`);
    assert.ok(!block({ side: 1, ruin: true, hp: 0, seen: [true, true] }), `${name}: a ruin`);
    assert.ok(block({ side: 1, seen: [false, true] }), `${name}: an enemy building it never saw does not refuse (no fog oracle)`);
  }
  m.structures = [];
});

test('protocol: buildWs, exit[4], refused locked, the structure level and upgrade, the client upgrade, the upgraded event hidden from an enemy that never saw it', () => {
  const m = fresh();
  assert.equal(decodeFull(wire(encodeFull(m, 0))).buildWs, null);
  const ws = giveWorkshop(m, 0);
  orderBuy(m, 0, 'heavy');
  const f = decodeFull(wire(encodeFull(m, 0)));
  assert.deepEqual(f.buildWs.queue, ['heavy']);
  assert.equal(f.build.queue.length, 0);
  assert.equal(decodeFull(wire(encodeFull(m, 1))).buildWs, null, 'not the enemy\'s');
  let t = null;
  stepUntil(m, () => (t = m.tanks.find((k) => k.kind === 'heavy' && k.exit)), 30);
  const u = decodeSnap(wire(encodeSnap(m, [], 0, 0))).tanks.find((k) => k.id === t.id);
  assert.equal(u.exit.building, ws.id);
  assert.equal(wire(encodeSnap(m, [], 0, 0)).tanks.find((a) => a[0] === t.id)[11][4], ws.id);
  orderUpgrade(m, 0);
  const s = decodeFull(wire(encodeFull(m, 0))).structures.find((k) => k.id === ws.id);
  assert.equal(s.level, 1);
  assert.ok(s.upgrade > 0);
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'upgrade', extra: 1 })), { type: 'upgrade' });
  const e = { type: 'upgraded', id: ws.id, side: 0, level: 2 };
  assert.equal(eventVisibleTo(m, 0, e), true);
  assert.equal(eventVisibleTo(m, 1, e), false, 'the enemy has not seen it');
  ws.seen[1] = true;
  assert.equal(eventVisibleTo(m, 1, e), false, 'seen once is not enough: only while seen now (story 14)');
  m.tanks.push(createTank({ id: m.nextId++, side: 1, kind: 'light', x: ws.x, z: ws.z, heading: 0 })); // an enemy right on it
  assert.equal(eventVisibleTo(m, 1, e), true, 'in sight');
});

test('stats: workshopAt and workshopL2At from the events', () => {
  const m = fresh();
  assert.ok(orderPlace(m, 0, 'workshop', ...(() => { const s = giveWorkshop(fresh(), 0); return [s.x, s.z]; })()).ok);
  stepUntil(m, () => m.stats[0].workshopAt !== null, 40);
  assert.ok(Math.abs(m.stats[0].workshopAt - RULES.structure.workshop.buildTime) < 0.2);
  KINDS.testArty = { ...KINDS.heavy, needLevel: 2 };
  assert.ok(orderUpgrade(m, 0).ok);
  stepUntil(m, () => m.stats[0].workshopL2At !== null, 30);
  assert.ok(m.stats[0].workshopL2At > m.stats[0].workshopAt);
  assert.equal(m.stats[1].workshopAt, null);
});
