// The salvage tank in the sim (src/sim/salvage.js): towing, delivery, automatic mode, its orders,
// and the gunless rules in combat.js.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TANK_RADIUS, blockCircle, buildNavGrid, regionAt, relabelRegions, speedAt } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, drainEvents, orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { effectiveRange, hasGun, matchBusy, orderAttack } from '../src/sim/combat.js';
import { APPROACH, dropTow, orderAuto, orderSalvage, reblockWrecks, salvageDoor, stepSalvage, towPoint, walled, wreckValue } from '../src/sim/salvage.js';
import { hqGap } from '../src/sim/hq.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { buyOut } from './helpers/queue.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel();

/** A match (default: duel) with only the `specs` tanks ({side, kind, x, z, heading}) and the `wrecks`. */
function setup(specs, wrecks = [], mode = 'sandbox', lvl = level) {
  const m = hqMatch(lvl, buildNavGrid(lvl), { mode, seed: 1 });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, ...s }));
  for (const w of wrecks) addWreck(m, w);
  return m;
}

function addWreck(m, { id, side = 1, kind = 'light', x, z }) {
  m.wrecks.push({ id, side, kind, x, z, heading: 0, turret: 0 });
  blockCircle(m.nav, x, z, RULES[kind].bodyRadius + TANK_RADIUS);
  relabelRegions(m.nav);
}

function run(m, n) {
  const ev = [];
  for (let i = 0; i < n; i++) { stepMatch(m); ev.push(...drainEvents(m)); }
  return ev;
}

const home = (side) => baseOf(level, side);
const near = (side, dx = 30, dz = 0) => ({ x: home(side).x + (side === 0 ? dx : -dx), z: home(side).z + dz });
const salvageAt = (side, p, extra = {}) => ({ side, kind: 'salvage', x: p.x, z: p.z, heading: side === 0 ? 0 : Math.PI, ...extra });

test('RULES.salvage values: cost 75K, ownShare 0.35, enemyShare 0.25, towSpeedFactor < 1, hp equals light hp', () => {
  assert.equal(RULES.cost.salvage, 75000);
  assert.equal(RULES.salvage.ownShare, 0.35);
  assert.equal(RULES.salvage.enemyShare, 0.25);
  assert.ok(RULES.salvage.towSpeedFactor < 1);
  assert.equal(RULES.salvage.hp, RULES.light.hp);
  assert.equal(RULES.salvage.range, 0);
});

test('orderBuy salvage: costs 75K, counts toward unitCap (cap refused at 8), spawns at the HQ', () => {
  const m = setup([]);
  m.money[0] = 75000;
  const t = buyOut(m, 0, 'salvage');
  assert.ok(m.money[0] < 75000, "paid 75K when queued (only the income since is left)");
  assert.equal(t.kind, 'salvage');
  assert.ok(Math.hypot(t.x - home(0).x, t.z - home(0).z) < 40, 'spawns at the base');
  assert.equal(orderBuy(m, 0, 'salvage').reason, 'money');
  m.money[0] = 1e7;
  while (m.tanks.filter((k) => k.side === 0).length < RULES.unitCap) buyOut(m, 0, 'salvage');
  assert.equal(orderBuy(m, 0, 'salvage').reason, 'cap');
});

test('orderAttack ignores a salvage tank; a lone salvage tank selection is invalid; it never fires; effectiveRange is 0', () => {
  const m = setup([salvageAt(0, near(0)), { side: 0, kind: 'light', ...near(0, 40) }, { side: 1, kind: 'light', ...near(0, 55) }]);
  const [s, l, e] = m.tanks;
  assert.equal(hasGun('salvage'), false);
  assert.equal(hasGun('light'), true);
  assert.deepEqual(orderAttack(m, 0, [s.id], e.id), { ok: false, reason: 'invalid' });
  assert.equal(s.target, null);
  assert.ok(orderAttack(m, 0, [s.id, l.id], e.id).ok);
  assert.equal(s.target, null, 'only the gun tank got the order');
  assert.equal(l.target, e.id);
  assert.equal(effectiveRange(m, s, e), 0);
  const shots = run(m, 90).filter((ev) => ev.type === 'shot' && ev.id === s.id);
  assert.equal(shots.length, 0);
});

