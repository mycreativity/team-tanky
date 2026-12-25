// The Kestrel (issue #263; src/sim/uav.js): the rack opens standing and folds before driving, no drone it did not buy (#396, src/sim/loading.js),
// at most four in the air (#338), nothing leaves without an order and no order is lost (#396, #397), watch and strike orders, a driving target slips away, two drones do not kill a Scorpion and three do, Hares and the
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
import { createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { matchBusy, orderAttack } from '../src/sim/combat.js';
import { HOVER_R, aimOf, orderDrone, readyOf } from '../src/sim/uav.js';
import { emptyOf, orderLoad } from '../src/sim/loading.js';
import { eventVisibleTo, maskEvent, visibleTo } from '../src/sim/vision.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });

/** A sandbox match with a side-0 Kestrel at the origin (its rack open unless `closed`, 2 drones aboard) and the given side-1 units [kind, x, z]. The default
 * target is a side-1 Kestrel: gunless and light, as the Mule was before #294 (its rack is empty, so it sends no drone). */
function setup({ seed = 1, closed = false, enemy = [['uav', 100, 0]], own = [] } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed });
  m.tanks = [];
  const k = createTank({ id: m.nextId++, side: 0, kind: 'uav', x: 0, z: 0, heading: 0 });
  k.aboard = 2;
  if (!closed) { k.deploy = 2; k.unfold = 1; }
  m.tanks.push(k);
  const add = (side) => ([kind, x, z]) => { const t = createTank({ id: m.nextId++, side, kind, x, z, heading: Math.PI }); m.tanks.push(t); return t; };
  const foes = enemy.map(add(1));
  const mine = own.map(add(0));
  return { m, k, foes, mine };
}
function run(m, s, out = []) {
  for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(m); out.push(...m.events); m.events.length = 0; }
  return out;
}
/** Keeps the side-0 view of `t` true: a packed Mantis of side 0 standing on it (so strike orders see it), gunless, never shot at. */
function spot(m, t, off = 12) {
  const s = createTank({ id: m.nextId++, side: 0, kind: 'airdefence', x: t.x - off, z: t.z + 12, heading: 0 });
  m.tanks.push(s);
  return s;
}

