// The turning circle of the wheeled kinds (#350, src/sim/drive.js): they turn only while they roll, back up when a bend does not
// fit, and still reach every order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid, cellIndex, speedAt } from '../src/world/navgrid.js';
import { createTank, createTrackLog, planRoute, reach, stepDrive, bodyRadius, SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { createMatch, drainEvents, orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { extensionSpot, orderBuild } from '../src/sim/structures.js';

const WHEELED = UNIT_KINDS.filter((k) => KINDS[k].buyAt === 'extWheeled');
const X = 200, Z = 141; // open ground of the fixture
const fresh = () => { const nav = buildNavGrid(fixtureLevel()); return { ...nav, speed: nav.speed.slice(), region: nav.region.slice() }; };
/** Blocks the cells for which `blocked(x, z)` holds. */
function wall(nav, blocked) {
  for (let o = 0; o < nav.speed.length; o++) if (blocked(nav.minX + (o % nav.nx) * nav.cell, nav.minZ + Math.floor(o / nav.nx) * nav.cell)) nav.speed[o] = 0;
}
const turned = (a, b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));

/** Drives an order to its end, checking the wheels' rules every step. {secs, off, halted} */
function run(nav, kind, bearing, dist, others = [], heading = 0) {
  const t = createTank({ id: 1, side: 0, kind, x: X, z: Z, heading }), R = RULES[kind].turnRadius, tracks = createTrackLog();
  const goal = planRoute(nav, t, X + Math.cos(bearing) * dist, Z + Math.sin(bearing) * dist);
  assert.ok(goal.ok);
  let n = 0, halted = false;
  for (; t.path && n < 30 * 60; n++) {
    const x = t.x, z = t.z, h = t.heading;
    halted = stepDrive(nav, t, RULES[kind].speedFactor, others, tracks) || halted;
    const moved = Math.hypot(t.x - x, t.z - z), turn = turned(h, t.heading);
    assert.ok(turn <= moved / R + 1e-9, `${kind}: turned ${turn} over ${moved} m`);
    assert.ok(speedAt(nav, t.x, t.z) > 0, `${kind}: on blocked ground`);
    for (const o of others) assert.ok(Math.hypot(t.x - o.x, t.z - o.z) >= Math.min(reach(bodyRadius(t), o), Math.hypot(x - o.x, z - o.z)) - 1e-9, `${kind}: overlaps`);
  }
  assert.equal(t.path, null, `${kind} ${bearing.toFixed(2)} ${dist}: still under way after a minute`);
  return { secs: n / 30, off: Math.hypot(t.x - goal.dest.x, t.z - goal.dest.z), halted };
}
const BEARINGS = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6), DISTS = [1, 2, 4, 7, 12, 30];

test('every wheeled kind has a turning radius, no tracked kind has one', () => {
  for (const k of UNIT_KINDS) assert.equal(RULES[k].turnRadius > 0, WHEELED.includes(k), k);
});

test('in the open a wheeled unit reaches every order, near, beside and behind, without turning on the spot', () => {
  const nav = fresh();
  let worst = 0;
  for (const kind of WHEELED) for (const b of BEARINGS) for (const d of DISTS) {
    const r = run(nav, kind, b, d);
    assert.ok(!r.halted && r.off <= 0.9, `${kind} bearing ${b.toFixed(2)} dist ${d}: ${JSON.stringify(r)}`);
    worst = Math.max(worst, r.secs);
  }
  assert.ok(worst < 20, `the slowest took ${worst} s`);
});

test('nose against a wall, and in a dead end, it backs out', () => {
  const nav = fresh();
  wall(nav, (x) => x > X + 1.5 && x < X + 6);
  const box = fresh();
  wall(box, (x, z) => (x > X + 1.5 && x < X + 6 && Math.abs(z - Z) < 8) || (x > X - 12 && x < X + 6 && Math.abs(z - Z) > 2.5 && Math.abs(z - Z) < 8));
  assert.ok(box.speed[cellIndex(box, X, Z)] > 0);
  for (const kind of WHEELED) {
    for (const b of [2, 2.6, Math.PI, -2, -2.6]) { const r = run(nav, kind, b, 25); assert.ok(!r.halted && r.off <= 0.9, `${kind} wall ${b}: ${JSON.stringify(r)}`); }
    for (const b of [2.6, Math.PI, -2.6]) { const r = run(box, kind, b, 30); assert.ok(!r.halted && r.off <= 0.9, `${kind} dead end ${b}: ${JSON.stringify(r)}`); }
  }
});

