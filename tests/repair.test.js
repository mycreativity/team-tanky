// Repair (t40; src/sim/repair.js, doors.js): the repair door, the queue, the rate, the refusals, Auto repair, determinism, the wire.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, speedAt } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, orderMove, orderAttack, stepMatch, drainEvents, matchBusy } from '../src/sim/match.js';
import { DOORS, DOOR_COUNT, doorPlane, doorWanted, newDoorFlags } from '../src/sim/doors.js';
import { orderRepair, orderAutoRepair, repairDoor } from '../src/sim/repair.js';
import { encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = ['island_01', 'island_02', 'island_03'];
const levels = {};
before(async () => { for (const n of LEVELS) levels[n] = await loadLevelFromDisk(ROOT, n); });
const secs = (n) => Math.round(n / SIM_DT);

/** A duel on `name` with `hps` hit points of side-0 light tanks standing 25 m in front of the base. */
function setup(hps = [40], { name = 'island_03', side = 0, kind = 'light' } = {}) {
  const level = levels[name], site = level.baseSites[side], dir = side ? -1 : 1;
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, opening: false });
  m.tanks = [];
  hps.forEach((hp, i) => {
    const t = createTank({ id: m.nextId++, side, kind, x: site.x + dir * 25, z: site.z + (i - (hps.length - 1) / 2) * 9, heading: side ? Math.PI : 0 });
    t.hp = hp;
    m.tanks.push(t);
  });
  return m;
}
const run = (m, n, until = () => false) => { for (let i = 0; i < secs(n) && !until(); i++) stepMatch(m); };

test('RULES.repair: 5 hp/s, auto below 0.4, quiet 3 s', () => {
  assert.deepEqual(RULES.repair, { rate: 5, autoBelow: 0.4, quietTime: 3, grace: 15 });
});

test('the repair door is the third door, on a face of its own, off the footprint and reachable on every level and side', () => {
  assert.equal(DOOR_COUNT, DOORS.length);
  assert.deepEqual(DOORS.map((d) => d.name), ['build', 'salvage', 'repair']);
  for (const name of LEVELS) {
    const level = levels[name], nav = buildNavGrid(level);
    for (const site of level.baseSites) {
      const [b, s, p] = [0, 1, 2].map((i) => doorPlane(site, i));
      for (const o of [b, s]) assert.ok(o.nx * p.nx + o.nz * p.nz < 0.1 && Math.hypot(o.x - p.x, o.z - p.z) > 3, 'another face');
      assert.ok(baseDistance(site, p.x + p.nx * 4, p.z + p.nz * 4) > 0, 'outside the footprint');
      for (const d of [4, 5]) assert.ok(speedAt(nav, p.x + p.nx * d, p.z + p.nz * d) > 0, `${name} side ${site.side}: drivable ${d} m out`);
      assert.ok(speedAt(nav, p.x + p.nx * 5 + p.tx * 5, p.z + p.nz * 5 + p.tz * 5) > 0, `${name} side ${site.side}: the queue side`);
      assert.ok(speedAt(nav, p.x + p.nx * 6 - p.tx * 5, p.z + p.nz * 6 - p.tz * 5) > 0, `${name} side ${site.side}: the way out`);
    }
  }
});

test('a damaged tank drives in, hides, is mended at 5 hp/s to full hp, drives out, the door shuts, and it goes back where it was', () => {
  const m = setup([60]);
  const t = m.tanks[0], start = { x: t.x, z: t.z }, flags = newDoorFlags();
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: true });
  let hidAt = null, openSeen = false, hp0 = null, t0 = 0;
  for (let i = 0; i < secs(120) && (t.repair || t.exit); i++) {
    stepMatch(m);
    if (doorWanted(m.tanks, flags)[2]) openSeen = true;
    if (t.exit?.fix && hidAt === null) { hidAt = i; hp0 = t.hp; t0 = i; assert.equal(t.exit.hid & 1, 1, 'hidden'); assert.equal(flags[2], 0, 'the door shuts while mending'); }
    if (t.exit?.fix) assert.ok(m.build[0].repairId === t.id);
  }
  assert.ok(hidAt !== null && openSeen, 'went in through an open door');
  assert.equal(t.hp, RULES.light.hp, 'full');
  assert.equal(t.repair, null);
  assert.equal(m.build[0].repairId, null);
  const took = (RULES.light.hp - hp0) / RULES.repair.rate;
  assert.ok(took > 5 && took < 20);
  run(m, 20, () => !t.path && Math.hypot(t.x - start.x, t.z - start.z) < 8);
  assert.ok(Math.hypot(t.x - start.x, t.z - start.z) < 8, 'back at its place');
});