test('the kind: Kestrel, a light unarmed truck from the wheeled extension (#295), at most two a side; RULES.uav as the spec', () => {
  const k = KINDS.uav;
  assert.deepEqual([k.buyAt, k.needLevel, k.max, k.gun, k.weapon, k.armour], ['extWheeled', undefined, 2, null, 'drone', 'light']);
  assert.ok(hasDrones('uav') && !hasDrones('artillery'));
  const r = RULES.uav;
  assert.deepEqual([r.hp, r.drones, r.startDrones, r.droneCost, r.loadTime, r.inAir, r.watchRange, r.watchSpeed, r.hoverTime, r.droneSight, r.strikeRange, r.strikeSpeed, r.diveTime, r.diveReach, r.loiterTime, r.strikeDamage, RULES.cost.uav, RULES.buildTime.uav, RULES.vision.uav],
    [90, 4, 4, 25000, 25, 4, 150, 20, 60, 35, 120, 18, 1, 20, 6, 40, 200000, 8, 40]);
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

const U = RULES.uav, NO = (reason) => ({ ok: false, reason });
const send = (m, n) => { for (let i = 0; i < n; i++) { assert.equal(orderDrone(m, 0, { x: 100, z: 10 * i }).ok, true); run(m, SIM_DT); } };

test('no drone without buying it (#396): an empty rack stays empty; an order fills all four places at once after loadTime s, paid at the order', () => {
  const { m, k } = setup({ enemy: [] });
  k.aboard = 0;
  run(m, 60);
  assert.equal(k.aboard, 0, 'it makes none itself');
  m.money[0] = 4 * U.droneCost + 5; const spent = m.stats[0].spent;
  assert.deepEqual(orderLoad(m, 0, k.id), { ok: true });
  assert.deepEqual([m.money[0], m.stats[0].spent - spent, k.aboard], [5, 100000, 0]);
  assert.deepEqual(orderLoad(m, 0, k.id), NO('loaded'), 'one order at a time');
  run(m, U.loadTime - 0.2);
  assert.equal(k.aboard, 0, 'all together');
  run(m, 0.3);
  assert.deepEqual([k.aboard, k.load, k.coming], [4, 0, 0]);
});

test('it loads anywhere, also while it drives', () => {
  const { m, k } = setup({ enemy: [], closed: true });
  k.x = 200; k.z = 150; k.aboard = 0; m.money[0] = 1e6;
  assert.equal(orderMove(m, 0, [k.id], 290, 150).ok, true);
  run(m, 1);
  assert.equal(orderLoad(m, 0, k.id).ok, true);
  const x0 = k.x;
  run(m, 3);
  assert.ok(k.speed > 0 && k.x > x0 + 5, 'the order does not stop it');
  run(m, U.loadTime - 2.9);
  assert.equal(k.aboard, 4);
});

test('who may buy (#396): only with nothing aboard; a drone in the air keeps its place and is not paid for; not with all in the air, too little money, for another side', () => {
  const { m, k, foes } = setup();
  m.money[0] = 60000;
  assert.deepEqual(orderLoad(m, 0, k.id), NO('loaded'), 'two aboard');
  k.aboard = 4; send(m, 4);
  assert.deepEqual([k.aboard, m.drones.length, emptyOf(m, k)], [0, 4, 0]);
  assert.deepEqual(orderLoad(m, 0, k.id), NO('flying'));
  m.drones.length = 3; // one lost
  assert.equal(emptyOf(m, k), 1);
  m.drones.length = 1;
  assert.deepEqual([emptyOf(m, k), orderLoad(m, 0, k.id)], [3, NO('money')]);
  m.money[0] = 75000;
  for (const id of [foes[0].id, 9999]) assert.deepEqual(orderLoad(m, 0, id), NO('invalid'));
  assert.deepEqual(orderLoad(m, 1, k.id), NO('invalid'));
  assert.equal(orderLoad(m, 0, k.id).ok, true);
  assert.deepEqual([m.money[0], k.coming], [0, 3]);
});

test('a watch drone that comes back is free, and never makes more than four with those being loaded', () => {
  const { m, k } = setup({ enemy: [] });
  k.aboard = 1; send(m, 1);
  m.money[0] = 75000;
  assert.equal(orderLoad(m, 0, k.id).ok, true);
  m.drones[0].phase = 'hover'; m.drones[0].centre = { x: 30, y: 16, z: 0 }; m.drones[0].since = m.time; m.drones[0].until = m.time; // its time is up, nearby
  run(m, 6);
  assert.deepEqual([k.aboard, m.drones.length, m.money[0]], [1, 0, 0], 'home, free, while the rest load');
  assert.deepEqual([readyOf(m, k), emptyOf(m, k)], [1, 0], 'it can go again; nothing more to buy');
  run(m, U.loadTime);
  assert.equal(k.aboard, 4);
  k.aboard = 1; send(m, 1); // and one that goes out again while the rest load
  assert.equal(orderLoad(m, 0, k.id).reason, 'money');
  m.money[0] = 1e6; assert.equal(orderLoad(m, 0, k.id).ok, true);
  run(m, U.loadTime + 0.1);
  assert.equal(k.aboard + m.drones.length, 4);
});

test('a truck destroyed while it loads: the money is gone, no drones', () => {
  const { m, k } = setup({ enemy: [] });
  k.aboard = 0; m.money[0] = 100000;
  assert.equal(orderLoad(m, 0, k.id).ok, true);
  run(m, 5);
  k.hp = 0; m.tanks = [];
  run(m, U.loadTime);
  assert.deepEqual([m.money[0], m.drones.length], [0, 0]);
  assert.deepEqual(orderLoad(m, 0, k.id), NO('invalid'));
});

test('four of one truck in the air at once (#338); a fifth order is refused', () => {
  const { m, k } = setup({ enemy: [] });
  k.aboard = 4;
  for (const [x, z] of [[100, 0], [0, 100], [70, 70], [90, 40]]) {
    assert.equal(orderDrone(m, 0, { x, z }).ok, true);
    run(m, 0.2);
  }
  assert.equal(m.drones.length, 4);
  assert.equal(readyOf(m, k), 0);
  assert.deepEqual(orderDrone(m, 0, { x: -100, z: 0 }), { ok: false, reason: 'drones' });
  assert.deepEqual(orderDrone(m, 0, { x: 400, z: 0 }), { ok: false, reason: 'drones' });
});

test('watch: out to the point, hovers hoverTime s and its side sees round it, then back into the rack', () => {
  const { m, k, foes } = setup({ enemy: [['uav', 120, 10]] });
  assert.equal(visibleTo(m, 0, 120, 10), false, 'not seen at first');
  assert.deepEqual(orderDrone(m, 0, { x: 300, z: 0 }), { ok: false, reason: 'range' });
  assert.equal(orderDrone(m, 0, { x: 120, z: 0 }).ok, true);
  run(m, SIM_DT); m.drones[0].hunts = false; // it only looks (hunting: below)
  const ev = run(m, 120 / RULES.uav.watchSpeed + 1);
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
  k.aboard = 4;
  for (let i = 0; i < 2; i++) { assert.equal(orderDrone(m, 0, { target: sc.id }).ok, true); run(m, 10); }
  assert.ok(sc.hp > 0, `two drones leave it alive (${sc.hp})`);
  assert.equal(orderDrone(m, 0, { target: sc.id }).ok, true);
  run(m, 10);
  assert.ok(!m.tanks.includes(sc), 'three destroy it');
});

test('the flight (#338): almost straight up first, then off; the dive an arc from diveLead m out; no jump anywhere', () => {
  for (const order of ['strike', 'watch']) {
    const { m, k, foes } = setup({ enemy: order === 'strike' ? [['uav', 100, 0]] : [] });
    if (foes[0]) spot(m, foes[0]);
   
    assert.equal(orderDrone(m, 0, order === 'strike' ? { target: foes[0].id } : { x: 100, z: 0 }).ok, true);
    run(m, SIM_DT);
    const d = m.drones[0], y0 = d.from.y, path = [];
    for (let i = 0; i < 400 && m.drones.length; i++) { path.push({ x: d.x, y: d.y, z: d.z, phase: d.phase }); run(m, SIM_DT); }
    const second = path[Math.round(0.8 / SIM_DT)];
    assert.ok(second.y - y0 > 0.8 * (d.centre.y - y0), `${order}: most of its height in 0.8 s (${(second.y - y0).toFixed(1)} m)`);
    assert.ok(Math.hypot(second.x - k.x, second.z - k.z) < 6, `${order}: only a few metres off (${second.x.toFixed(1)})`);
    for (let i = 1; i < path.length; i++) assert.ok(Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y, path[i].z - path[i - 1].z) < 1.6, `${order}: a jump at step ${i} (${path[i - 1].phase} to ${path[i].phase})`);
    if (order === 'watch') { assert.ok(Math.abs(Math.hypot(d.x - 100, d.z) - HOVER_R) < 0.1, 'on its circle'); continue; }
    const dive = path.filter((p) => p.phase === 'dive');
    assert.ok(Math.abs(Math.hypot(dive[0].x - 100, dive[0].z) - RULES.uav.diveLead) < 1.5, 'the dive starts diveLead m short');
    const drop = (i) => dive[i - 1].y - dive[i].y;
    assert.ok(drop(2) < 0.3 * drop(dive.length - 1), 'level at first, steep at the end');
    assert.equal(foes[0].hp, RULES.uav.hp - 40, 'and it hits');
  }
});

test('nothing leaves without an order (#396): enemies in sight beside a full rack', () => {
  const { m, k, foes } = setup({ enemy: [['uav', 30, 0], ['light', 45, 10]] });
  k.aboard = 4; for (const f of foes) f.reload = 1e9;
  const ev = run(m, 20);
  assert.equal(ev.some((e) => e.type === 'droneLaunch'), false);
  assert.equal(k.aboard, 4);
});

test('a drone sent at a target attacks nothing else (#397): another enemy on its way, over the target and beside the truck; its target destroyed, driven off or in the fog: it comes back', () => {
  const scene = () => {
    const s = setup({ enemy: [['light', 100, 0], ['uav', 25, 0], ['uav', 55, 0], ['uav', 104, 9]] });
    for (const f of s.foes) { f.reload = 1e9; spot(s.m, f); }
    s.k.aboard = 4;
    assert.equal(orderDrone(s.m, 0, { target: s.foes[0].id }).ok, true);
    run(s.m, 1.5);
    return s;
  };
  const others = (s, why) => {
    const ev = run(s.m, 25);
    assert.ok(s.foes.slice(1).every((f) => f.hp === U.hp), `${why}: no other is touched`);
    assert.equal(ev.filter((e) => e.type === 'droneLaunch').length, 0, `${why}: and no other drone left`);
    return ev;
  };
  const plain = scene();
  others(plain, 'the target stands');
  assert.equal(plain.foes[0].hp, RULES.light.hp - 40);
  assert.equal(plain.k.aboard, 3);
  for (const [why, change] of [['destroyed', (s) => { s.foes[0].hp = 0; s.m.tanks = s.m.tanks.filter((t) => t !== s.foes[0]); }], ['driven off', (s) => { s.foes[0].x = 100; s.foes[0].z = -90; }],
    ['in the fog', (s) => { s.m.drones[0].blind = true; }]]) {
    const s = scene();
    change(s);
    const keep = [RULES.uav.droneSight, RULES.vision.airdefence, RULES.vision.uav];
    if (why === 'in the fog') { RULES.uav.droneSight = 0; RULES.vision.airdefence = 0; RULES.vision.uav = 0; }
    try {
      const ev = others(s, why);
      assert.ok(ev.some((e) => e.type === 'droneHome'), `${why}: it came back`);
      assert.equal(s.k.aboard, 4, why);
      if (why === 'in the fog') assert.equal(s.foes[0].hp, RULES.light.hp);
    } finally { [RULES.uav.droneSight, RULES.vision.airdefence, RULES.vision.uav] = keep; }
  }
});

test('a target destroyed out of its side\'s sight tells nothing: the drone comes back at the same moment as when it only drove off; in sight it turns back on arrival', () => {
  const back = (change, seen) => {
    const { m, foes: [f] } = setup({ enemy: [['light', 100, 0]] }), eye = spot(m, f);
    f.reload = 1e9; // a shot would show it (#501)
    assert.equal(orderDrone(m, 0, { target: f.id }).ok, true);
    run(m, 1);
    if (!seen) { eye.x = eye.z = -80; run(m, 0.5); }
    change(m, f);
    for (let i = 0; i < 25 / SIM_DT; i++) { run(m, SIM_DT); if (m.drones[0]?.phase === 'back') return i; }
    return null;
  };
  const gone = (m, f) => { f.hp = 0; m.tanks = m.tanks.filter((t) => t !== f); }, away = (m, f) => { f.x = 100; f.z = -90; };
  const unseen = back(gone), seen = back(gone, true);
  assert.ok(unseen !== null && seen !== null);
  assert.equal(unseen, back(away));
  assert.ok(seen < unseen - 1 / SIM_DT, `${seen} v ${unseen} steps`);
});

test('two orders quickly after each other are both carried out: in one step, and while the rack still opens', () => {
  for (const closed of [false, true]) {
    const { m, k, foes } = setup({ closed, enemy: [['uav', 290, 150], ['uav', 290, 175]] });
    k.x = 200; k.z = 150; k.aboard = 3;
    for (const f of foes) spot(m, f);
    for (const f of foes) assert.equal(orderDrone(m, 0, { target: f.id }).ok, true);
    assert.equal(orderDrone(m, 0, { x: 200, z: 100 }).ok, true);
    assert.deepEqual(orderDrone(m, 0, { x: 200, z: 100 }), NO('drones'), 'three aboard, three orders wait: a fourth is refused, not dropped in silence');
    const ev = run(m, 12);
    assert.deepEqual(foes.map((f) => f.hp), [U.hp - 40, U.hp - 40], closed ? 'closed' : 'open');
    assert.equal(ev.filter((e) => e.type === 'droneLaunch').length, 3);
    assert.equal(ev.some((e) => e.type === 'droneDropped'), false);
  }
});

test('two Kestrels: an order only one of them reaches is not lost to an earlier one that both reach', () => {
  const { m, k, foes, mine } = setup({ closed: true, enemy: [['uav', 60, 0], ['uav', -110, 0]], own: [['uav', 70, 60]] });
  const b = mine[0]; k.aboard = 1; b.aboard = 1; b.x = 45; b.z = 45;
  for (const f of foes) spot(m, f);
  k.x = 5;
  assert.equal(orderDrone(m, 0, { target: foes[0].id }).ok, true, 'both reach it, this one the nearer');
  k.x = 40; b.x = 90; // the one that also reaches the second is now the nearest to the first
  k.x = 5; assert.equal(orderDrone(m, 0, { target: foes[1].id }).ok, true);
  run(m, 14);
  assert.deepEqual(foes.map((f) => f.hp), [U.hp - 40, U.hp - 40]);
});

test('an order that can no longer be carried out is dropped with its reason: the target out of sight, the trucks out of reach', () => {
  const a = setup({ closed: true });
  const eye = spot(a.m, a.foes[0]);
  assert.equal(orderDrone(a.m, 0, { target: a.foes[0].id }).ok, true);
  a.m.tanks = a.m.tanks.filter((t) => t !== eye);
  assert.deepEqual(run(a.m, 1).filter((e) => e.type === 'droneDropped').map((e) => [e.side, e.reason]), [[0, 'invalid']]);
  const b = setup({ closed: true, enemy: [] });
  assert.equal(orderDrone(b.m, 0, { x: 140, z: 0 }).ok, true);
  b.k.x = -100;
  assert.deepEqual(run(b.m, 3).filter((e) => e.type === 'droneDropped').map((e) => e.reason), ['range']);
  assert.equal(matchBusy(b.m), false);
});

test('what a drone was sent at (#397): the target until it struck or turns back, the place also while it hunts', () => {
  const { m, k, foes } = setup({ enemy: [['uav', 100, 0], ['uav', 60, 70]] });
  k.aboard = 2; for (const f of foes) spot(m, f);
  orderDrone(m, 0, { target: foes[0].id }); run(m, SIM_DT);
  orderDrone(m, 0, { x: 60, z: 60 }); run(m, SIM_DT);
  assert.deepEqual(m.drones.map(aimOf), [{ target: foes[0].id, x: 100, z: 0 }, { target: null, x: 60, z: 60 }]);
  for (let i = 0; i < 300 && m.drones[1].mode !== 'strike'; i++) run(m, SIM_DT);
  assert.deepEqual(aimOf(m.drones.at(-1)), { target: null, x: 60, z: 60 }, 'it hunts, its place stays marked');
  m.drones.at(-1).phase = 'back';
  assert.equal(aimOf(m.drones.at(-1)), null);
});

test('hunt (#339): a drone sent to a place attacks the unit it meets, on the way too; a second one keeps watching', () => {
  const { m, k, foes } = setup({ enemy: [['uav', 70, 20]] });
  k.aboard = 3; foes[0].hp = 35; // one drone is enough
  assert.equal(orderDrone(m, 0, { x: 130, z: 0 }).ok, true);
  run(m, 0.2);
  assert.equal(orderDrone(m, 0, { x: 130, z: 0 }).ok, true);
  run(m, 9);
  assert.ok(!m.tanks.includes(foes[0]), 'met on the way: destroyed without an order');
  assert.deepEqual(m.drones.map((d) => [d.mode, d.phase]), [['watch', 'hover']], 'the other one flew on');
  assert.equal(k.aboard, 1, 'the truck itself sent nothing');
});

test('hunt (#339): a hovering drone attacks what drives by and leads it; with its target gone it returns to its post', () => {
  const { m, k, foes } = setup({ enemy: [['heavy', 290, 150]] }); // on drivable ground, as the rack's test
  const foe = foes[0]; foe.reload = 1e9; k.x = 120; k.z = 150;
  assert.equal(orderDrone(m, 0, { x: 220, z: 150 }).ok, true);
  run(m, 9);
  assert.equal(m.drones[0].phase, 'hover', 'nothing within its sight');
  assert.equal(orderMove(m, 1, [foe.id], 200, 150).ok, true);
  const ev = [];
  for (let i = 0; i < 900 && !ev.some((e) => e.type === 'hit' || e.type === 'miss'); i++) run(m, SIM_DT, ev);
  assert.ok(foe.speed > 3, `it drives (${foe.speed.toFixed(1)} m/s)`);
  assert.ok(ev.some((e) => e.type === 'hit' && e.id === foe.id), 'and is hit all the same');
  const b = setup({ enemy: [['heavy', 135, 0]] });
  b.foes[0].reload = 1e9;
  assert.equal(orderDrone(b.m, 0, { x: 110, z: 0 }).ok, true);
  for (let i = 0; i < 400 && b.m.drones[0]?.mode !== 'strike'; i++) run(b.m, SIM_DT);
  assert.equal(b.m.drones[0].mode, 'strike');
  b.foes[0].x = 300; // gone
  run(b.m, 10);
  const d = b.m.drones[0];
  assert.deepEqual([d.mode, d.phase], ['watch', 'hover']);
  assert.ok(Math.abs(Math.hypot(d.x - 110, d.z) - HOVER_R) < 0.5, 'round its post');
  run(b.m, RULES.uav.hoverTime + 15);
  assert.equal(b.m.drones.length, 0, 'home when its time is up');
  assert.equal(b.k.aboard, 2);
});

test('a target that drives away slips out: no dive without it within diveReach, and the drone flies back', () => {
  const { m, k, foes } = setup({ enemy: [['buggy', 100, 0]] });
  const hare = foes[0];
  hare.reload = 1e9; // its gun stays quiet
 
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
    spot(m, foes[0]); // 12 m: the Hares fire at it too, and still answer the drone (#170: the drone burst has its own timer, t.droneAt)
    k.aboard = 1;
    assert.equal(orderDrone(m, 0, { target: foes[0].id }).ok, true);
    const ev = run(m, 12);
    sent++;
    down += ev.filter((e) => e.type === 'droneDown').length;
    hits += ev.filter((e) => e.type === 'hit' && e.id === foes[0].id).length;
    assert.ok(ev.some((e) => e.type === 'droneShot'), 'the Hares fire at it');
  }
  assert.ok(down >= sent - 2, `most are shot down (${down} of ${sent}, ${hits} hits)`);
});

