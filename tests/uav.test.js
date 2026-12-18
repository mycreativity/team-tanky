// The Kestrel (issue #263; src/sim/uav.js): the rack opens standing and folds before driving, drones are made every makeTime s up to four,
// at most two in the air, watch and strike orders, a driving target slips away, two drones do not kill a Scorpion and three do, Hares and the
// Mantis shoot drones down, drones see for their side, what the enemy is told, the match sleeps when idle, determinism.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, hasDrones } from '../src/sim/kinds.js';
import { createMatch, orderMove, stepMatch } from '../src/sim/match.js';
import { matchBusy, orderAttack } from '../src/sim/combat.js';
import { dronesOf, orderDrone, readyOf } from '../src/sim/uav.js';
import { eventVisibleTo, maskEvent, visibleTo } from '../src/sim/vision.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });

/** A sandbox match with a side-0 Kestrel at the origin (its rack open unless `closed`) and the given side-1 units [kind, x, z]. The default
 * target is a side-1 Kestrel: gunless and light, as the Mule was before #294 (it is never ordered, so it sends no drone). */
function setup({ seed = 1, closed = false, enemy = [['uav', 100, 0]], own = [] } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed });
  m.tanks = [];
  const k = createTank({ id: m.nextId++, side: 0, kind: 'uav', x: 0, z: 0, heading: 0 });
  if (!closed) { k.deploy = 2; k.unfold = 1; }
  m.tanks.push(k);
  const add = (side) => ([kind, x, z]) => { const t = createTank({ id: m.nextId++, side, kind, x, z, heading: Math.PI }); m.tanks.push(t); return t; };
  const foes = enemy.map(add(1)), mine = own.map(add(0));
  return { m, k, foes, mine };
}
function run(m, s, out = []) {
  for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(m); out.push(...m.events); m.events.length = 0; }
  return out;
}
/** Keeps the side-0 view of `t` true: a packed Mantis of side 0 standing on it (so strike orders see it), gunless, never shot at. */
function spot(m, t) {
  const s = createTank({ id: m.nextId++, side: 0, kind: 'airdefence', x: t.x - 12, z: t.z + 12, heading: 0 });
  m.tanks.push(s);
  return s;
}

test('the kind: Kestrel, a light unarmed truck from the wheeled extension (#295), at most two a side; RULES.uav as the spec', () => {
  const k = KINDS.uav;
  assert.deepEqual([k.buyAt, k.needLevel, k.max, k.gun, k.weapon, k.armour], ['extWheeled', undefined, 2, null, 'drone', 'light']);
  assert.ok(hasDrones('uav') && !hasDrones('artillery'));
  const r = RULES.uav;
  assert.deepEqual([r.hp, r.drones, r.startDrones, r.makeTime, r.inAir, r.watchRange, r.watchSpeed, r.hoverTime, r.droneSight, r.strikeRange, r.strikeSpeed, r.diveTime, r.diveReach, r.loiterTime, r.strikeDamage, RULES.cost.uav, RULES.buildTime.uav, RULES.vision.uav],
    [90, 4, 2, 25, 2, 150, 20, 25, 35, 120, 18, 1, 20, 6, 40, 200000, 14, 40]);
  assert.deepEqual(RULES.damageTable.drone, { light: 1, medium: 1, heavy: 0.4, building: 2 });
});

test('the rack opens by itself in openTime s once it stands, folds before it drives, and a closed rack sends nothing', () => {
  const { m, k, foes } = setup({ closed: true });
  k.x = 200; k.z = 150; foes[0].x = 290; foes[0].z = 150; // on drivable ground (the origin is not)
  spot(m, foes[0]);
  assert.equal(orderDrone(m, 0, { target: foes[0].id }).ok, true, 'the order waits');
  run(m, RULES.uav.openTime - 0.2);
  assert.equal(k.deploy, 1);
  assert.equal(m.drones.length, 0, 'not open yet: nothing sent');
  run(m, 0.4);
  assert.equal(k.deploy, 2);
  assert.equal(m.drones.length, 1, 'open: the waiting order goes');
  const x0 = k.x;
  assert.equal(orderMove(m, 0, [k.id], 150, 120).ok, true);
  run(m, RULES.uav.foldTime - 0.2);
  assert.equal(k.x, x0, 'it does not drive while it folds');
  run(m, 4);
  assert.equal(k.deploy, 0);
  assert.ok(Math.hypot(k.x - x0, k.z - 150) > 1, 'folded, it drives');
});