test('the rate is RULES.repair.rate: 10 s of mending give 50 hp', () => {
  const m = setup([20]);
  const t = m.tanks[0];
  orderRepair(m, 0, [t.id]);
  run(m, 60, () => t.exit?.fix);
  const h = t.hp;
  run(m, 10);
  assert.ok(Math.abs(t.hp - h - 50) < 0.5, `got ${t.hp - h}`);
  RULES.repair.rate = 10; // a changed rule is used at once
  try { const g = t.hp; run(m, 2); assert.ok(Math.abs(t.hp - g - 20) < 0.5); } finally { RULES.repair.rate = 5; }
});

test('one tank at a time: the second waits outside until the first has cleared the door, then goes in', () => {
  const m = setup([60, 70]);
  const [a, b] = m.tanks;
  orderRepair(m, 0, [a.id, b.id]);
  let both = 0, order = [];
  for (let i = 0; i < secs(200) && (a.repair || b.repair || a.exit || b.exit); i++) {
    stepMatch(m);
    if (a.exit?.door === 2 && b.exit?.door === 2) both++;
    for (const t of [a, b]) if (t.exit?.fix && !order.includes(t.id)) order.push(t.id);
  }
  assert.equal(both, 0, 'never both in the door');
  assert.equal(order.length, 2);
  assert.equal(a.hp, RULES.light.hp); assert.equal(b.hp, RULES.light.hp);
  assert.equal(order[0], a.id, 'the more hurt tank first');
});

test('refusals: full hp, a tank inside (busy), nothing alive, no door, ended', () => {
  const m = setup([200, 60]);
  assert.deepEqual(orderRepair(m, 0, [m.tanks[0].id]), { ok: false, reason: 'full' });
  assert.deepEqual(orderRepair(m, 0, [999]), { ok: false, reason: 'invalid' });
  assert.deepEqual(orderRepair(m, 0, [m.tanks[1].id]), { ok: true });
  assert.deepEqual(orderRepair(m, 0, [m.tanks[1].id]), { ok: false, reason: 'busy' }, 'already on its way');
  assert.deepEqual(orderRepair(m, 1, [m.tanks[1].id]), { ok: false, reason: 'invalid' }, 'not the other side\'s tank');
  const t = m.tanks[1];
  run(m, 60, () => t.exit?.fix);
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: false, reason: 'busy' });
  assert.equal(orderMove(m, 0, [t.id], t.x + 30, t.z).ok, false, 'a tank inside takes no move order');
  assert.equal(orderAttack(m, 0, [t.id], -2).ok, false);
  const plain = setup([60]);
  plain.level = { ...plain.level, baseSites: [] };
  assert.deepEqual(orderRepair(plain, 0, [plain.tanks[0].id]), { ok: false, reason: 'invalid' });
  m.result = { winner: 0, reason: 'x' };
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: false, reason: 'ended' });
});

test('a tank inside the door cannot be targeted or hit; a move order cancels the trip while it is still outside', () => {
  const m = setup([60]);
  const t = m.tanks[0];
  orderRepair(m, 0, [t.id]);
  assert.ok(t.repair);
  assert.equal(orderMove(m, 0, [t.id], t.x, t.z + 30).ok, true);
  assert.equal(t.repair, null, 'cancelled');
  orderRepair(m, 0, [t.id]);
  run(m, 60, () => t.exit?.fix);
  const foe = createTank({ id: m.nextId++, side: 1, kind: 'heavy', x: t.x + 20, z: t.z, heading: Math.PI });
  m.tanks.push(foe);
  assert.deepEqual(orderAttack(m, 1, [foe.id], t.id), { ok: false, reason: 'invalid' });
});

test('Auto repair: below 0.4 hp and quiet for 3 s it goes by itself; in a fight it does not; a salvage tank with a load delivers first', () => {
  const m = setup([100, 100]);
  const [a, b] = m.tanks;
  assert.deepEqual(orderAutoRepair(m, 0, [a.id, b.id], true), { ok: true, ids: [a.id, b.id] });
  assert.deepEqual(orderAutoRepair(m, 0, [a.id], 'yes'), { ok: false, reason: 'invalid' });
  run(m, 5);
  assert.equal(a.repair, null, 'not hurt enough');
  a.hp = 0.39 * RULES.light.hp; b.hp = 0.39 * RULES.light.hp;
  const foe = createTank({ id: m.nextId++, side: 1, kind: 'light', x: b.x, z: b.z + 25, heading: 0 });
  m.tanks.push(foe);
  b.autoRepair = true;
  a.autoRepair = false; // only b is watched; the enemy is within its range
  run(m, 5);
  assert.equal(b.repair, null, 'an enemy is in range: no trip');
  m.tanks.splice(m.tanks.indexOf(foe), 1);
  run(m, RULES.repair.quietTime - 0.5);
  assert.equal(b.repair, null, 'not yet quiet for 3 s');
  run(m, 2);
  assert.ok(b.repair || b.exit, 'now it goes');
  assert.equal(a.repair, null, 'Auto repair off: it does not');
  run(m, 150, () => !b.repair && !b.exit);
  assert.equal(b.hp, RULES.light.hp);

  const s = setup([40], { kind: 'salvage' });
  const sv = s.tanks[0];
  sv.autoRepair = true; sv.auto = true; sv.hp = 10;
  sv.tow = { id: 5, side: 1, kind: 'light', x: sv.x - 5, z: sv.z, heading: 0, turret: 0 };
  run(s, 6);
  assert.equal(sv.repair, null, 'loaded: delivery first');
  sv.tow = null;
  run(s, 2);
  assert.ok(sv.repair || sv.exit, 'unloaded: it goes');
  assert.equal(sv.auto, true, 'automatic mode stays on');
});

