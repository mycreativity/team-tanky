// The Bat (issue #264; src/sim/jammer.js): [Blackout] at a place in reach, the charge, the pulse, what goes dark (buildings in the circle only), a
// Mantis that stops, missiles and drones that fall, a hit that breaks the charge, a move that cancels it, the recharge, determinism, the fog and the wire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, levelOf } from '../src/sim/kinds.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, orderAttack, orderMove, stepMatch } from '../src/sim/match.js';
import { addStructure, footprint, hqOf, structureMaxHp } from '../src/sim/structures.js';
import { joinCable, startCable } from '../src/sim/power.js';
import { blackoutAt, blackoutBusy, hintPoint, orderBlackout } from '../src/sim/jammer.js';
import { orderDrone } from '../src/sim/uav.js';
import { fireShell } from '../src/sim/combat.js';
import { eventVisibleTo, maskEvent, seesTank } from '../src/sim/vision.js';
import { blackoutsShown, decodeFull, decodeSnap, encodeFull, encodeSnap, parseClientMessage } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { REAL_HQ_POWER } from './helpers/hq.js';

RULES.power.hq = REAL_HQ_POWER;
const level = fixtureLevel({ pocket: false });
const b0 = baseOf(level, 0);
const R = RULES.jammer;
const run = (m, s) => { const ev = []; for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(m); ev.push(...drainEvents(m)); } return ev; };
const wire = (msg) => JSON.parse(JSON.stringify(msg));

function put(m, kind, x, z, side = 0) {
  const s = addStructure(m, side, kind, footprint(level, kind, x, z, 0), { cost: 0, buildTime: 1 });
  s.built = 1; s.hp = structureMaxHp(s);
  return s;
}
function cable(m, a, b) { joinCable(m, startCable(m, a.side, a.id, [{ x: a.x, z: a.z }, { x: b.x, z: b.z }]), b.id); }
function unit(m, kind, x, z, side = 0) { const t = createTank({ id: m.nextId++, side, kind, x, z }); m.tanks.push(t); return t; }

/** Side 0: an HQ, a Workshop by it (joined) and a gun turret 90 m away (joined); side 1: a Bat 50 m from the turret. */
function setup({ seed = 3 } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed, scrap: false });
  m.tanks = [];
  const hq = put(m, 'hq', b0.x, b0.z), ws = put(m, 'workshop', b0.x + 30, b0.z), gun = put(m, 'gunTurret', b0.x + 90, b0.z);
  cable(m, hq, ws); cable(m, hq, gun);
  const bat = unit(m, 'jammer', b0.x + 140, b0.z, 1);
  m.events.length = 0;
  stepMatch(m); drainEvents(m);
  return { m, hq, ws, gun, bat };
}

test('the kind: Bat, a light unarmed truck from the Workshop at level 2, at most two, medium in the loadout; RULES.jammer', () => {
  const k = KINDS.jammer;
  assert.deepEqual([k.buyAt, k.needLevel, k.weapon, k.gun, k.max, k.armour, levelOf('jammer')], ['workshop', 2, null, null, 2, 'light', 'medium']);
  assert.deepEqual([R.hp, R.reach, R.radius, R.chargeTime, R.raiseTime, R.blackoutTime, R.recharge, R.brokenRecharge, RULES.cost.jammer, RULES.buildTime.jammer, RULES.vision.jammer],
    [100, 60, 40, 4, 1.5, 12, 60, 30, 150000, 12, 40]);
});

test('the order: only an own live Bat, only within reach; it has no gun for an attack order', () => {
  const { m, bat, gun } = setup();
  assert.equal(orderAttack(m, 1, [bat.id], gun.id).ok, false);
  assert.equal(orderBlackout(m, 0, bat.id, gun.x, gun.z).reason, 'invalid', 'not the sender\'s');
  assert.equal(orderBlackout(m, 1, bat.id, bat.x - R.reach - 1, bat.z).reason, 'reach');
  assert.equal(orderBlackout(m, 1, bat.id, gun.x, gun.z).ok, true);
  assert.equal(orderBlackout(m, 1, bat.id, gun.x, gun.z).reason, 'busy');
});