test('a drone is made every makeTime s while there is room, up to four (drones in the air count)', () => {
  const { m, k } = setup({ enemy: [] });
  assert.equal(k.aboard, 2);
  run(m, RULES.uav.makeTime + 0.1);
  assert.equal(k.aboard, 3);
  run(m, RULES.uav.makeTime);
  assert.equal(k.aboard, 4);
  run(m, RULES.uav.makeTime);
  assert.equal(k.aboard, 4, 'full');
  assert.deepEqual(dronesOf(m, k), { aboard: 4, max: 4, ready: 2, next: null });
});

test('at most two of one truck in the air; a third order waits until one is back', () => {
  const { m, k } = setup({ enemy: [] });
  k.aboard = 4;
  assert.equal(orderDrone(m, 0, { x: 100, z: 0 }).ok, true);
  run(m, 0.2);
  assert.equal(orderDrone(m, 0, { x: 0, z: 100 }).ok, true);
  run(m, 0.2);
  assert.equal(m.drones.length, 2);
  assert.equal(readyOf(m, k), 0);
  assert.deepEqual(orderDrone(m, 0, { x: -100, z: 0 }), { ok: false, reason: 'drones' });
  assert.deepEqual(orderDrone(m, 0, { x: 400, z: 0 }), { ok: false, reason: 'drones' });
});

test('watch: out to the point, hovers hoverTime s and its side sees round it, then back into the rack', () => {
  const { m, k, foes } = setup({ enemy: [['uav', 120, 10]] });
  k.make = 1e9; // no new drone meanwhile
  assert.equal(visibleTo(m, 0, 120, 10), false, 'not seen at first');
  assert.deepEqual(orderDrone(m, 0, { x: 300, z: 0 }), { ok: false, reason: 'range' });
  assert.equal(orderDrone(m, 0, { x: 120, z: 0 }).ok, true);
  const ev = run(m, 120 / RULES.uav.watchSpeed + 1);
  assert.ok(ev.some((e) => e.type === 'droneLaunch' && e.truck === k.id && e.mode === 'watch'));
  assert.equal(m.drones[0].phase, 'hover');
  assert.equal(k.aboard, 1);
  assert.ok(visibleTo(m, 0, foes[0].x, foes[0].z), 'the drone shows the enemy Kestrel');
  run(m, RULES.uav.hoverTime + 120 / RULES.uav.watchSpeed + 2, ev);
  assert.equal(m.drones.length, 0);
  assert.ok(ev.some((e) => e.type === 'droneHome'));
  assert.equal(k.aboard, 2, 'it lands again');
});

test('strike: a standing enemy Kestrel takes strikeDamage a drone; two do not destroy a Scorpion, three do', () => {
  const { m, k, foes } = setup({ enemy: [['uav', 100, 0], ['artillery', 90, 40]] });
  const [foe, sc] = foes;
  spot(m, foe);
  assert.equal(orderDrone(m, 0, { target: foe.id }).ok, true);
  const ev = run(m, 100 / RULES.uav.strikeSpeed + 3);
  assert.ok(ev.some((e) => e.type === 'hit' && e.id === foe.id && e.damage === 40), 'one hit of 40');
  assert.equal(foe.hp, RULES.uav.hp - 40);
  assert.equal(k.aboard, 1, 'a dive is spent');
  k.aboard = 4; k.make = 1e9; // no new ones, plenty aboard
  for (let i = 0; i < 2; i++) { assert.equal(orderDrone(m, 0, { target: sc.id }).ok, true); run(m, 10); }
  assert.ok(sc.hp > 0, `two drones leave it alive (${sc.hp})`);
  assert.equal(orderDrone(m, 0, { target: sc.id }).ok, true);
  run(m, 10);
  assert.ok(!m.tanks.includes(sc), 'three destroy it');
});