test('orderSalvage: the tank drives to the wreck, picks it up, the wreck leaves match.wrecks and the grid cells around it drive again', () => {
  const w = near(0, 80);
  const other = near(0, 80, 60);
  const m = setup([salvageAt(0, near(0))], [{ id: 900, x: w.x, z: w.z }, { id: 901, x: other.x, z: other.z }]);
  const s = m.tanks[0];
  assert.equal(speedAt(m.nav, w.x, w.z), 0);
  assert.deepEqual(orderSalvage(m, 0, [s.id], 900), { ok: true });
  assert.equal(s.fetch, 900);
  const ev = run(m, 30 * 40);
  assert.ok(ev.some((e) => e.type === 'towed' && e.id === s.id && e.wreck === 900 && e.kind === 'light'));
  assert.ok(!m.wrecks.some((k) => k.id === 900), 'the wreck left');
  assert.ok(m.wrecks.some((k) => k.id === 901), 'the other stays');
  assert.ok(speedAt(m.nav, w.x, w.z) > 0, 'its cells drive again');
  assert.equal(speedAt(m.nav, other.x, other.z), 0, 'the other wreck still blocks');
});

test('reblockWrecks keeps wrecks blocked and gives cells of a removed wreck back', () => {
  const p = near(0, 80), q = near(0, 80, 40);
  const m = setup([], [{ id: 900, x: p.x, z: p.z }, { id: 901, x: q.x, z: q.z }]);
  m.wrecks.splice(0, 1);
  reblockWrecks(m);
  assert.ok(speedAt(m.nav, p.x, p.z) > 0);
  assert.equal(speedAt(m.nav, q.x, q.z), 0);
});

test('a loaded tank is slower by towSpeedFactor', () => {
  const dist = (loaded) => {
    const m = setup([salvageAt(0, near(0, 40))]);
    const s = m.tanks[0];
    if (loaded) s.tow = { id: 900, side: 1, kind: 'light', x: 0, z: 0, heading: 0, turret: 0 };
    orderMove(m, 0, [s.id], near(0, 160).x, near(0, 160).z);
    run(m, 60); // get up to speed
    const x0 = s.x;
    run(m, 90);
    return s.x - x0;
  };
  const ratio = dist(true) / dist(false);
  assert.ok(Math.abs(ratio - RULES.salvage.towSpeedFactor) < 0.05 * RULES.salvage.towSpeedFactor, `ratio ${ratio}`);
});

test('after pickup it drives home itself and delivers: money += 35K for an own light wreck, 25K for an enemy light, 62.5K for an enemy heavy', () => {
  for (const [side, kind, value] of [[0, 'light', 35000], [1, 'light', 25000], [1, 'heavy', 62500]]) {
    const w = near(0, 70);
    const m = setup([salvageAt(0, near(0, 40))], [{ id: 900, side, kind, x: w.x, z: w.z }]);
    const s = m.tanks[0];
    orderSalvage(m, 0, [s.id], 900);
    const ev = run(m, 30 * 90);
    const e = ev.find((x) => x.type === 'salvaged');
    assert.ok(e, `${side} ${kind} delivered`);
    assert.equal(e.value, value);
    assert.equal(m.money[0], value);
    assert.equal(m.stats[0].salvaged, value, 'stats.salvaged carries the value');
    assert.equal(s.tow, null);
    assert.equal(wreckValue({ side, kind }, 0), value);
    assert.equal(ev.filter((x) => x.type === 'salvaged').length, 1, 'paid once');
    // It waits at the base: no path, inside the zone.
    assert.equal(s.path, null);
    assert.ok(hqGap(hqOf(m, 0), s.x, s.z) < 20, 'at the HQ');
  }
});

test('the point in front of the salvage door where a loaded Mule turns in is drivable ground', () => {
  const m = setup([]);
  for (const side of [0, 1]) {
    const d = salvageDoor(m, side);
    assert.ok(speedAt(m.nav, d.x + d.nx * APPROACH, d.z + d.nz * APPROACH) > 0);
  }
});

test('the tow hangs straight behind the tank at pick-up: hull edge, hookReach, the wreck, a gap', () => {
  const t = createTank({ id: 1, side: 0, kind: 'salvage', x: 100, z: 100, heading: Math.PI / 2 });
  const p = towPoint(t, 'heavy');
  assert.ok(Math.abs(p.x - 100) < 1e-9);
  assert.ok(Math.abs(p.z - (100 - (RULES.salvage.bodyRadius + RULES.salvage.hookReach + RULES.heavy.bodyRadius + 0.6))) < 1e-9);
  assert.ok(RULES.salvage.hookReach > 1 && RULES.salvage.hookReach < 3, 'the jib reach from tanks.py (about 1.7 m past the hull)');
});