test('with its tail to a wall, in the lane between two buildings, it rolls on before it backs up again: it is not caught there (#400)', () => {
  const lane = (x, z) => (x > X - 20 && x < X && z > Z - 12 && z < Z + 4) || (x > X + 4 && x < X + 16 && z > Z - 18 && z < Z - 4); // the HQ, and a hall 4 m from it
  let n = 0;
  for (const kind of WHEELED) for (const heading of [35, 45, 55, 65]) for (const dz of [-4, 0, 4]) {
    const nav = fresh(), t = createTank({ id: 1, side: 0, kind, x: X + 0.2, z: Z + dz, heading: (heading * Math.PI) / 180 });
    wall(nav, lane);
    const goal = planRoute(nav, t, X - 10, Z - 60);
    assert.ok(goal.ok);
    let i = 0;
    for (; t.path && i < 30 * 30; i++) stepDrive(nav, t, RULES[kind].speedFactor, [], createTrackLog());
    assert.ok(!t.path && Math.hypot(t.x - goal.dest.x, t.z - goal.dest.z) < 1, `${kind} heading ${heading} at ${dz}: after ${(i / 30).toFixed(0)} s at (${(t.x - X).toFixed(1)}, ${(t.z - Z).toFixed(1)})`);
    n++;
  }
  assert.ok(n >= 60);
});

test('with a parked unit against its nose it backs up and drives round it', () => {
  const nav = fresh();
  for (const kind of WHEELED) for (const side of [0, 0.4, -0.4]) {
    const o = createTank({ id: 2, side: 0, kind: 'heavy', x: 0, z: 0 }), gap = bodyRadius(o) + RULES[kind].bodyRadius + 0.1;
    o.x = X + Math.cos(side) * gap; o.z = Z + Math.sin(side) * gap;
    const r = run(nav, kind, 0, 30, [o]);
    assert.ok(!r.halted && r.off <= 0.9, `${kind} ${side}: ${JSON.stringify(r)}`);
  }
});

test('a unit that cannot come nearer gives up, also when it plans its route again and again', () => {
  const nav = fresh(), t = createTank({ id: 1, side: 0, kind: 'light', x: X, z: Z });
  planRoute(nav, t, X + 40, Z);
  let n = 0;
  for (; t.path && n < 1500; n++) {
    if (n % 100 === 0) t.path = t.path.slice(); // what a new plan gives: the same way in a new array
    if (t.x > X + 20) { t.x -= 8; t.speed = 0; } // never past here: it stands in for a circling unit
    stepDrive(nav, t, 1, [], createTrackLog());
  }
  assert.ok(!t.path, `still driving after ${n / 30} s`);
});

test('a tracked unit still turns on the spot', () => {
  const nav = fresh(), t = createTank({ id: 1, side: 0, kind: 'heavy', x: X, z: Z });
  planRoute(nav, t, X - 20, Z);
  for (let i = 0; i < 20; i++) stepDrive(nav, t, 1, [], createTrackLog());
  assert.ok(Math.abs(t.heading) > 0.5 && t.x === X && t.z === Z);
});

test('shut in before and behind it keeps its gear, and backs out once the way behind opens (#430)', () => {
  const nav = fresh();
  for (const kind of WHEELED) {
    const parked = (id, ahead) => {
      const o = createTank({ id, side: 0, kind: 'heavy', x: X, z: Z });
      o.x = X + ahead * (bodyRadius(o) + RULES[kind].bodyRadius + 0.1);
      return o;
    };
    const t = createTank({ id: 1, side: 0, kind, x: X, z: Z }), others = [parked(2, 1), parked(3, -1)], tracks = createTrackLog();
    const step = () => { if (!t.path) assert.ok(planRoute(nav, t, X + 30, Z).ok); stepDrive(nav, t, RULES[kind].speedFactor, others, tracks); };
    for (let i = 0; i < 2 * 30; i++) step(); // into the unit before it, and settled
    let shifts = 0;
    for (let i = 0, gear = t.reverse; i < 4 * 30; i++, gear = t.reverse) { step(); if (t.reverse !== gear) shifts++; }
    assert.equal(shifts, 0, `${kind}: ${shifts} gear changes while shut in`);
    others.pop();
    let back = 0;
    for (let i = 0, x = t.x; i < 3 * 30; i++) { step(); back = Math.max(back, x - t.x); } // then it drives round the one before it
    assert.ok(back > 1, `${kind}: backed out ${back.toFixed(1)} m`);
  }
});

/** Metres the unit `t` backs up on its way to (x, z), and where it ends. */
function backsUp(nav, t, x, z, others = []) {
  const goal = planRoute(nav, t, x, z);
  assert.ok(goal.ok);
  let back = 0;
  for (let i = 0; t.path && i < 30 * 40; i++) {
    const px = t.x, pz = t.z;
    stepDrive(nav, t, RULES[t.kind].speedFactor, others, createTrackLog());
    if (t.reverse) back += Math.hypot(t.x - px, t.z - pz);
  }
  return { back, off: t.path ? Infinity : Math.hypot(t.x - goal.dest.x, t.z - goal.dest.z) };
}