test('the charge, the pulse: after chargeTime the buildings in the circle have no power and fire nothing, the others keep theirs; all back after blackoutTime', () => {
  const { m, hq, ws, gun, bat } = setup();
  const foe = unit(m, 'light', gun.x + 15, gun.z + 10, 1); foe.hp = 1e6; // a target in the turret's range
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  let ev = run(m, 1);
  assert.equal(m.blackouts.length, 1);
  assert.equal(m.blackouts[0].state, 'charge');
  assert.equal(gun.powered, true, 'not yet');
  assert.ok(bat.unfold > 0.5, 'the masts rise');
  ev = run(m, R.chargeTime - 1 + 0.1);
  assert.ok(ev.some((e) => e.type === 'blackoutPulse'));
  assert.deepEqual([gun.powered, gun.dark, ws.powered, ws.dark, hq.dark], [false, true, true, false, false], 'only the turret is in the circle');
  assert.ok(blackoutAt(m, gun.x + R.radius - 1, gun.z));
  assert.ok(!blackoutAt(m, gun.x + R.radius + 1, gun.z));
  ev = run(m, R.blackoutTime - 0.5);
  assert.ok(!ev.some((e) => e.type === 'shot' && e.id === gun.id), 'the turret holds its fire in the dark');
  assert.equal(bat.recharge > 0, true);
  ev = run(m, 1);
  assert.ok(ev.some((e) => e.type === 'blackoutEnd'));
  assert.deepEqual([gun.powered, gun.dark, m.blackouts.length], [true, false, 0]);
  ev = run(m, 4);
  assert.ok(ev.some((e) => e.type === 'shot' && e.id === gun.id), 'it fires again');
});

test('it works on both sides: the own buildings in the circle go dark too', () => {
  const { m, bat } = setup();
  const own = put(m, 'gunTurret', bat.x - 30, bat.z, 1);
  orderBlackout(m, 1, bat.id, bat.x - 30, bat.z);
  run(m, R.chargeTime + 0.1);
  assert.equal(own.dark, true);
  assert.equal(own.powered, false);
});

test('an HQ in the circle holds its launcher; a Plant there still feeds the buildings outside', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 4, scrap: false });
  m.tanks = [];
  const hq = put(m, 'hq', b0.x, b0.z), plant = put(m, 'plant', b0.x + 120, b0.z), gun = put(m, 'gunTurret', b0.x + 180, b0.z);
  cable(m, plant, gun);
  const bat = unit(m, 'jammer', b0.x + 120, b0.z + 50, 1);
  const foe = unit(m, 'light', hq.x + 25, hq.z + 25, 1); foe.hp = 1e6;
  stepMatch(m); drainEvents(m);
  orderBlackout(m, 1, bat.id, plant.x, plant.z);
  run(m, R.chargeTime + 0.1);
  assert.deepEqual([plant.dark, gun.dark, gun.powered], [true, false, true], 'the turret outside keeps its power');
  bat.x = hq.x + 40; bat.z = hq.z; bat.prevX = bat.x; bat.prevZ = bat.z; bat.recharge = 0;
  orderBlackout(m, 1, bat.id, hq.x, hq.z);
  run(m, R.chargeTime + 0.1);
  assert.equal(hq.dark, true);
  const ev = run(m, 5);
  assert.ok(!ev.some((e) => e.type === 'shot' && e.id === hq.id), 'the HQ launcher is quiet');
});

