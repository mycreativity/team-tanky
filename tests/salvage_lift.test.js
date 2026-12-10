// The salvage lift and the salvage door (t34; src/sim/salvage.js, doors.js, build.js): a timed pickup whose wreck
// pose never jumps, and a delivery through the base's second door with the pay on entry.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, speedAt } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { incomeAt } from '../src/sim/money.js';
import { DOORS, DOOR_COUNT, doorPlane, doorWanted, newDoorFlags } from '../src/sim/doors.js';
import { orderAuto, orderSalvage, salvageDoor } from '../src/sim/salvage.js';
import { encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = ['island_01', 'island_02', 'island_03'];
const levels = {};
before(async () => { for (const n of LEVELS) levels[n] = await loadLevelFromDisk(ROOT, n); });

/** A duel on `name` with one side-0 salvage tank 30 m in front of its base heading for a wreck 20 m further on. */
function setup(name = 'island_03', { side = 0, tanks = 1 } = {}) {
  const level = levels[name], site = level.baseSites[side], dir = side ? -1 : 1;
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, opening: false });
  m.tanks = [];
  for (let i = 0; i < tanks; i++) m.tanks.push(createTank({ id: m.nextId++, side, kind: 'salvage', x: site.x + dir * 30, z: site.z + i * 9, heading: side ? Math.PI : 0 }));
  m.wrecks.push({ id: 900, side: 1 - side, kind: 'light', x: site.x + dir * 50, z: site.z, heading: 0.5, turret: 1 });
  for (let i = 1; i < tanks; i++) m.wrecks.push({ id: 900 + i, side: 1 - side, kind: 'light', x: site.x + dir * 50, z: site.z + i * 9, heading: 0.5, turret: 1 });
  return m;
}
const secs = (n) => Math.round(n / SIM_DT);

test('liftTime is a rule, 3 s', () => {
  assert.equal(RULES.salvage.liftTime, 3);
});

for (const front of [false, true]) test(`the pickup takes liftTime${front ? ' (front pick-up, backTried: the swing and its speed cap)' : ' (reverse)'}: the tank stands, the wreck goes from where it lay to the tow point, and no step moves it far`, () => {
  const m = setup();
  const s = m.tanks[0];
  orderSalvage(m, 0, [s.id], 900);
  if (front) s.backTried = true; // the old way: it drives up to the wreck and the crane swings it round
  let towedAt = null, doneAt = null, prev = null, max = 0, maxTurn = 0, closest = Infinity;
  const lay = { x: 0, z: 0 };
  for (let i = 0; i < secs(30) && doneAt === null; i++) {
    stepMatch(m);
    if (drainEvents(m).some((e) => e.type === 'towed')) { towedAt = i; lay.x = s.tow.x; lay.z = s.tow.z; assert.ok(s.tow.lift < 0.05); assert.ok(!m.wrecks.some((w) => w.id === 900)); }
    if (s.tow && towedAt !== null) {
      if (prev) { max = Math.max(max, Math.hypot(s.tow.x - prev.x, s.tow.z - prev.z)); maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(Math.sin(s.tow.heading - prev.h), Math.cos(s.tow.heading - prev.h)))); }
      prev = { x: s.tow.x, z: s.tow.z, h: s.tow.heading };
      closest = Math.min(closest, Math.hypot(s.tow.x - s.x, s.tow.z - s.z));
      if (s.tow.lift === undefined) doneAt = i;
    }
  }
  assert.ok(towedAt !== null && doneAt !== null, 'picked up and lifted');
  const took = (doneAt - towedAt) * SIM_DT;
  assert.ok(took >= RULES.salvage.liftTime - 2 * SIM_DT && took <= RULES.salvage.liftTime + 6 + SIM_DT, `lift took ${took.toFixed(2)} s`); // plus the crane's turn, at most 3 s
  assert.ok(closest >= RULES.salvage.bodyRadius + RULES.light.bodyRadius, `the wreck swung through the hull (${closest.toFixed(2)} m from its centre)`);
  assert.ok(max < 1, `largest step of the wreck ${max.toFixed(3)} m`);
  assert.ok(max / SIM_DT <= 8.5, `wreck peak speed ${(max / SIM_DT).toFixed(1)} m/s`);
  assert.ok(maxTurn < 0.2, `largest turn of the wreck ${maxTurn.toFixed(3)} rad`);
  assert.ok(front ? Math.hypot(s.tow.x - lay.x, s.tow.z - lay.z) > 8 : Math.hypot(s.tow.x - lay.x, s.tow.z - lay.z) < 1.5, 'the Mule backed up to it (story 16): it is lifted almost straight up behind the tank');
});