test('a Hare that has just fired a ground burst still shoots at a drone (#170: its own droneReload timer, not the 2.5 s ground reload)', () => {
  const { m, k, foes } = setup({ seed: 3, enemy: [['uav', 100, 0], ['buggy', 104, 6]] });
  const hare = foes.find((t) => t.kind === 'buggy');
  hare.reload = RULES.buggy.reload; hare.burst = null; hare.target = null; // a ground burst just ended: the full ground reload runs
  spot(m, foes[0]);
  k.aboard = 1;
  assert.equal(orderDrone(m, 0, { target: foes[0].id }).ok, true);
  let shotAt = null;
  for (let i = 0; i < 12 / SIM_DT && shotAt === null; i++) {
    stepMatch(m);
    const ev = drainEvents(m);
    if (ev.some((e) => e.type === 'droneShot' && e.id === hare.id)) shotAt = { reload: hare.reload, time: m.time };
    if (shotAt === null) hare.reload = Math.max(hare.reload, RULES.buggy.reload - 0.5); // keep the ground reload pending the whole time
  }
  assert.ok(shotAt, 'the Hare fires at the drone while its ground reload runs');
  assert.ok(shotAt.reload > RULES.buggy.droneReload + SIM_DT, 'and the longer ground reload is kept');
  assert.ok(hare.droneAt > shotAt.time - SIM_DT && hare.droneAt <= shotAt.time + RULES.buggy.droneReload + 1e-6, 'its next drone burst waits droneReload');
});