test('a hit breaks the charge (brokenRecharge); a move order cancels it with no recharge; a lost Bat takes its ring', () => {
  let { m, gun, bat } = setup();
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  run(m, 1);
  bat.hp -= 10;
  let ev = run(m, 0.1);
  assert.ok(ev.some((e) => e.type === 'blackoutBroken' && e.hit === true));
  assert.equal(m.blackouts.length, 0);
  assert.ok(Math.abs(bat.recharge - R.brokenRecharge) < 0.2);
  ev = run(m, R.chargeTime);
  assert.ok(!ev.some((e) => e.type === 'blackoutPulse'));
  ({ m, gun, bat } = setup());
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  run(m, 1);
  orderMove(m, 1, [bat.id], bat.x + 30, bat.z);
  ev = run(m, 0.1);
  assert.ok(ev.some((e) => e.type === 'blackoutBroken' && e.hit === false));
  assert.equal(bat.recharge, 0);
  ev = run(m, 5);
  assert.equal(bat.deploy, 0, 'the masts folded');
  assert.ok(Math.hypot(bat.x - bat.prevX, bat.z - bat.prevZ) > 0 || bat.path === null, 'it drives once folded');
  ({ m, gun, bat } = setup());
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  run(m, 1);
  bat.hp = 0;
  run(m, 0.1);
  assert.equal(m.blackouts.length, 0);
});

test('the recharge: a second order is refused until it is over; the masts stay up until it drives', () => {
  const { m, gun, bat } = setup();
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  run(m, R.chargeTime + 0.1);
  assert.equal(orderBlackout(m, 1, bat.id, gun.x, gun.z).reason, 'recharge');
  assert.equal(bat.deploy, 2);
  assert.ok(blackoutBusy(m));
  run(m, R.recharge);
  assert.equal(orderBlackout(m, 1, bat.id, gun.x, gun.z).ok, true);
});

test('a deployed Mantis in the circle stops: no launch, no rearm', () => {
  const { m, gun, bat } = setup();
  const aa = unit(m, 'airdefence', gun.x - 10, gun.z + 10, 0);
  aa.deploy = 2; aa.unfold = 1; aa.rockets = 1; aa.rearm = 1;
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  run(m, R.chargeTime + 0.1);
  const before = [aa.rockets, aa.rearm];
  run(m, 3);
  assert.deepEqual([aa.rockets, aa.rearm], before);
});

test('a Viper\'s missile in the air over the circle falls at the pulse (#262, shell.missile); other shells fly on', () => {
  const { m, gun, bat } = setup();
  const viper = unit(m, 'atgm', gun.x + 70, gun.z + 1, 1), heavy = unit(m, 'heavy', gun.x + 70, gun.z - 6, 1), aim = unit(m, 'light', gun.x - 30, gun.z, 0);
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  run(m, R.chargeTime - 0.9);
  const missile = fireShell(m, viper, aim); missile.flight = 3; missile.t0 = m.time - 1;
  const shell = fireShell(m, heavy, aim); shell.flight = 3; shell.t0 = m.time - 1;
  assert.equal(missile.missile, true, 'combat.js marks the Viper\'s shell');
  assert.ok(!shell.missile);
  const ev = run(m, 1);
  assert.ok(ev.some((e) => e.type === 'blackoutDrop' && e.shell === missile.id));
  assert.equal(missile.hit, false);
  assert.ok(!shell.cut);
});

test('a Kestrel\'s drone in the air over the circle falls at the pulse (#263, match.drones); one outside flies on', () => {
  const { m, gun, bat } = setup();
  const k = unit(m, 'uav', gun.x - 30, gun.z, 0);
  assert.equal(orderDrone(m, 0, { x: gun.x, z: gun.z }).ok, true);
  run(m, RULES.uav.openTime + 3);
  assert.equal(orderDrone(m, 0, { x: gun.x - 120, z: gun.z }).ok, true);
  run(m, 1);
  assert.equal(m.drones.length, 2);
  const [inside, outside] = m.drones;
  assert.equal(inside.phase, 'hover');
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  const ev = run(m, R.chargeTime + 0.2);
  assert.ok(ev.some((e) => e.type === 'droneDown' && e.id === inside.id && e.by === bat.id));
  const down = ev.find((e) => e.type === 'droneDown' && e.id === inside.id);
  assert.equal(maskEvent(m, 0, down).by, bat.id, 'a Bat it sees is named');
  bat.x += 300; bat.prevX = bat.x; // out of everyone's sight
  assert.equal(seesTank(m, 0, bat), false);
  assert.equal('by' in maskEvent(m, 0, down), false, 'an unseen Bat is not named by the drone\'s loss (vision.js)');
  assert.ok(!ev.some((e) => e.type === 'droneDown' && e.id === outside.id));
  assert.deepEqual(m.drones.map((d) => d.id), [outside.id]);
  assert.equal(k.hp, RULES.uav.hp, 'nothing takes damage');
});