test('the tank stands still during the lift and the wreck leaves the ground at once', () => {
  const m = setup();
  const s = m.tanks[0];
  orderSalvage(m, 0, [s.id], 900);
  for (let i = 0; i < secs(30) && !s.tow; i++) stepMatch(m);
  for (let i = 0; i < secs(1); i++) stepMatch(m); // brake
  const x = s.x, z = s.z;
  while (s.tow?.lift !== undefined && s.tow.lift < 0.9) stepMatch(m);
  assert.ok(Math.hypot(s.x - x, s.z - z) < 0.2, 'no driving while the crane lifts');
  assert.equal(s.path, null);
});

test('lift and the door state ride in snapshots and full state: a reconnect mid-lift shows the pose', () => {
  const m = setup();
  const s = m.tanks[0];
  orderSalvage(m, 0, [s.id], 900);
  while (!(s.tow?.lift > 0.5)) stepMatch(m);
  const wire = (o) => JSON.parse(JSON.stringify(o));
  for (const u of [decodeSnap(wire(encodeSnap(m, [], 0, 0))).tanks, decodeFull(wire(encodeFull(m, 0))).tanks].map((a) => a.find((k) => k.id === s.id))) {
    assert.ok(Math.abs(u.tow.lift - s.tow.lift) < 1e-3);
    assert.ok(Math.abs(u.tow.x - s.tow.x) < 0.01 && Math.abs(u.tow.z - s.tow.z) < 0.01);
    assert.ok(Math.abs(u.tow.turret - s.tow.turret) < 1e-3);
  }
});

test('the salvage door is on another face than the build door, off the footprint, reachable on every level and side', () => {
  assert.equal(DOOR_COUNT, DOORS.length);
  assert.deepEqual(DOORS.map((d) => d.name), ['build', 'salvage', 'repair']);
  for (const name of LEVELS) {
    const level = levels[name], nav = buildNavGrid(level);
    for (const site of level.baseSites) {
      const b = doorPlane(site, 0), p = doorPlane(site, 1);
      assert.ok(b.nx * p.nx + b.nz * p.nz < 0.1, 'a different face');
      assert.ok(baseDistance(site, p.x + p.nx * 4, p.z + p.nz * 4) > 0, 'outside the footprint');
      for (const d of [8, 11]) assert.ok(speedAt(nav, p.x + p.nx * d, p.z + p.nz * d) > 0, `${name} side ${site.side}: drivable ${d} m out`);
      assert.ok(speedAt(nav, p.x + p.nx * 6.1 + p.tx * 5, p.z + p.nz * 6.1 + p.tz * 5) > 0, `${name} side ${site.side}: the way out sideways`);
    }
  }
});

/** Runs until the salvaged event; returns the log of {step, hid, door} and the match. */
function deliver(m, until = secs(90)) {
  const log = [];
  for (let i = 0; i < until; i++) {
    stepMatch(m);
    const ev = drainEvents(m);
    const t = m.tanks.find((k) => k.exit?.door === 1);
    log.push({ i, hid: t?.exit.hid ?? 0, paid: ev.some((e) => e.type === 'salvaged'), exit: !!t });
    if (ev.some((e) => e.type === 'salvaged')) break;
  }
  return log;
}

test('delivery goes through the salvage door: the door opens first, the pay comes only once the wreck is wholly inside', () => {
  for (const name of LEVELS) for (const side of [0, 1]) {
    const m = setup(name, { side });
    const s = m.tanks[0];
    m.money = [0, 0];
    orderSalvage(m, side, [s.id], 900);
    const door = salvageDoor(m, side);
    const flags = newDoorFlags();
    let opened = false, paidAt = null, moneyBefore = null;
    for (let i = 0; i < secs(90) && paidAt === null; i++) {
      const income = m.money[side], tow = s.tow && { x: s.tow.x, z: s.tow.z };
      stepMatch(m);
      doorWanted(m.tanks, flags);
      if (flags[side * DOOR_COUNT + 1]) opened = true;
      if (drainEvents(m).some((e) => e.type === 'salvaged')) { paidAt = i; moneyBefore = income; assert.ok(-((tow.x - door.x) * door.nx + (tow.z - door.z) * door.nz) >= RULES.light.bodyRadius, `${name}: paid with the wreck wholly inside`); }
      else if (s.tow && !s.exit?.hid) assert.ok(m.money[side] - income <= Math.ceil(incomeAt(m.time) * SIM_DT), 'no pay on the way (a step of income is the rate / 30: 83 or 84 at 2.5K/s)');
    }
    assert.ok(paidAt !== null, `${name} side ${side}: delivered`);
    assert.ok(opened, 'the salvage door was asked open');
    assert.equal(s.tow, null, 'the wreck is gone');
    assert.ok(m.money[side] - moneyBefore >= 25000);
    assert.equal(s.exit.door, 1);
    assert.equal(s.exit.hid & 1, 1, 'the tank is hidden inside');
    assert.ok(door);
  }
});