test('with room it drives a bend and never backs up for a place 25 m away or more, whichever way (#470)', () => {
  const nav = fresh();
  for (const kind of WHEELED) for (const b of BEARINGS) for (const d of [25, 40]) {
    const r = backsUp(nav, createTank({ id: 1, side: 0, kind, x: X, z: Z }), X + Math.cos(b) * d, Z + Math.sin(b) * d);
    assert.ok(r.back === 0 && r.off <= 0.9, `${kind} ${b.toFixed(2)} ${d}: ${JSON.stringify(r)}`);
  }
});

test('a corner of its route inside its turning circle: with room a bend forward, between walls it backs up (#470)', () => {
  for (const kind of WHEELED) {
    const R = RULES[kind].turnRadius, open = fresh();
    // The route's first corner lies close beside the unit: a long wall it goes round ends there.
    const corner = (nav) => wall(nav, (x, z) => x < X + 0.6 * R && x > X - 30 && z > Z + 0.6 * R + 1 && z < Z + 0.6 * R + 3);
    corner(open);
    const free = backsUp(open, createTank({ id: 1, side: 0, kind, x: X, z: Z }), X - 10, Z + 25);
    assert.ok(free.back === 0 && free.off <= 0.9, `${kind} open: ${JSON.stringify(free)}`);
    const shut = fresh(); // a dead end: no room for any bend
    wall(shut, (x, z) => (x > X + 1.5 && x < X + 6 && Math.abs(z - Z) < 8) || (x > X - 12 && x < X + 6 && Math.abs(z - Z) > 2.5 && Math.abs(z - Z) < 8));
    const tight = backsUp(shut, createTank({ id: 1, side: 0, kind, x: X, z: Z }), X - 25, Z + 10);
    assert.ok(tight.back > 3 && tight.off <= 0.9, `${kind} shut in: ${JSON.stringify(tight)}`);
  }
});

test('on a bend it keeps its route: no planning again, and it arrives, also when it may rarely plan (#470)', () => {
  let bends = 0, plans = 0;
  for (const kind of WHEELED) for (const [dx, dz] of [[-15, 18], [-8, 25], [0, 18]]) {
    const R = RULES[kind].turnRadius, nav = fresh();
    wall(nav, (x, z) => x < X + 0.6 * R && x > X - 15 && z > Z + 0.6 * R + 1 && z < Z + 0.6 * R + 3);
    const t = createTank({ id: 1, side: 0, kind, x: X, z: Z });
    assert.ok(planRoute(nav, t, X + dx, Z + dz).ok);
    let path = t.path, last = null, i = 0, gaveUp = false;
    for (; t.path && i < 1800; i++) {
      gaveUp = stepDrive(nav, t, RULES[kind].speedFactor, [], createTrackLog(), () => i % 15 === 0) || gaveUp; // one search in 15 steps, as in a crowded match
      if (t.bend && t.bend !== last) { bends++; last = t.bend; }
      if (t.path && t.path !== path) { plans++; path = t.path; }
    }
    assert.ok(!t.path && !gaveUp && Math.hypot(t.x - X - dx, t.z - Z - dz) < 1.5, `${kind} ${dx}, ${dz}: it arrives`);
  }
  assert.ok(bends >= WHEELED.length && plans <= 2, `${bends} bends, planned again ${plans} times`); // planning only when a bend is cut short; dropping points too early planned on every step
});

test('out of its hall on the level played: it drives off forwards, whichever way it is sent (#470)', async () => {
  const level = await loadLevelFromDisk(new URL('..', import.meta.url).pathname, DEFAULT_LEVEL);
  let runs = 0, backed = 0;
  for (const kind of WHEELED) {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 7 }), steps = (n) => { for (let i = 0; i < n; i++) stepMatch(m); drainEvents(m); };
    m.money = [5e7, 5e7];
    const at = extensionSpot(m.structures.find((s) => s.kind === 'hq' && s.side === 0), 'extWheeled');
    assert.ok(orderBuild(m, 0, 'extWheeled', at.x, at.z, at.dir).ok);
    steps(Math.round((RULES.structure.extWheeled.buildTime + 0.5) / SIM_DT));
    assert.ok(orderBuy(m, 0, kind).ok);
    let t = null;
    for (let i = 0; i < 1800 && !(t && !t.exit); i++) { steps(1); t = m.tanks.find((k) => k.side === 0 && k.kind === kind); }
    const rest = structuredClone(t);
    for (let a = 0; a < 16; a++) {
      Object.assign(t, structuredClone(rest));
      const g = t.heading + (a * Math.PI) / 8;
      if (!orderMove(m, 0, [t.id], t.x + Math.cos(g) * 40, t.z + Math.sin(g) * 40).ok || !t.path) continue;
      let back = 0;
      for (let i = 0; t.path && i < 1800; i++) { const x = t.x, z = t.z; steps(1); if (t.reverse) back += Math.hypot(t.x - x, t.z - z); }
      assert.equal(t.path, null, `${kind} ${a}: it arrives`);
      runs++; if (back > 0.3) backed++;
    }
  }
  assert.ok(runs >= 100 && backed <= 0.03 * runs, `${backed} of ${runs} backed up`); // 57 % of the big ones before
});