test('the hint: fixed per blackout, within hintRadius of the Bat, from a hash (no rng)', () => {
  for (let id = 1; id < 50; id++) {
    const p = hintPoint(id, 100, -50);
    assert.ok(Math.hypot(p.x - 100, p.z + 50) <= R.hintRadius + 1e-9);
    assert.deepEqual(hintPoint(id, 100, -50), p);
  }
});

test('the fog: the ring is told to both sides; the Bat\'s id and place only to its side or one that sees it', () => {
  const { m, gun, bat } = setup();
  bat.x = gun.x + 58; bat.prevX = bat.x; // out of the turret's 50 m sight; the HQ's and the Workshop's are further
  const rng = m.rng.state ?? null;
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  const ev = drainEvents(m), charge = ev.find((e) => e.type === 'blackoutCharge');
  assert.ok(eventVisibleTo(m, 0, charge) && eventVisibleTo(m, 1, charge));
  const told = maskEvent(m, 0, charge);
  assert.equal(told.bat, undefined);
  assert.ok(Math.hypot(told.hx - bat.x, told.hz - bat.z) <= R.hintRadius + 1e-9);
  assert.equal(maskEvent(m, 1, charge).bat, bat.id);
  assert.equal(m.rng.state ?? null, rng, 'no rng draw');
  const full = decodeFull(wire(encodeFull(m, 0)));
  assert.equal(full.blackouts.length, 1);
  assert.equal(full.blackouts[0].bat, null);
  assert.deepEqual([full.blackouts[0].x, full.blackouts[0].z, full.blackouts[0].r], [Math.round(gun.x * 100) / 100, Math.round(gun.z * 100) / 100, R.radius]);
  assert.equal(decodeFull(wire(encodeFull(m, 1))).blackouts[0].bat, bat.id);
  const snap = decodeSnap(wire(encodeSnap(m, [], 0, 0)));
  assert.equal(snap.blackouts.length, 1);
});

test('the wire: the blackout order parses; the own route carries the recharge', () => {
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'blackout', id: 5, x: 1.5, z: -2 })), { type: 'blackout', id: 5, x: 1.5, z: -2 });
  assert.equal(parseClientMessage(JSON.stringify({ type: 'blackout', id: 5, x: 'a', z: -2 })), null);
  const { m, gun, bat } = setup();
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  run(m, R.chargeTime + 0.1);
  const full = decodeFull(wire(encodeFull(m, 1)));
  assert.ok(full.routes[bat.id].recharge > 0);
  assert.equal(decodeFull(wire(encodeFull(m, 0))).routes[bat.id], undefined);
});

test('determinism: two matches with the same orders end the same', () => {
  const play = () => {
    const { m, gun, bat } = setup({ seed: 9 });
    unit(m, 'light', gun.x + 20, gun.z + 5, 1);
    orderBlackout(m, 1, bat.id, gun.x, gun.z);
    run(m, 20);
    return JSON.stringify([m.tanks.map((t) => [t.x, t.z, t.hp, t.recharge ?? 0]), m.structures.map((s) => [s.hp, s.powered]), m.blackouts]);
  };
  assert.equal(play(), play());
});

test('the sandbox draws the rings as online does (protocol.js blackoutsShown): the same list a full state gives the side', () => {
  const { m, gun, bat } = setup();
  orderBlackout(m, 1, bat.id, gun.x, gun.z);
  run(m, 1);
  for (const side of [0, 1]) assert.deepEqual(blackoutsShown(m, side), decodeFull(wire(encodeFull(m, side))).blackouts);
  assert.equal(blackoutsShown(m, 1)[0].bat, bat.id);
});