test('a salvage tank can be repaired too', () => {
  const s = setup([50], { kind: 'salvage' });
  const t = s.tanks[0];
  assert.deepEqual(orderRepair(s, 0, [t.id]), { ok: true });
  run(s, 150, () => !t.repair && !t.exit);
  assert.equal(t.hp, RULES.salvage.hp);
});

test('repairs work for both sides on every level (or are refused cleanly)', () => {
  for (const name of LEVELS) for (const side of [0, 1]) {
    const m = setup([60], { name, side });
    const t = m.tanks[0], r = orderRepair(m, side, [t.id]);
    if (!r.ok) { assert.ok(['blocked', 'unreachable'].includes(r.reason), `${name} ${side}: ${r.reason}`); continue; }
    run(m, 200, () => !t.repair && !t.exit);
    assert.equal(t.hp, RULES.light.hp, `${name} side ${side} was repaired`);
  }
});

test('the repair state rides in snapshots and the full state', () => {
  const m = setup([60]);
  const t = m.tanks[0];
  orderAutoRepair(m, 0, [t.id], true);
  orderRepair(m, 0, [t.id]);
  const wire = (o) => JSON.parse(JSON.stringify(o));
  const seen = new Set();
  for (let i = 0; i < secs(100) && (t.repair || t.exit); i++) {
    stepMatch(m);
    if (i % 10) continue;
    for (const u of [decodeSnap(wire(encodeSnap(m, [], 0, 0))).tanks, decodeFull(wire(encodeFull(m, 0))).tanks].map((a) => a.find((k) => k.id === t.id))) {
      assert.equal(u.autoRepair, true);
      assert.equal(!!u.repair, !!t.repair);
      if (t.repair) { assert.equal(u.repair.phase, t.repair.phase); seen.add(u.repair.phase); }
    }
  }
  assert.deepEqual([...seen].sort(), ['go', 'in', 'out']);
});

test('deterministic: the same match twice gives the same trace', () => {
  const trace = () => {
    const m = setup([50, 70, 90]);
    orderRepair(m, 0, m.tanks.map((t) => t.id));
    orderAutoRepair(m, 0, m.tanks.map((t) => t.id), true);
    const out = [];
    for (let i = 0; i < secs(60); i++) { stepMatch(m); out.push(JSON.stringify(drainEvents(m)), m.tanks.map((t) => [t.x, t.z, t.hp, t.repair?.phase, t.exit?.hid]).join()); }
    return out.join('|');
  };
  assert.equal(trace(), trace());
});

test('review fixes: grace after a cancelling order, only the queue head docks, matchBusy while auto repair is due', () => {
  const m = setup([60]);
  const t = m.tanks[0];
  t.autoRepair = true; t.hp = 10;
  assert.equal(matchBusy(m), true, 'a hurt auto-repair tank keeps the match stepping');
  orderRepair(m, 0, [t.id]);
  orderMove(m, 0, [t.id], t.x, t.z + 30);
  assert.equal(t.repairAt, m.time + RULES.repair.grace);
  run(m, RULES.repair.grace - 1);
  assert.equal(t.repair, null, 'grace: not sent again');
  const n = setup([40, 40]);
  const [a, b] = n.tanks;
  orderRepair(n, 0, [a.id, b.id]);
  const tail = a.repair.seq > b.repair.seq ? a : b;
  const p = repairDoor(n, 0), at = { x: p.x + p.nx * 5, z: p.z + p.nz * 5 };
  tail.x = at.x; tail.z = at.z; tail.path = null; tail.speed = 0; // the tail stands at the door, the head is not there
  run(n, 0.5);
  assert.notEqual(tail.repair?.phase, 'in', 'the tail does not dock before the head');
});