test('a target that drives away slips out: no dive without it within diveReach, and the drone flies back', () => {
  const { m, k, foes } = setup({ enemy: [['buggy', 100, 0]] });
  const hare = foes[0];
  hare.reload = 1e9; // its gun stays quiet
  k.make = 1e9;
  const eye = spot(m, hare);
  assert.equal(orderDrone(m, 0, { target: hare.id }).ok, true);
  run(m, 0.5);
  hare.x = 100; hare.z = -60; eye.z = -30; // it has gone while the drone flies
  const ev = run(m, 100 / RULES.uav.strikeSpeed + RULES.uav.loiterTime + 1);
  assert.ok(!ev.some((e) => e.type === 'hit' || e.type === 'miss'), 'no dive');
  assert.equal(m.drones[0]?.phase, 'back');
  run(m, 15, ev);
  assert.ok(ev.some((e) => e.type === 'droneHome'));
  assert.equal(hare.hp, RULES.buggy.hp);
  assert.equal(k.aboard, 2);
});

test('a target that drives on during the dive is missed: the drone digs a crater and is spent', () => {
  const { m, foes } = setup({ enemy: [['uav', 100, 0]] });
  const foe = foes[0];
  spot(m, foe);
  assert.equal(orderDrone(m, 0, { target: foe.id }).ok, true);
  const ev = [];
  for (let i = 0; i < 400 && !m.drones.some((d) => d.phase === 'dive'); i++) run(m, SIM_DT, ev);
  assert.equal(m.drones[0].phase, 'dive');
  foe.x += 8; // it drove on
  run(m, RULES.uav.diveTime + 0.2, ev);
  assert.ok(ev.some((e) => e.type === 'miss'));
  assert.equal(foe.hp, RULES.uav.hp);
  assert.equal(m.drones.length, 0);
});

test('a strike only on a target the side sees; heavy armour takes 0.4, a building twice', () => {
  const { m, foes } = setup({ enemy: [['heavy', 100, 0]] });
  assert.deepEqual(orderDrone(m, 0, { target: foes[0].id }), { ok: false, reason: 'invalid' }, 'unseen');
  spot(m, foes[0]);
  foes[0].reload = 1e9;
  assert.equal(orderDrone(m, 0, { target: foes[0].id }).ok, true);
  run(m, 10);
  assert.equal(foes[0].hp, RULES.heavy.hp - 40 * 0.4);
});

test('an attack order is refused: the truck has no gun (the page sends a strike instead)', () => {
  const { m, k, foes } = setup();
  spot(m, foes[0]);
  assert.equal(orderAttack(m, 0, [k.id], foes[0].id).ok, false);
});

test('Hares shoot drones down: two beside a Kestrel stop most strikes', () => {
  let sent = 0, down = 0, hits = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const { m, k, foes } = setup({ seed, enemy: [['uav', 100, 0], ['buggy', 104, 6], ['buggy', 104, -6]] });
    for (const f of foes) f.reload = f.kind === 'buggy' ? 0 : f.reload;
    m.tanks.filter((t) => t.kind === 'buggy').forEach((t) => { t.target = null; });
    spot(m, foes[0]);
    k.aboard = 1; k.make = 1e9;
    assert.equal(orderDrone(m, 0, { target: foes[0].id }).ok, true);
    const ev = run(m, 12);
    sent++;
    down += ev.filter((e) => e.type === 'droneDown').length;
    hits += ev.filter((e) => e.type === 'hit' && e.id === foes[0].id).length;
    assert.ok(ev.some((e) => e.type === 'droneShot'), 'the Hares fire at it');
  }
  assert.ok(down >= sent - 2, `most are shot down (${down} of ${sent}, ${hits} hits)`);
});

