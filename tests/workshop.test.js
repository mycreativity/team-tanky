// Story 06 as the HQ extensions have it (issue #295; tests/extensions.test.js has their spot, purchase, rising, power and placement rules):
// the Jackal is queued and built at the wheeled extension, in parallel with the tracked one's Bison; each queue its own limit; losing one
// loses its queue (no refund); the door apron; the wire; the stats.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { drainEvents, orderBuild, orderBuy } from '../src/sim/match.js';
import { pendingCount } from '../src/sim/build.js';
import { EXTENSION_DOORS, doorPlane, doorWanted } from '../src/sim/doors.js';
import { APRON, DOOR_OUT, STRUCTURES, canPlace, damageStructure, extensionSpot } from '../src/sim/structures.js';
import { decodeFull, decodeSnap, encodeFull, encodeSnap, parseClientMessage } from '../src/net/protocol.js';
import { giveTankWorks, giveWorkshop } from './helpers/workshop.js';
import { stepUntil } from './helpers/queue.js';
import { giveBuilding, hqMatch, hqOf } from './helpers/hq.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });

const fresh = () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  m.money = [1e7, 1e7];
  return m;
};
const wire = (msg) => JSON.parse(JSON.stringify(msg));

test('a Jackal without a finished wheeled extension is refused \'locked\' (nothing changes); with one it is queued there, drives out of its door while a Bison is built at the tracked extension in parallel; the cap counts both queues', () => {
  const m = fresh();
  const money = m.money[0];
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'locked' });
  assert.equal(m.money[0], money);
  const rising = giveWorkshop(m, 0);
  rising.built = 0.5;
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'locked' }, 'still rising');
  rising.built = 1;
  const ws = rising, tw = giveTankWorks(m, 0);
  assert.ok(orderBuy(m, 0, 'light').ok);
  assert.ok(orderBuy(m, 0, 'heavy').ok);
  assert.deepEqual(ws.build.queue, ['light']);
  assert.deepEqual(tw.build.queue, ['heavy']);
  assert.equal(pendingCount(m, 0), 2);
  const built = {};
  const flags = new Map();
  let twDoorForJackal = false, wsDoor = false;
  stepUntil(m, () => {
    for (const e of drainEvents(m)) if (e.type === 'built') built[e.kind] = { at: m.time, t: m.tanks.find((k) => k.id === e.id) };
    doorWanted(m.tanks, flags);
    const jackal = built.light?.t;
    if (jackal?.exit && flags.get(tw.id)?.[0] && !m.tanks.some((k) => k.kind === 'heavy' && k.exit)) twDoorForJackal = true;
    if (flags.get(ws.id)?.[0]) wsDoor = true;
    return built.light && built.heavy && !built.light.t.exit;
  }, 40);
  assert.ok(Math.abs(built.heavy.at - RULES.buildTime.heavy) < 0.1, 'the Bison on its own clock');
  assert.ok(Math.abs(built.light.at - RULES.buildTime.light) < 0.1, 'the Jackal in parallel, not after it');
  assert.ok(wsDoor, 'the wheeled extension\'s build door opened');
  assert.ok(!twDoorForJackal, 'the tracked extension\'s door did not open for the Jackal');
  const t = built.light.t, d = doorPlane(ws, 0);
  assert.ok(baseDistance(ws, t.x, t.z) >= RULES.light.bodyRadius - 1e-6, 'it stands outside the extension');
  assert.ok((t.x - d.x) * d.nx + (t.z - d.z) * d.nz > 0, 'in front of its build door');
  // The cap: live plus both queues.
  const room = RULES.unitCap - m.tanks.filter((k) => k.side === 0 && k.hp > 0).length;
  // Issue #138: the cap is above buildQueueMax, so the queues are widened for this check (draining them by stepping is slow).
  const queueMax = RULES.buildQueueMax;
  RULES.buildQueueMax = RULES.unitCap;
  try {
    for (let i = 0; i < room - 1; i++) assert.ok(orderBuy(m, 0, i % 2 ? 'light' : 'heavy').ok);
    assert.ok(orderBuy(m, 0, 'light').ok);
    assert.equal(orderBuy(m, 0, 'heavy').reason, 'cap');
    assert.equal(orderBuy(m, 0, 'light').reason, 'cap');
  } finally { RULES.buildQueueMax = queueMax; }
});

test('the queue limit is per building: a full tracked extension queue does not stop a Jackal', () => {
  const m = fresh();
  giveWorkshop(m, 0); giveTankWorks(m, 0);
  RULES.unitCap += 10;
  try {
    for (let i = 0; i < RULES.buildQueueMax; i++) assert.ok(orderBuy(m, 0, 'heavy').ok);
    assert.equal(orderBuy(m, 0, 'heavy').reason, 'queue');
    assert.ok(orderBuy(m, 0, 'light').ok);
  } finally { RULES.unitCap -= 10; }
});