test('afterwards the tank drives out, the door closes, and automatic mode carries on with the next wreck', () => {
  const m = setup('island_03');
  const s = m.tanks[0], site = levels.island_03.baseSites[0];
  s.auto = true;
  m.wrecks.length = 0;
  m.wrecks.push({ id: 900, side: 1, kind: 'light', x: site.x + 50, z: site.z, heading: 0.5, turret: 1 });
  orderSalvage(m, 0, [s.id], 900);
  s.auto = true;
  deliver(m);
  m.wrecks.push({ id: 901, side: 1, kind: 'light', x: site.x + 60, z: site.z + 4, heading: 0, turret: 0 });
  const flags = newDoorFlags();
  for (let i = 0; i < secs(20) && s.exit; i++) stepMatch(m);
  assert.equal(s.exit, null, 'out and the door shut');
  assert.deepEqual(doorWanted(m.tanks, flags), [0, 0, 0, 0, 0, 0]);
  assert.ok(baseDistance(site, s.x, s.z) > 0, 'outside the footprint');
  assert.equal(m.build[0].dockId, null);
  let again = false;
  for (let i = 0; i < secs(30) && !again; i++) { stepMatch(m); again = s.fetch === 901 || s.tow?.id === 901; }
  assert.ok(again, 'auto fetched the next wreck');
});

test('one salvager inside at a time; the second waits outside and is paid after the first', () => {
  const m = setup('island_03', { tanks: 2 });
  const [a, b] = m.tanks;
  a.auto = b.auto = true;
  const paid = [];
  let both = 0;
  for (let i = 0; i < secs(150) && paid.length < 2; i++) {
    stepMatch(m);
    for (const e of drainEvents(m)) if (e.type === 'salvaged') paid.push({ id: e.id, i });
    if (a.exit?.door === 1 && b.exit?.door === 1 && !a.exit.arrived && !b.exit.arrived) both++;
  }
  assert.equal(paid.length, 2, 'both delivered');
  assert.notEqual(paid[0].id, paid[1].id);
  assert.equal(both, 0, 'never two inside at once');
});

test('the lift and the delivery are deterministic', () => {
  const run = () => {
    const m = setup('island_03', { tanks: 2 });
    m.tanks.forEach((t, i) => { t.auto = true; orderSalvage(m, 0, [t.id], 900 + i); t.auto = true; });
    const out = [];
    for (let i = 0; i < secs(100); i++) { stepMatch(m); out.push(JSON.stringify(drainEvents(m)), m.tanks.map((t) => [t.x, t.z, t.heading, t.tow?.x, t.tow?.lift, t.exit?.hid]).join()); }
    return out.join('|') + m.money.join();
  };
  assert.equal(run(), run());
});

test('without a base building a load is still paid within deliverRadius of the HQ', async () => {
  const level = { ...levels.island_03, baseSites: [] };
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, opening: false });
  const hq = m.hqs[0];
  m.tanks = [createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: hq.x + 30, z: hq.z, heading: 0 })];
  m.wrecks.push({ id: 900, side: 1, kind: 'light', x: hq.x + 50, z: hq.z, heading: 0, turret: 0 });
  orderSalvage(m, 0, [m.tanks[0].id], 900);
  const log = deliver(m);
  assert.ok(log[log.length - 1].paid && !log[log.length - 1].exit, 'paid at the HQ, no door');
});

test('a lifting tank refuses move, salvage and auto orders as busy', () => {
  const m = setup();
  const s = m.tanks[0];
  orderSalvage(m, 0, [s.id], 900);
  while (!(s.tow?.lift > 0.2)) stepMatch(m);
  m.wrecks.push({ id: 950, side: 1, kind: 'light', x: s.x + 20, z: s.z, heading: 0, turret: 0 });
  assert.deepEqual(orderMove(m, 0, [s.id], s.x - 30, s.z), { ok: false, reason: 'busy' });
  assert.deepEqual(orderSalvage(m, 0, [s.id], 950), { ok: false, reason: 'busy' });
  assert.deepEqual(orderAuto(m, 0, [s.id], true), { ok: false, reason: 'busy' });
  assert.equal(s.path, null);
});

test('a loaded tank resting in the sliver beside the door wall still gets a route to the approach point', () => {
  const m = setup();
  const s = m.tanks[0], p = salvageDoor(m, 0);
  s.tow = { id: 900, side: 1, kind: 'light', x: s.x, z: s.z, heading: 0, turret: 0, prevX: s.x, prevZ: s.z, prevHeading: 0 };
  s.x = p.x + p.nx * 9 - p.tx * 0 + p.nx * -7; s.z = p.z + p.nz * 9 + p.nz * -7; // 2 m out: near the approach point, not on its outer side
  s.prevX = s.x; s.prevZ = s.z;
  s.path = null;
  for (let i = 0; i < secs(30) && !s.exit; i++) stepMatch(m);
  assert.ok(s.exit, 'it docked instead of resting in the sliver');
});