test('a watch point off the island is moved onto its edge', () => {
  const { m, k } = setup();
  k.x = m.level.minX + 20; k.z = 0; // the truck near the west edge
  assert.equal(orderDrone(m, 0, { x: m.level.minX - 40, z: 0 }).ok, true);
  assert.equal(m.droneOrders[0].x, m.level.minX);
});

test('a Hare fires only at a drone its side sees', () => {
  const shotsWith = (sight) => {
    const keep = RULES.vision.buggy;
    RULES.vision.buggy = sight;
    try {
      const { m, k, foes } = setup({ enemy: [['buggy', 60, 0]] });
      foes[0].reload = 0; k.make = 1e9;
      assert.equal(orderDrone(m, 0, { x: 60, z: 18 }).ok, true); // a watch 18 m from the Hare: within its reach (25 m)
      return run(m, 10).filter((e) => e.type === 'droneShot').length;
    } finally { RULES.vision.buggy = keep; }
  };
  assert.equal(shotsWith(5), 0, 'a Hare that sees 5 m does not see the drone: no shot');
  assert.ok(shotsWith(85) > 0, 'with its normal sight it fires');
});

test('a deployed Mantis shoots drones over its circle down', () => {
  let down = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const { m, k, foes } = setup({ seed, enemy: [['uav', 100, 0], ['airdefence', 110, 10]] });
    const aa = foes[1]; aa.deploy = 2; aa.unfold = 1;
    spot(m, foes[0]);
    k.make = 1e9;
    assert.equal(orderDrone(m, 0, { target: foes[0].id }).ok, true);
    const ev = run(m, 12);
    assert.ok(ev.some((e) => e.type === 'shot' && e.id === aa.id && e.aa), 'it launches at the drone');
    down += ev.filter((e) => e.type === 'droneDown' && e.by === aa.id).length;
  }
  assert.ok(down >= 4, `most drones downed (${down} of 8)`);
});

test('a Mantis fires one rocket at a drone: one it missed flies on and dives (the spec\'s "3 in 4")', () => {
  const { m, k, foes } = setup({ seed: 1, enemy: [['uav', 100, 0], ['airdefence', 110, 10]] });
  const aa = foes[1]; aa.deploy = 2; aa.unfold = 1;
  spot(m, foes[0]);
  k.make = 1e9;
  m.rng = () => 0.99; // every draw a miss
  assert.equal(orderDrone(m, 0, { target: foes[0].id }).ok, true);
  const ev = run(m, 14);
  assert.equal(ev.filter((e) => e.type === 'shot' && e.id === aa.id && e.aa).length, 1, 'one rocket, never a second at the same drone');
  assert.ok(foes[0].hp < RULES.uav.hp, 'the drone it missed dives on the enemy Kestrel');
});

test('what the enemy is told: launches and landings never, a drone shot down only where it sees', () => {
  const { m, k, foes } = setup({ enemy: [['uav', 100, 0]] });
  spot(m, foes[0]);
  orderDrone(m, 0, { target: foes[0].id });
  const ev = run(m, 1);
  const launch = ev.find((e) => e.type === 'droneLaunch');
  assert.ok(launch);
  assert.equal(eventVisibleTo(m, 1, launch), false);
  assert.equal(eventVisibleTo(m, 0, launch), true);
  const far = { type: 'droneDown', id: 999, side: 0, by: foes[0].id, x: -200, y: 20, z: 0 };
  assert.equal(eventVisibleTo(m, 1, far), false);
  assert.equal(eventVisibleTo(m, 1, { ...far, x: 100, z: 0 }), true);
  const shot = { type: 'droneShot', id: 12345, side: 1, drone: 1, x: 0, y: 2, z: 0, to: { x: 1, y: 16, z: 0 }, hit: false };
  assert.equal('id' in maskEvent(m, 0, shot), false, 'an unknown (hidden) Hare is not named');
  assert.ok(k.id);
});