test('a watch point off the island is moved onto its edge', () => {
  const { m, k } = setup();
  k.x = m.level.minX + 20; k.z = 0; // the truck near the west edge
  assert.equal(orderDrone(m, 0, { x: m.level.minX - 40, z: 0 }).ok, true);
  assert.equal(m.droneOrders[0][0].x, m.level.minX);
});

test('a Hare fires only at a drone its side sees', () => {
  const shotsWith = (sight) => {
    const keep = RULES.vision.buggy;
    RULES.vision.buggy = sight;
    try {
      const { m, k, foes } = setup({ enemy: [['buggy', 60, 0]] });
      foes[0].reload = 0;
      assert.equal(orderDrone(m, 0, { x: 60, z: 18 }).ok, true); // a watch 18 m from the Hare: within its reach (25 m)
      run(m, SIM_DT); m.drones[0].hunts = false; // it only looks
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

test('an idle Kestrel lets the match sleep, with an empty place too; loading or a drone in the air keeps it awake', () => {
  const { m, k } = setup({ enemy: [] });
  k.aboard = 4;
  run(m, 0.1);
  assert.equal(matchBusy(m), false);
  k.aboard = 3;
  assert.equal(matchBusy(m), false, 'it makes none');
  k.load = 5;
  assert.equal(matchBusy(m), true, 'loading');
  k.load = 0;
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