/** A loaded salvage tank for pose tests: stepSalvage alone, the test moves the tank itself. */
function trailer(kind = 'light') {
  const p = near(0, 100);
  const m = setup([salvageAt(0, p, { heading: 0 })]);
  const s = m.tanks[0];
  const q = towPoint(s, kind);
  s.tow = { id: 900, side: 1, kind, x: q.x, z: q.z, heading: 0, turret: 0 };
  s.path = []; // no replanning home: the test drives
  const hitch = () => ({ x: s.x - Math.cos(s.heading) * (RULES.salvage.bodyRadius + RULES.salvage.hookReach), z: s.z - Math.sin(s.heading) * (RULES.salvage.bodyRadius + RULES.salvage.hookReach) });
  return { m, s, hitch };
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

test('in a turn the towed wreck lags: its heading differs from the tank heading during the turn and returns to it on a straight', () => {
  const { m, s } = trailer();
  let maxDiff = 0;
  for (let i = 0; i < 90; i++) { s.heading += 0.04; s.x += Math.cos(s.heading) * 0.3; s.z += Math.sin(s.heading) * 0.3; stepSalvage(m); maxDiff = Math.max(maxDiff, Math.abs(wrap(s.tow.heading - s.heading))); }
  assert.ok(maxDiff > 0.15, `lags in the turn (${maxDiff})`);
  for (let i = 0; i < 600; i++) { s.x += Math.cos(s.heading) * 0.3; s.z += Math.sin(s.heading) * 0.3; stepSalvage(m); }
  assert.ok(Math.abs(wrap(s.tow.heading - s.heading)) < 0.02, 'in line again');
});

test('the wreck keeps distance L from the hitch every step', () => {
  const { m, s, hitch } = trailer('heavy');
  for (let i = 0; i < 200; i++) {
    s.heading += i < 100 ? 0.05 : -0.03; s.x += Math.cos(s.heading) * 0.4; s.z += Math.sin(s.heading) * 0.4;
    stepSalvage(m);
    const h = hitch();
    assert.ok(Math.abs(Math.hypot(s.tow.x - h.x, s.tow.z - h.z) - (RULES.heavy.bodyRadius + 0.6)) < 1e-6, `step ${i}`);
    assert.ok(Math.abs(wrap(s.tow.heading - Math.atan2(h.z - s.tow.z, h.x - s.tow.x))) < 1e-9, 'it faces the hitch');
  }
});

test('the load drops at the trailer pose, not straight behind', () => {
  const { m, s } = trailer();
  for (let i = 0; i < 90; i++) { s.heading += 0.04; s.x += Math.cos(s.heading) * 0.3; s.z += Math.sin(s.heading) * 0.3; stepSalvage(m); }
  const at = { x: s.tow.x, z: s.tow.z, heading: s.tow.heading };
  const straight = towPoint(s, 'light');
  assert.ok(Math.hypot(at.x - straight.x, at.z - straight.z) > 1, 'the trailer is off the straight line');
  dropTow(m, s);
  const w = m.wrecks.find((k) => k.id === 900);
  assert.ok(Math.hypot(w.x - at.x, w.z - at.z) < 6.01 && w.heading === at.heading, 'back among the wrecks at the trailer pose');
  const ev = drainEvents(m).find((x) => x.type === 'dropped');
  assert.equal(ev.heading, at.heading);
  assert.equal(ev.turret, w.turret);
});

test('while towing the crane turns towards the wreck; without a load it follows the hull', () => {
  const { m, s } = trailer();
  s.turret = 0;
  s.path = null; // a real drive: the loaded tank takes itself home
  run(m, 30 * 8);
  const bearing = Math.atan2(s.tow.z - s.z, s.tow.x - s.x);
  assert.ok(Math.abs(wrap(s.turret - bearing)) < 0.2, `crane on the load (${s.turret} vs ${bearing})`);
  assert.ok(Math.abs(wrap(s.turret - s.heading)) > 2.5, 'about behind the hull');
  const f = setup([salvageAt(0, near(0, 100), { heading: 0 })]);
  f.tanks[0].turret = 2;
  run(f, 30 * 4);
  assert.equal(f.tanks[0].turret, f.tanks[0].heading);
});

test('killed while towing: the wreck is back in match.wrecks behind the tank, grid blocked, dropped event, no money', () => {
  const p = near(0, 100);
  const m = setup([salvageAt(0, p), { side: 1, kind: 'light', ...near(0, 118) }]);
  const [s, e] = m.tanks;
  s.tow = { id: 900, side: 1, kind: 'light', x: 0, z: 0, heading: 0, turret: 0 };
  s.hp = 1;
  s.heading = 0; s.turret = 0;
  e.heading = Math.PI; e.turret = Math.PI;
  const ev = run(m, 30 * 15);
  assert.ok(ev.some((x) => x.type === 'destroyed' && x.id === s.id));
  const d = ev.find((x) => x.type === 'dropped');
  assert.ok(d, 'dropped event');
  assert.equal(d.id, s.id);
  assert.equal(d.wreck, 900);
  const w = m.wrecks.find((k) => k.id === 900);
  assert.ok(w, 'back among the wrecks');
  assert.ok(w.x < p.x, 'behind the tank (it faced +x)');
  assert.equal(speedAt(m.nav, w.x, w.z), 0, 'grid blocked again');
  assert.equal(m.money[0], 0);
  assert.equal(m.stats[0].salvaged, 0);
});

test('killed while idle: no dropped event', () => {
  const m = setup([salvageAt(0, near(0, 100)), { side: 1, kind: 'light', ...near(0, 118) }]);
  m.tanks[0].hp = 1;
  const ev = run(m, 30 * 15);
  assert.ok(ev.some((x) => x.type === 'destroyed' && x.kind === 'salvage'));
  assert.ok(!ev.some((x) => x.type === 'dropped'));
});

test('dropTow with no load does nothing', () => {
  const m = setup([salvageAt(0, near(0))]);
  dropTow(m, m.tanks[0]);
  assert.equal(m.wrecks.length, 0);
});

test('killed while towing at the foot of a slope: the load stays in the region of the tank, not on the ground above', () => {
  const p = near(0, 100);
  for (const among of [false, true]) { // true: the tank itself stands among wrecks (it drives through them), on a blocked cell
    const m = setup([salvageAt(0, p)]), { nav } = m, [s] = m.tanks;
    for (let o = 0; o < nav.speed.length; o++) { // a slope 6 m wide right behind the tank, from edge to edge of the level
      const x = nav.minX + (o % nav.nx) * nav.cell;
      if (x < p.x - 3 && x > p.x - 9) nav.speed[o] = nav.baseSpeed[o] = 0;
    }
    relabelRegions(nav); m.navS = null; // the grid without wrecks is made again from the changed ground
    if (among) { blockCircle(nav, p.x + 4, p.z, 8); relabelRegions(nav); }
    const own = regionAt(nav, p.x + 16, p.z), above = regionAt(nav, p.x - 12, p.z);
    assert.ok(own && above && own !== above, 'the slope parts the level');
    const labels = nav.region.slice();
    s.tow = { id: 900, side: 1, kind: 'light', x: p.x - 9, z: p.z, heading: 0, turret: 0 }; // it hangs over the crest
    dropTow(m, s);
    const w = m.wrecks.find((k) => k.id === 900);
    assert.notEqual(regionAt(nav, w.x, w.z, labels), above, `the load lies at (${w.x}, ${w.z}), above the slope`);
    assert.ok(w.x > p.x - 4, 'where a Mule of its side can fetch it');
  }
});

test('two salvage tanks on auto pick different wrecks; the nearest first', () => {
  const w1 = near(0, 90), w2 = near(0, 90, 30), w3 = near(0, 90, -30);
  const m = setup([salvageAt(0, near(0, 40, 5)), salvageAt(0, near(0, 40, -5))],
    [{ id: 900, x: w1.x, z: w1.z }, { id: 901, x: w2.x, z: w2.z }, { id: 902, x: w3.x, z: w3.z }]);
  assert.deepEqual(orderAuto(m, 0, m.tanks.map((t) => t.id), true), { ok: true, ids: m.tanks.map((t) => t.id) });
  run(m, 40);
  const [a, b] = m.tanks;
  assert.notEqual(a.fetch, null);
  assert.notEqual(b.fetch, null);
  assert.notEqual(a.fetch, b.fetch);
  assert.equal(a.fetch, 900, 'the first tank (lower id) takes the nearest');
});

test('auto skips a wreck with an enemy tank within dangerRange and waits at the base when none is left', () => {
  const w = near(0, 120);
  const m = setup([salvageAt(0, near(0, 20)), { side: 1, kind: 'light', x: w.x + 30, z: w.z }], [{ id: 900, x: w.x, z: w.z }]);
  const s = m.tanks[0];
  orderAuto(m, 0, [s.id], true);
  run(m, 30 * 12);
  assert.equal(s.fetch, null, 'the wreck is guarded');
  assert.equal(s.path, null);
  assert.ok(Math.hypot(s.x - hqOf(m, 0).x, s.z - hqOf(m, 0).z) <= 40, 'at the base');
});

test('a manual move turns auto off; orderAuto true switches it on; orderAuto ignores non-salvage and enemy tanks', () => {
  const m = setup([salvageAt(0, near(0)), { side: 0, kind: 'light', ...near(0, 40) }, salvageAt(1, near(1))]);
  const [s, l, en] = m.tanks;
  assert.deepEqual(orderAuto(m, 0, [s.id, l.id, en.id], true), { ok: true, ids: [s.id] });
  assert.equal(s.auto, true);
  assert.equal(l.auto, false);
  assert.equal(en.auto, false);
  assert.deepEqual(orderAuto(m, 0, [l.id], true), { ok: false, reason: 'invalid' });
  assert.deepEqual(orderAuto(m, 0, [s.id], 'yes'), { ok: false, reason: 'invalid' });
  s.fetch = 900;
  assert.ok(orderMove(m, 0, [s.id], near(0, 60).x, near(0, 60).z).ok);
  assert.equal(s.auto, false);
  assert.equal(s.fetch, null);
});

test('a fetch whose wreck was taken by the enemy salvage tank first clears and nobody is paid twice', () => {
  const w = near(0, 100); // nearer to side 0's start? put the enemy close
  const m = setup([salvageAt(0, near(0, 30)), salvageAt(1, { x: w.x + 12, z: w.z })], [{ id: 900, side: 1, x: w.x, z: w.z }]);
  const [a, b] = m.tanks;
  orderSalvage(m, 1, [b.id], 900);
  orderSalvage(m, 0, [a.id], 900);
  const ev = run(m, 30 * 120);
  assert.equal(ev.filter((e) => e.type === 'towed').length, 1);
  assert.equal(ev.filter((e) => e.type === 'salvaged').length, 1);
  assert.equal(a.fetch, null);
  assert.equal(m.money[0] + m.money[1], 35000, 'own light wreck for side 1: paid once to its taker');
});

test('an unreachable nearest wreck: auto searches at most 3 routes per AUTO_EVERY and goes for the next', () => {
  // Wrecks inside a pocket walled off by cliffs are unreachable; one farther away is not.
  const cl = fixtureLevel({ cliffs: [{ x0: 150, z0: 60, x1: 190, z1: 64 }, { x0: 150, z0: 96, x1: 190, z1: 100 }, { x0: 150, z0: 60, x1: 154, z1: 100 }, { x0: 186, z0: 60, x1: 190, z1: 100 }] });
  const inside = [[165, 80], [170, 80], [175, 80], [160, 80]];
  const far = near(0, 180);
  const build = (n) => {
    const m = setup([salvageAt(0, near(0, 40))],
      [...inside.slice(0, n).map(([x, z], i) => ({ id: 900 + i, x, z })), { id: 950, x: far.x, z: far.z }], 'sandbox', cl);
    orderAuto(m, 0, [m.tanks[0].id], true);
    return m;
  };
  const two = build(2);
  run(two, 1);
  assert.equal(two.tanks[0].fetch, 950, 'two failures, then the reachable one, in one decision');
  const four = build(4);
  run(four, 1);
  assert.equal(four.tanks[0].fetch, null, 'a decision gives up after 3 searches');
});

test('auto remembers wrecks it failed to route to for a while, so a reachable 4th is reached', () => {
  const cl = fixtureLevel({ cliffs: [{ x0: 150, z0: 60, x1: 190, z1: 64 }, { x0: 150, z0: 96, x1: 190, z1: 100 }, { x0: 150, z0: 60, x1: 154, z1: 100 }, { x0: 186, z0: 60, x1: 190, z1: 100 }] });
  const far = near(0, 180);
  const m = setup([salvageAt(0, near(0, 40))],
    [[165, 80], [170, 80], [175, 80], [160, 80]].map(([x, z], i) => ({ id: 900 + i, x, z })).concat({ id: 950, x: far.x, z: far.z }), 'sandbox', cl);
  orderAuto(m, 0, [m.tanks[0].id], true);
  run(m, 30 * 15); // the first decision fails 3 searches and goes home; later ones skip those 3
  assert.equal(m.tanks[0].fetch, 950, 'the reachable wreck is fetched');
});

test('an HQ ruin in match.wrecks is never a wreck to salvage: refused by order, skipped by auto', () => {
  const m = setup([salvageAt(0, near(0))], [{ id: 900, x: near(0, 80).x, z: near(0, 80).z }]);
  const s = m.tanks[0];
  m.wrecks.push({ id: -2, side: 1, kind: 'hq', x: near(0, 50).x, z: near(0, 50).z, heading: 0, turret: 0 });
  assert.deepEqual(orderSalvage(m, 0, [s.id], -2), { ok: false, reason: 'invalid' });
  assert.equal(s.fetch, null);
  orderAuto(m, 0, [s.id], true);
  run(m, 20);
  assert.equal(s.fetch, 900, 'auto goes past the ruin (which is nearer)');
  assert.ok(m.wrecks.some((w) => w.id === -2));
});

test('orderSalvage and orderAuto refuse with ended once there is a result; the match ending mid-tow breaks nothing', () => {
  const m = setup([salvageAt(0, near(0, 40)), { side: 1, kind: 'light', ...near(1) }], [], 'duel');
  const s = m.tanks[0];
  s.tow = { id: 900, side: 1, kind: 'light', x: 0, z: 0, heading: 0, turret: 0 };
  hqOf(m, 1).hp = 0;
  hqOf(m, 1).hp = 1; // keep it alive, then end the match by the clock
  m.time = RULES.matchTime;
  run(m, 2);
  assert.ok(m.result);
  const money = [...m.money];
  assert.deepEqual(orderSalvage(m, 0, [s.id], 900), { ok: false, reason: 'ended' });
  assert.deepEqual(orderAuto(m, 0, [s.id], true), { ok: false, reason: 'ended' });
  const t = m.time;
  run(m, 5);
  assert.equal(m.time, t);
  assert.ok(s.tow, 'the load stays, nobody is paid');
  assert.deepEqual(m.money, money, 'no money moved');
});

test('the same seed, orders and steps give the same match', () => {
  const play = () => {
    const w = near(0, 80);
    const m = setup([salvageAt(0, near(0, 30)), salvageAt(1, near(1, 30)), { side: 1, kind: 'light', ...near(1, 90) }],
      [{ id: 900, x: w.x, z: w.z }, { id: 901, side: 0, kind: 'heavy', x: near(1, 80).x, z: near(1, 80).z }]);
    orderAuto(m, 1, [m.tanks[1].id], true);
    orderSalvage(m, 0, [m.tanks[0].id], 900);
    run(m, 30 * 60);
    return JSON.stringify({ t: m.tanks.map((t) => [t.id, t.x, t.z, t.tow && t.tow.id, t.fetch, t.auto]), money: m.money, wrecks: m.wrecks.map((w) => [w.id, w.x, w.z]), s: m.stats });
  };
  assert.equal(play(), play());
});

test('matchBusy: a salvage tank on auto keeps a sandbox stepping only while a wreck is left', () => {
  const m = setup([salvageAt(0, near(0))]);
  assert.equal(matchBusy(m), false);
  orderAuto(m, 0, [m.tanks[0].id], true);
  assert.equal(matchBusy(m), false, 'auto with nothing to salvage is idle');
  m.wrecks.push({ id: 900, side: 1, kind: 'light', x: near(0, 80).x, z: near(0, 80).z, heading: 0, turret: 0 });
  assert.equal(matchBusy(m), true, 'auto with a wreck to take');
});

test('SIM_DT is what the step uses (sanity for the tow-speed test)', () => {
  assert.equal(SIM_DT, 1 / 30);
});

test('salvaging the wreck leaves the soot', () => {
  const w = near(0, 70);
  const m = setup([salvageAt(0, near(0, 40))], [{ id: 900, side: 1, kind: 'light', x: w.x, z: w.z }]);
  m.soot.push({ x: w.x, z: w.z, r: 3.7 });
  orderSalvage(m, 0, [m.tanks[0].id], 900);
  const ev = run(m, 30 * 90);
  assert.ok(ev.some((x) => x.type === 'salvaged'));
  assert.equal(m.wrecks.length, 0);
  assert.deepEqual(m.soot, [{ x: w.x, z: w.z, r: 3.7 }]);
  assert.equal(ev.filter((x) => x.type === 'soot').length, 0, 'no new mark');
});

test('a tank dying while towing adds exactly one mark (its own), not one for the load', () => {
  const p = near(0, 100);
  const m = setup([salvageAt(0, p), { side: 1, kind: 'light', ...near(0, 118) }]);
  const [s, e] = m.tanks;
  s.tow = { id: 900, side: 1, kind: 'light', x: 0, z: 0, heading: 0, turret: 0 };
  s.hp = 1; s.heading = 0; s.turret = 0; e.heading = Math.PI; e.turret = Math.PI;
  const ev = run(m, 30 * 15);
  assert.ok(ev.some((x) => x.type === 'dropped'));
  assert.equal(m.soot.length, 1);
  assert.equal(ev.filter((x) => x.type === 'soot').length, 1);
  assert.equal(m.soot[0].r, RULES.soot.factor * RULES.salvage.bodyRadius);
});

/** 9 wrecks packed round the HQ front and the road to a wreck to fetch; one auto salvage tank. */
function packed() {
  const wrecks = [{ id: 900, kind: 'light', ...near(0, 90) }];
  let id = 901;
  for (const dx of [14, 20, 26, 32, 40]) for (const dz of dx < 30 ? [-4, 4] : [0]) wrecks.push({ id: id++, kind: 'light', ...near(0, dx, dz) });
  const m = setup([salvageAt(0, near(0, 60))], wrecks);
  m.tanks[0].auto = true;
  return m;
}

test('a salvage tank pushes through a pack of wrecks, delivers, and no wreck ends on blocked ground', () => {
  const m = packed();
  const before = m.wrecks.length;
  assert.ok(before >= 9);
  const ev = run(m, 30 * 240);
  assert.ok(ev.some((x) => x.type === 'salvaged'), 'delivered');
  assert.ok(ev.some((x) => x.type === 'wreckMoved'), 'announced the shoves');
  const base = buildNavGrid(level);
  for (const w of m.wrecks) assert.ok(speedAt(base, w.x, w.z) > 0, `wreck ${w.id} on drivable ground`);
  assert.ok(m.wrecks.length < before);
});

test('wreck pushing is deterministic', () => {
  const go = () => { const m = packed(); const ev = run(m, 30 * 120); return JSON.stringify([m.wrecks, m.tanks[0].x, m.tanks[0].z, ev.length, m.money]); };
  assert.equal(go(), go());
});

test('a salvage tank pushes a wreck aside slowly (pushSpeed)', () => {
  const p = near(0, 60);
  const m = setup([salvageAt(0, p)], [{ id: 900, kind: 'light', x: p.x + 8, z: p.z }]);
  orderMove(m, 0, [m.tanks[0].id], p.x + 40, p.z);
  const w = m.wrecks[0], x0 = w.x;
  run(m, 60);
  assert.ok(w.x > x0 || Math.abs(w.z - p.z) > 0.1, 'shoved');
  assert.ok(Math.hypot(w.x - x0, w.z - p.z) <= RULES.salvage.pushSpeed * 2 + 0.01, 'at pushSpeed');
});

test('a shoved wreck is never moved closer to a tank', () => {
  const p = near(0, 60);
  const m = setup([salvageAt(0, p), { side: 0, kind: 'light', x: p.x + 10.7, z: p.z }], [{ id: 900, kind: 'light', x: p.x + 5, z: p.z }]);
  m.tanks[0].speed = 5; m.tanks[0].path = [{ x: p.x + 30, z: p.z }]; m.tanks[0].dest = m.tanks[0].path[0];
  const w = m.wrecks[0], k = m.tanks[1], d0 = Math.hypot(w.x - k.x, w.z - k.z);
  let min = d0;
  for (let i = 0; i < 30; i++) { stepMatch(m); min = Math.min(min, Math.hypot(w.x - k.x, w.z - k.z)); }
  assert.ok(min >= d0 - 1e-9, `closest ${min} vs start ${d0}`);
});

const ringOf = (p, r, n, id0 = 900, side = 0) => Array.from({ length: n }, (_, i) => ({ id: id0 + i, side, kind: 'light', x: p.x + r * Math.cos(i * 2 * Math.PI / n), z: p.z + r * Math.sin(i * 2 * Math.PI / n) }));

/** Steps until `done` or `seconds` pass; returns whether any of `tanks` pushed. */
function stepUntil(m, done, seconds, tanks) {
  let pushed = false;
  for (let i = 0; i < seconds * 30 && !done(); i++) { stepMatch(m); drainEvents(m); pushed ||= tanks.some((t) => t.pushing); }
  return pushed;
}

test('issue #147: a tank walled in by wrecks alone drives out over them, shoving them, and drives normally once its route ends', () => {
  for (const side of [0, 1]) {
    const p = near(side, 40);
    const m = setup([{ side, kind: 'light', x: p.x, z: p.z, heading: side === 0 ? Math.PI : 0 }], ringOf(p, 7, 10, 900, side));
    const t = m.tanks[0];
    assert.equal(walled(m, t), true, `side ${side}: walled in by the ring`);
    const to = home(side);
    assert.equal(orderMove(m, side, [t.id], to.x + (side === 0 ? 10 : -10), to.z).ok, true, `side ${side}: a move home is not refused`);
    assert.equal(t.overWrecks, true, 'the route runs over the wrecks');
    assert.ok(stepUntil(m, () => !walled(m, t), 30, [t]), `side ${side}: it shoved a wreck on its way`);
    assert.equal(walled(m, t), false, `side ${side}: out within 30 s`);
    stepUntil(m, () => !t.path, 60, []);
    assert.equal(t.path, null, `side ${side}: arrived`);
    stepMatch(m);
    assert.equal(t.pushing, false, `side ${side}: no longer pushing (and so not slowed) once the route is over`);
  }
  // A tank next to a single wreck is not walled.
  const p = near(0, 40);
  const m2 = setup([{ side: 0, kind: 'light', x: p.x, z: p.z }], [{ id: 950, side: 0, kind: 'light', x: p.x + 5, z: p.z }]);
  assert.equal(walled(m2, m2.tanks[0]), false);
});

test('issue #147: a tank buried deeper than SNAP in wreck footprints is walled and its order out is not refused', () => {
  const p = near(0, 40), wrecks = [];
  for (let dx = -12; dx <= 12; dx += 4) for (let dz = -12; dz <= 12; dz += 4) if (dx * dx + dz * dz <= 144) wrecks.push({ id: 900 + wrecks.length, side: 0, kind: 'light', x: p.x + dx, z: p.z + dz });
  const m = setup([{ side: 0, kind: 'light', x: p.x, z: p.z }], wrecks);
  assert.equal(speedAt(m.nav, p.x, p.z), 0);
  assert.equal(walled(m, m.tanks[0]), true);
  assert.equal(orderMove(m, 0, [m.tanks[0].id], home(0).x + 10, home(0).z).ok, true);
});

test('issue #147: a group order with one walled tank gives every tank a route, the walled one over the wrecks', () => {
  const p = near(0, 40), q = near(0, 40, 25);
  const m = setup([{ side: 0, kind: 'light', x: q.x, z: q.z }, { side: 0, kind: 'light', x: p.x, z: p.z }], ringOf(p, 7, 10));
  const [free, boxed] = m.tanks;
  assert.equal(walled(m, boxed), true);
  const r = orderMove(m, 0, [free.id, boxed.id], home(0).x + 15, home(0).z);
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.dests).map(Number).sort(), [free.id, boxed.id].sort());
  assert.equal(boxed.overWrecks, true);
  assert.equal(free.overWrecks, false);
});

test('issue #147: in its own yard a tank may plan over wrecks to a goal only they cut off; away from the base it may not', (t) => {
  const keep = RULES.light.push; RULES.light.push = 0; t.after(() => { RULES.light.push = keep; }); // too weak to push them aside (issue #257): those it can push, it goes through anywhere
  const goal = near(0, 30, 0);
  const inYard = { x: home(0).x, z: home(0).z + 14 }, away = near(0, 90, 0);
  for (const [at, ok] of [[inYard, true], [away, false]]) {
    const m = setup([{ side: 0, kind: 'light', x: at.x, z: at.z }], ringOf(goal, 14, 16));
    const r = orderMove(m, 0, [m.tanks[0].id], goal.x, goal.z);
    assert.equal(r.ok, ok, ok ? 'yard: planned over the wrecks' : `away: refused (${r.reason})`);
    if (ok) assert.equal(m.tanks[0].overWrecks, true);
  }
});