test('an idle Kestrel with a full rack lets the match sleep; making a drone or one in the air keeps it awake', () => {
  const { m, k } = setup({ enemy: [] });
  k.aboard = 4;
  run(m, 0.1);
  assert.equal(matchBusy(m), false);
  k.aboard = 3;
  assert.equal(matchBusy(m), true, 'making one');
  k.aboard = 4;
  orderDrone(m, 0, { x: 60, z: 0 });
  assert.equal(matchBusy(m), true, 'an order waits');
  run(m, 0.2);
  assert.equal(matchBusy(m), true, 'one in the air');
});

test('deterministic: the same seed gives the same drones and events', () => {
  const once = () => {
    const { m, foes } = setup({ seed: 7, enemy: [['uav', 100, 0], ['buggy', 104, 6]] });
    spot(m, foes[0]);
    orderDrone(m, 0, { target: foes[0].id });
    const ev = run(m, 20);
    return JSON.stringify(ev) + JSON.stringify(m.drones);
  };
  assert.equal(once(), once());
});

test('the wire: own drones always, the enemy\'s only while the point under them is seen; racks and the own route; the drone order', async () => {
  const { encodeSnap, decodeSnap, encodeFull, decodeFull, parseClientMessage } = await import('../src/net/protocol.js');
  const { m, k, foes } = setup({ enemy: [['airdefence', 100, 0]] }); // a packed Mantis: no gun, no rack of its own
  k.make = 1e9;
  assert.equal(orderDrone(m, 0, { x: -120, z: 0 }).ok, true); // away from the enemy
  run(m, 2);
  const wire = (msg) => JSON.parse(JSON.stringify(msg));
  const own = decodeSnap(wire(encodeSnap(m, [], 0, 0)));
  assert.equal(own.drones.length, 1);
  assert.equal(own.tanks.find((t) => t.id === k.id).aboard, 1);
  const enemy = decodeSnap(wire(encodeSnap(m, [], 0, 1)));
  assert.equal(enemy.drones.length, 0, 'not seen: not sent');
  assert.equal(enemy.tanks.some((t) => t.id === k.id), false);
  const d = m.drones[0];
  const eye = createTank({ id: m.nextId++, side: 1, kind: 'buggy', x: d.x + 5, z: d.z, heading: 0 });
  eye.reload = 1e9;
  m.tanks.push(eye);
  const seen = decodeFull(wire(encodeFull(m, 1)));
  assert.equal(seen.drones.length, 1, 'seen now: sent where it is');
  assert.deepEqual(Object.keys(seen.drones[0]).sort(), ['dive', 'heading', 'id', 'side', 'x', 'y', 'z']);
  const route = encodeFull(m, 0).routes[k.id];
  assert.deepEqual([route.drones, route.aboard], [1, 1]);
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'drone', target: 7 })), { type: 'drone', target: 7 });
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'drone', x: 1, z: 2, ids: [3] })), { type: 'drone', x: 1, z: 2, ids: [3] });
  assert.equal(parseClientMessage(JSON.stringify({ type: 'drone', x: 'a', z: 2 })), null);
  assert.equal(foes.length, 1);
  // An enemy that sees the truck is never told how many drones lie in its rack: no rack entry, so its page shows it full.
  const near = createTank({ id: m.nextId++, side: 1, kind: 'buggy', x: k.x + 10, z: k.z, heading: 0 });
  near.reload = 1e9;
  m.tanks.push(near);
  for (const msg of [encodeFull(m, 1), encodeSnap(m, [], 0, 1)]) {
    assert.ok(msg.tanks.some((t) => t[0] === k.id), 'the truck is seen');
    assert.equal((msg.racks ?? []).length, 0, 'no rack count for an enemy Kestrel');
  }
  assert.equal(decodeFull(wire(encodeFull(m, 1))).tanks.find((t) => t.id === k.id).aboard, RULES.uav.drones, 'drawn full');
  assert.deepEqual(wire(encodeFull(m, 0)).racks, [[k.id, 1]], 'the own side keeps its count');
});