test('an HQ extension destroyed: its queue is lost with no refund, its kinds locked until it is bought again; a unit driving out keeps going', () => {
  const m = fresh();
  const ws = giveWorkshop(m, 0);
  for (let i = 0; i < 3; i++) assert.ok(orderBuy(m, 0, 'light').ok);
  ws.build.ready.push('light'); // one finished, waiting inside
  const before = m.money[0];
  damageStructure(m, ws, 1e6, null);
  assert.equal(m.money[0], before, 'no refund (#295)');
  assert.deepEqual([ws.build.queue, ws.build.ready], [[], []]);
  assert.equal(orderBuy(m, 0, 'light').reason, 'locked');
  const again = giveWorkshop(m, 0);
  assert.ok(ws.replaced, 'bought again on its spot, over its ruin');
  // A unit driving out of an extension that falls keeps driving.
  assert.ok(orderBuy(m, 0, 'light').ok);
  let t = null;
  stepUntil(m, () => (t = m.tanks.find((k) => k.kind === 'light' && k.exit)), 30);
  damageStructure(m, again, 1e6, null);
  stepUntil(m, () => !t.exit, 20);
  assert.equal(t.exit, null, 'it drove out');
  assert.ok(t.hp > 0);
});

test('the door apron: a building cannot stand in front of an HQ extension\'s door', () => {
  const m = fresh();
  const hq = hqOf(m, 0), ws = giveBuilding(m, 0, 'extWheeled', hq.x + 40, hq.z); // away from the HQ, whose own doors look at the yard between them
  STRUCTURES.test = { length: 4, width: 4, height: 3, cap: 4, needs: 'hq', vision: false };
  RULES.structure.test = { hp: 100, cost: 10, buildTime: 1 };
  try {
    for (let i = 0; i < EXTENSION_DOORS.length; i++) {
      const d = doorPlane(ws, i);
      // in front of the door, as near to its middle as the ground is free (a hut stands beside one): without the extension's door it could stand there
      const all = m.structures, u = DOOR_OUT + 4, spots = [0, -2, 2, -4, 4].map((v) => ({ x: d.x + d.nx * u - d.nz * v, z: d.z + d.nz * u + d.nx * v }));
      m.structures = all.filter((s) => s !== ws);
      const spot = spots.find((p) => canPlace(m, 0, 'test', p.x, p.z).ok);
      m.structures = all;
      assert.ok(spot, `free ground in front of door ${EXTENSION_DOORS[i].name}`);
      assert.equal(canPlace(m, 0, 'test', spot.x, spot.z).reason, 'door', `door ${EXTENSION_DOORS[i].name}`);
    }
    assert.ok(APRON > 0);
  } finally { delete STRUCTURES.test; delete RULES.structure.test; }
});

test('protocol: the wheeled extension\'s queue in build, exit[4], no upgrade message (#295)', () => {
  const m = fresh();
  assert.equal(decodeFull(wire(encodeFull(m, 0))).build.extWheeled, null);
  const ws = giveWorkshop(m, 0);
  orderBuy(m, 0, 'light');
  const f = decodeFull(wire(encodeFull(m, 0)));
  assert.deepEqual(f.build.extWheeled.queue, ['light']);
  assert.equal(f.build.hq.queue.length, 0);
  assert.equal(f.build.extTracked, null);
  assert.equal(decodeFull(wire(encodeFull(m, 1))).build.extWheeled, null, 'not the enemy\'s');
  let t = null;
  stepUntil(m, () => (t = m.tanks.find((k) => k.kind === 'light' && k.exit)), 30);
  const u = decodeSnap(wire(encodeSnap(m, [], 0, 0))).tanks.find((k) => k.id === t.id);
  assert.equal(u.exit.building, ws.id);
  assert.equal(wire(encodeSnap(m, [], 0, 0)).tanks.find((a) => a[0] === t.id)[9][4], ws.id); // exit: tuple index 9 since #294
  const s = decodeFull(wire(encodeFull(m, 0))).structures.find((k) => k.id === ws.id);
  assert.equal(s.level, undefined, 'no level');
  assert.equal(s.upgrade, undefined, 'no upgrade');
  assert.equal(parseClientMessage(JSON.stringify({ type: 'upgrade' })), null, 'the upgrade order is gone');
});

test('stats: extensionAt from the first finished HQ extension', () => {
  const m = fresh();
  const at = extensionSpot(hqOf(m, 0), 'extWheeled');
  assert.ok(orderBuild(m, 0, 'extWheeled', at.x, at.z, at.dir).ok);
  const from = m.time;
  stepUntil(m, () => m.stats[0].extensionAt !== null, 40);
  assert.ok(Math.abs(m.stats[0].extensionAt - from - RULES.structure.extWheeled.buildTime) < 0.2);
  assert.equal(m.stats[1].extensionAt, null);
});
