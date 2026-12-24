// The Condor (issue #375; src/sim/bomber.js): the rail, launching at a place within its limits with or without a bend, the flight, the blast on friend and foe,
// loading a new drone where it stands or while it drives, a loaded truck that blows up with its chain, shooting the drone down, and what the enemy may know of any of it.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, speedAt } from '../src/world/navgrid.js';
import { sampleHeight } from '../src/world/level.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { mulberry32 } from '../src/sim/rng.js';
import { sightBlockers } from '../src/sim/sight.js';
import { SIM_DT, bodyRadius, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, orderMove, placeStartHq, stepMatch } from '../src/sim/match.js';
import { matchBusy } from '../src/sim/combat.js';
import { hqGap } from '../src/sim/hq.js';
import { hqOf } from '../src/sim/structures.js';
import { eventVisibleTo, maskEvent, visibleTo } from '../src/sim/vision.js';
import { fellableIds } from '../src/sim/trees.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { decodeFull, decodeSnap, encodeFull, encodeSnap, parseClientMessage } from '../src/net/protocol.js';
import { createOnlineView } from '../src/net/online_view.js';
import { isMoneyPath } from '../src/sim/rules_limits.js';
import { hitDrone, noseAt } from '../src/sim/uav.js';
import { DIVE_SLOPE, RAIL_AT, ROUTE_KNOTS, SLIDE, checkLaunch, clampBend, flightPath, loadedTrucks, orderLaunch, orderLoad, routeLength, routePoints, shownTo } from '../src/sim/bomber.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const B = RULES.bomber;
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });

const X = 270, Z = 176; // open, flat ground of valley_01 for 100 m round (314, 176)
const NEAR = B.reachMin, FAR = B.reachMax; // tunable: a target of these tests stands at the nearest reach, or a little further
/** A match without buildings: a Condor of side 0 at (X, Z), its rail up unless `down`, and units [kind, dx, dz] from there. */
function setup({ seed = 1, down = false, enemy = [], own = [], hq = false } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed });
  if (hq) { placeStartHq(m, 0); placeStartHq(m, 1); }
  m.tanks = []; m.nextId = 701;
  const add = (side) => ([kind, dx, dz]) => { const t = createTank({ id: m.nextId++, side, kind, x: X + dx, z: Z + dz, heading: 0 }); t.reload = 1e9; m.tanks.push(t); return t; };
  const c = add(0)(['bomber', 0, 0]);
  if (!down) { c.deploy = 2; c.unfold = 1; }
  return { m, c, foes: enemy.map(add(1)), mine: own.map(add(0)), add };
}
function run(m, s, out = []) {
  for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(m); out.push(...m.events); m.events.length = 0; }
  return out;
}
/** Runs until `f()` or `max` s; the seconds it took. */
function until(m, f, max = 30, out = []) {
  let s = 0;
  while (!f() && s < max) { stepMatch(m); out.push(...m.events); m.events.length = 0; s += SIM_DT; }
  assert.ok(f(), `not within ${max} s`);
  return s;
}
/** Side 0 sees the ground there: a gunless Mantis of its own beside it, outside the blast. */
const eye = (add, dx, dz = 25) => add(0)(['airdefence', dx, dz]);
/** Unit `t` is shot to pieces by an enemy Hare beside it, which then goes; the events up to 0.2 s after. */
function kill(m, t) {
  const h = createTank({ id: m.nextId++, side: 1, kind: 'buggy', x: t.x + 20, z: t.z, heading: Math.PI }), ev = [];
  m.tanks.push(h);
  t.hp = 1;
  until(m, () => !m.tanks.includes(t), 6, ev);
  return run(m, 0.2, ev);
}
const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, `${what ?? ''} ${a} v ${b}`);

test('the rail comes up by itself in openTime s, goes down in foldTime s before it drives, and an empty truck keeps it down', () => {
  const { m, c } = setup({ down: true });
  run(m, B.openTime - 0.2);
  assert.equal(c.deploy, 1);
  run(m, 0.4);
  assert.deepEqual([c.deploy, c.unfold], [2, 1]);
  assert.equal(orderMove(m, 0, [c.id], X + 40, Z).ok, true);
  run(m, B.foldTime - 0.2);
  assert.equal(c.x, X, 'still folding');
  run(m, 3);
  assert.ok(c.x > X + 3 && c.deploy === 0);
  c.aboard = 0;
  until(m, () => !c.path && c.speed === 0);
  run(m, 5);
  assert.deepEqual([c.deploy, c.unfold], [0, 0]);
});

test('a launch: the drone flies to the place at flySpeed, high over the ground, dives, explodes; the truck is empty', () => {
  const { m, c, add } = setup();
  eye(add, NEAR);
  assert.deepEqual(orderLaunch(m, 0, { x: X + NEAR, z: Z }), { ok: true, truck: c.id });
  const ev = run(m, SIM_DT);
  assert.equal(ev.filter((e) => e.type === 'droneLaunch').length, 1);
  assert.equal(c.aboard, 0);
  const d = m.drones[0];
  let high = 0, last = { ...d };
  const s = until(m, () => {
    if (m.drones.length) {
      assert.ok(Math.hypot(d.x - last.x, d.z - last.z) <= B.flySpeed * SIM_DT + 0.01 && Math.abs(d.y - last.y) < 1.5, 'no jump');
      high = Math.max(high, d.y); last = { ...d };
    }
    return !m.drones.length;
  }, 10, ev);
  near(s, (NEAR - RAIL_AT) / B.flySpeed, 0.15, 'seconds');
  near(high, 3 + B.flyHeight, 2.5, 'height');
  const e = ev.find((k) => k.type === 'bombBlast');
  near(e.x, X + NEAR, 0.01); near(e.z, Z, 0.01);
  assert.equal(e.r, B.blastRadius);
  assert.ok(m.craters.some((k) => k.x === e.x && k.r === B.bombCrater) && m.soot.length === 1);
});

test('on the level played its way goes over the ground, the houses and the rocks, also on the climb and in the dive', async () => {
  const l = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL), nav = buildNavGrid(l), shapes = sightBlockers(l).shapes, rnd = mulberry32(5);
  const pick = () => { for (;;) { const x = l.minX + rnd() * l.width, z = l.minZ + rnd() * l.depth; if (speedAt(nav, x, z) > 0) return { x, z }; } };
  let n = 0, low = 0;
  while (n < 1500) {
    const a = { ...pick(), heading: rnd() * 6.28 }, b = pick(), d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d < B.reachMin || d > B.reachMax) continue;
    n++;
    const off = (rnd() - 0.5) * 80, pts = flightPath({ level: l }, a, b, clampBend(a, b, { x: (a.x + b.x) / 2 - (b.z - a.z) / d * off, z: (a.z + b.z) / 2 + (b.x - a.x) / d * off }));
    const end = pts[ROUTE_KNOTS].s;
    for (const p of pts) if (p.s > SLIDE + 0.1 && p.s < end - 4 && (p.y < sampleHeight(l, p.x, p.z) + 1 || shapes.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < s.r + 2 && p.y < s.top && Math.hypot(s.x - a.x, s.z - a.z) > s.r && Math.hypot(s.x - b.x, s.z - b.z) > s.r))) { low++; break; }
  }
  assert.equal(low, 0, `${low} of ${n} routes touch something`);
});

test('limits: 80 to 150 m from the truck, only a place the side sees, no drone aboard, outside the map', () => {
  assert.deepEqual([B.reachMin, B.reachMax, B.routeMax], [80, 150, 200], 'the owner, 23 December 2026 (#446)');
  const { m, c, add } = setup();
  for (const x of [NEAR, (NEAR + FAR) / 2, FAR]) eye(add, x);
  const at = (dx, more) => orderLaunch(m, 0, { x: X + dx, z: Z, ...more });
  assert.deepEqual(at(NEAR - 0.5), { ok: false, reason: 'near' });
  assert.deepEqual(at(FAR + 0.5), { ok: false, reason: 'range' });
  assert.deepEqual(orderLaunch(m, 0, { x: X, z: Z - NEAR - 5 }), { ok: false, reason: 'seen' });
  assert.deepEqual(orderLaunch(m, 0, { x: NaN, z: 3 }), { ok: false, reason: 'invalid' });
  assert.deepEqual(orderLaunch(m, 1, { x: X + NEAR, z: Z }), { ok: false, reason: 'drones' });
  assert.equal(at(NEAR + 0.5).ok && at(FAR - 0.5).ok, true);
  c.launch = null; c.aboard = 0;
  assert.deepEqual(at(NEAR + 1), { ok: false, reason: 'drones' });
  m.result = { winner: 0 };
  assert.deepEqual(at(NEAR + 1), { ok: false, reason: 'ended' });
});

test('the limits are the same for both sides, each with its own reason: the reach and the length of the way', () => {
  for (const side of [0, 1]) {
    const { m } = setup(), dir = side ? -1 : 1, from = { x: X + (side ? NEAR : 0), z: Z };
    m.tanks = [createTank({ id: 801, side, kind: 'bomber', ...from, heading: side ? Math.PI : 0 })];
    for (const [d, reason] of [[NEAR - 0.1, 'near'], [NEAR + 0.1, null], [FAR - 0.1, null], [FAR + 0.1, 'range']]) {
      const r = checkLaunch(m.tanks, side, { x: from.x + dir * d, z: Z });
      assert.equal(r.reason ?? null, reason, `side ${side}, ${d} m`);
      assert.equal(checkLaunch(m.tanks, side, { x: from.x + dir * d, z: Z }, false).reason, reason ?? 'seen', `side ${side}, ${d} m, a place it does not see: the distance is said first`);
    }
    for (const d of [NEAR + 1, (NEAR + FAR) / 2, FAR - 1]) {
      const to = { x: from.x + dir * d, z: Z }, truck = { ...from, heading: m.tanks[0].heading }, bend = (off) => ({ x: from.x + dir * d / 2, z: Z + off });
      let off = 5; // the widest pull whose way is no longer than routeMax
      while (routeLength(truck, to, bend(off + 0.5)) <= B.routeMax) off += 0.5;
      const fits = checkLaunch(m.tanks, side, { ...to, bend: bend(off) }), pulled = checkLaunch(m.tanks, side, { ...to, bend: bend(off + 1) });
      assert.deepEqual([fits.ok, fits.bend], [true, bend(off)], `side ${side}, ${d} m, ${off} m aside: as asked`);
      assert.ok(pulled.ok && Math.abs(pulled.bend.z - Z) < off + 1 && pulled.length <= B.routeMax + 0.01, 'a little over: pulled in');
      assert.equal(checkLaunch(m.tanks, side, { ...to, bend: bend(off * 1.5 + 10) }).reason, 'long');
    }
  }
});

test('a truck pushed out of reach before its rail is up does not launch: its side is told, the drone stays aboard and it can launch again; a little push is no matter', () => {
  for (const [from, push, drops] of [[NEAR + 1, -3, true], [FAR - 1, 3, true], [NEAR + 0.5, -1, false], [FAR - 0.5, 1, false]]) {
    const { m, c, add } = setup({ down: true }), ev = [], what = `ordered at ${from} m, pushed to ${from + push} m`;
    eye(add, from);
    run(m, 0.2);
    assert.equal(orderLaunch(m, 0, { x: X + from, z: Z }).ok, true, what);
    run(m, 1, ev);
    assert.ok(c.launch && !m.drones?.length, 'it waits for its rail');
    c.x -= push;
    run(m, B.openTime + 0.5, ev);
    const told = ev.filter((e) => e.type === 'launchDropped');
    assert.deepEqual([told.length, c.launch, c.aboard, m.drones.length], drops ? [1, null, 1, 0] : [0, null, 0, 1], what);
    if (!drops) continue;
    assert.deepEqual([told[0].id, told[0].side, eventVisibleTo(m, 0, told[0]), eventVisibleTo(m, 1, told[0])], [c.id, 0, true, false], 'its own side is told, the enemy not');
    c.x += push;
    assert.equal(orderLaunch(m, 0, { x: X + from, z: Z }).ok, true, 'and again');
    run(m, 0.5);
    assert.deepEqual([c.aboard, m.drones.length], [0, 1], 'now it goes');
  }
});

test('the longest flight, 200 m with a bend, either side: the enemy gets nothing of it in the first 20 m, all of its last 6 s, and nothing between that tells of the truck', () => {
  for (const side of [0, 1]) {
    const { m } = setup(), dir = side ? -1 : 1, from = { x: X + (side ? 110 : 0), z: Z }, to = { x: from.x + dir * 110, z: Z };
    const c = createTank({ id: 9001, side, kind: 'bomber', ...from, heading: side ? Math.PI : 0 }), spy = createTank({ id: 9002, side, kind: 'airdefence', x: to.x, z: Z - 30, heading: 0 });
    Object.assign(c, { deploy: 2, unfold: 1 });
    m.tanks = [c, spy]; m.nextId = 9100;
    const bend = clampBend(c, to, { x: (from.x + to.x) / 2, z: Z - 100 }), memory = createFogMemory(1 - side);
    assert.equal(orderLaunch(m, side, { ...to, bend }).ok, true);
    let flown = 0, shown = 0, blast = false;
    for (let i = 0; i < 25 / SIM_DT && !blast; i++) {
      stepMatch(m); memory.update(m);
      const d = m.drones[0], events = m.events.splice(0), snap = wire(encodeSnap(m, events, 0, 1 - side, memory)), full = wire(encodeFull(m, 1 - side, null, null, memory));
      blast = events.some((e) => e.type === 'bombBlast');
      for (const msg of [snap, full]) {
        const text = JSON.stringify([msg.tanks, msg.ghosts ?? [], msg.routes ?? {}, msg.events ?? []]);
        assert.equal(text.includes(String(c.id)), false, 'the truck');
        if (d) assert.equal(msg.drones?.length ?? 0, shownTo(m, 1 - side, d) ? 1 : 0);
      }
      if (!d) continue;
      flown = Math.max(flown, d.flown);
      const left = d.t0 + d.flight - m.time, seen = shownTo(m, 1 - side, d);
      if (d.flown < B.hideRun - 0.5) assert.equal(seen, false, `side ${side}: ${d.flown} m flown`);
      if (left <= B.warnTime) { assert.equal(seen, true, `side ${side}: ${left} s left`); shown += SIM_DT; } else assert.equal(seen, false, 'over ground it does not see, before the warning');
    }
    assert.ok(blast && flown > B.routeMax - 2, `${flown} m`);
    near(shown, B.warnTime, 0.1, 'seconds of warning');
  }
});

test('a tap on a unit is the place where it stands: it flies there, not after the unit; an unseen unit is refused like none at all', () => {
  const { m, foes, add } = setup({ enemy: [['heavy', NEAR + 1, 0], ['heavy', 0, NEAR + 5]] });
  eye(add, NEAR);
  assert.deepEqual(orderLaunch(m, 0, { target: foes[1].id }), { ok: false, reason: 'invalid' });
  assert.deepEqual(orderLaunch(m, 0, { target: 99999 }), { ok: false, reason: 'invalid' });
  assert.equal(orderLaunch(m, 0, { target: foes[0].id }).ok, true);
  run(m, 0.1);
  const aim = m.drones[0].to.x;
  near(aim, X + NEAR + 1, 0.5);
  foes[0].x += 40;
  run(m, FAR / B.flySpeed);
  assert.equal(foes[0].hp, RULES.heavy.hp);
  assert.ok(m.craters.some((k) => Math.abs(k.x - aim) < 0.01));
});

test('the start: off the raised rail along the truck, 30 degrees up, then an even turn to its way, whichever way the truck stands', () => {
  for (const deg of [0, 45, 90, 135, 180, -90]) {
    const { m, c, add } = setup();
    eye(add, NEAR);
    c.heading = deg * Math.PI / 180;
    const y0 = sampleHeight(level, X, Z) + B.launchHeight, ux = Math.cos(c.heading), uz = Math.sin(c.heading);
    orderLaunch(m, 0, { x: X + NEAR, z: Z });
    const line = checkLaunch(m.tanks, 0, { x: X + NEAR, z: Z });
    assert.ok(line.ok && line.length <= B.routeMax, `${deg}: the way fits`);
    stepMatch(m);
    const d = m.drones[0];
    near(d.prevX, X + ux * RAIL_AT, 0.4, 'on the rail'); near(d.prevZ, Z + uz * RAIL_AT, 0.4); near(d.prevY, y0, 0.3);
    let h = d.heading, nose = noseAt(d, m.time), flown = 0;
    near(h, Math.atan2(uz, ux), 1e-6, 'heading');
    near(Math.atan(-nose * DIVE_SLOPE) * 180 / Math.PI, 30, 0.1, 'nose up');
    until(m, () => {
      if (!m.drones.length) return true;
      flown += Math.hypot(d.x - d.prevX, d.z - d.prevZ);
      const turn = Math.abs(Math.atan2(Math.sin(d.heading - h), Math.cos(d.heading - h))), n = noseAt(d, m.time);
      assert.ok(turn < 0.09, `${deg}: heading jumps ${turn}`); // 10 m/s on a circle of 8 m: 0.042 a step
      assert.ok(Math.abs(n - nose) < 0.12, `${deg}: nose jumps ${n - nose}`);
      if (flown < SLIDE - 0.5) near(Math.abs((d.x - X) * uz - (d.z - Z) * ux), 0, 0.01, 'straight along the rail');
      h = d.heading; nose = n;
      return false;
    }, 14);
  }
  // Every direction and reach leaves room under routeMax, without a bend and with one that is pulled in.
  for (let deg = 0; deg < 360; deg += 5) for (const r of [NEAR, NEAR + 5, (NEAR + FAR) / 2, FAR, FAR + 1]) {
    const from = { x: 0, z: 0, heading: deg * Math.PI / 180 }, to = { x: r, z: 0 };
    assert.ok(routeLength(from, to) <= B.routeMax);
    for (const bend of [{ x: r / 2, z: 30 }, { x: 8, z: -20 }, { x: -20, z: 50 }]) assert.ok(routeLength(from, to, clampBend(from, to, bend)) <= B.routeMax + 0.01, `${deg} ${r}`);
  }
});

test('a drone that turns round past its own truck: the warning waits until it is hideRun m away from it', () => {
  const { m, c, add } = setup();
  eye(add, NEAR, 30);
  c.heading = Math.PI;
  orderLaunch(m, 0, { x: X + NEAR, z: Z });
  stepMatch(m);
  const d = m.drones[0], at = { x: X - RAIL_AT, z: Z };
  let near20 = 0;
  until(m, () => { if (m.drones.length && Math.hypot(d.x - at.x, d.z - at.z) < B.hideRun - 0.5) { near20 += d.flown > B.hideRun ? 1 : 0; assert.equal(shownTo(m, 1, d), false); } return !m.drones.length; }, 14);
  assert.ok(near20 > 10, 'it passed there after its first 20 m');
});

test('the route: one smooth curve through the point let go at, no longer than routeMax; one far too long is refused', () => {
  const a = { x: 0, z: 0 }, b = { x: NEAR, z: 0 }, p = { x: NEAR / 2, z: 25 }, wide = B.routeMax * 0.7;
  const pts = routePoints(a, b, p);
  assert.equal(pts.length, ROUTE_KNOTS + 1);
  assert.ok(Math.min(...pts.map((k) => Math.hypot(k.x - p.x, k.z - p.z))) < 1.5, 'through the point');
  for (let i = 2; i < pts.length; i++) {
    const h = (j) => Math.atan2(pts[j].z - pts[j - 1].z, pts[j].x - pts[j - 1].x);
    assert.ok(Math.abs(h(i) - h(i - 1)) < 0.2, 'smooth');
  }
  assert.equal(routeLength(a, b), NEAR);
  assert.ok(routeLength(a, b, p) > NEAR + 10 && routeLength(a, b, p) < B.routeMax);
  const far = clampBend(a, b, { x: NEAR / 2, z: wide });
  near(routeLength(a, b, far), B.routeMax, 0.1, 'pulled in');
  assert.equal(clampBend(a, b, null), null);
  const { m, c, add } = setup();
  eye(add, NEAR);
  const to = { x: X + NEAR, z: Z };
  assert.deepEqual(orderLaunch(m, 0, { ...to, bend: { x: X + NEAR / 2, z: Z + wide } }), { ok: false, reason: 'long' });
  const edge = clampBend({ x: X, z: Z }, to, { x: X + NEAR / 2, z: Z + wide });
  assert.equal(orderLaunch(m, 0, { ...to, bend: { x: edge.x, z: edge.z + 1 } }).ok, true, 'a little over: pulled in');
  let off = 0;
  const s = until(m, () => { for (const d of m.drones) off = Math.max(off, d.z - Z); return c.aboard === 0 && !m.drones.length; }, B.routeMax / B.flySpeed + 2);
  near(s, B.routeMax / B.flySpeed, 0.3, 'seconds');
  near(off, edge.z - Z, 4, 'the bend'); // the curve starts at the end of the rail, a few metres on
});

test('a driving truck stops, raises its rail and launches; a move order before that cancels', () => {
  const { m, c, add } = setup({ down: true });
  eye(add, NEAR + 10);
  orderMove(m, 0, [c.id], X - 60, Z);
  run(m, 3);
  assert.ok(c.speed > 1);
  assert.equal(orderLaunch(m, 0, { x: X + NEAR + 10, z: Z }).ok, true);
  const s = until(m, () => m.drones.length === 1);
  assert.ok(s > B.openTime && s < B.openTime + 3, String(s));
  const two = setup({ down: true });
  eye(two.add, NEAR);
  orderLaunch(two.m, 0, { x: X + NEAR, z: Z });
  run(two.m, 1);
  orderMove(two.m, 0, [two.c.id], X - 30, Z);
  run(two.m, 15);
  assert.deepEqual([two.c.launch, two.c.aboard, two.m.drones.length], [null, 1, 0]);
});

test('of two trucks the nearest that can reach the place goes, and a second order takes the other', () => {
  const { m, c, mine, add } = setup({ own: [['bomber', -15, 10]] });
  eye(add, NEAR);
  assert.equal(loadedTrucks(m.tanks, 0).length, 2);
  assert.equal(checkLaunch(m.tanks, 0, { x: X + NEAR, z: Z }).truck.id, c.id);
  assert.equal(orderLaunch(m, 0, { x: X + NEAR, z: Z }).truck, c.id);
  assert.equal(orderLaunch(m, 0, { x: X + NEAR, z: Z }).truck, mine[0].id);
});

test('the blast: 250 at the middle, 161 at 5 m, 71 at 10 m from the edge of a unit, 0 at 14; own units too; a building half as much again', () => {
  const r = bodyRadius({ kind: 'heavy' });
  const { m, foes, mine, add } = setup({ enemy: [['heavy', NEAR, 5 + r], ['heavy', NEAR, -(14.5 + r)]], own: [['heavy', NEAR + 10 + r, 0]] });
  eye(add, NEAR, 30);
  orderLaunch(m, 0, { x: X + NEAR, z: Z });
  run(m, NEAR / B.flySpeed + 2);
  near(RULES.heavy.hp - foes[0].hp, 161, 3); near(RULES.heavy.hp - mine[0].hp, 71, 3);
  assert.equal(foes[1].hp, RULES.heavy.hp);
  assert.equal(RULES.damageTable.bomb.building, 1.5);
});

test('an HQ always takes hqDamage, wherever in the blast it stands', () => {
  for (const gap of [0, 8]) {
    const { m, c } = setup({ hq: true });
    const hq = hqOf(m, 1), at = { x: hq.x, z: hq.z }, a = Math.atan2(Z - hq.z, X - hq.x);
    while (hqGap(hq, at.x, at.z) < gap) { at.x += Math.cos(a) * 0.5; at.z += Math.sin(a) * 0.5; }
    Object.assign(c, { x: at.x + Math.cos(a) * (NEAR + 5), z: at.z + Math.sin(a) * (NEAR + 5) });
    hq.seen = [true, true];
    const spot = createTank({ id: m.nextId++, side: 0, kind: 'airdefence', x: at.x + Math.cos(a) * 25, z: at.z + Math.sin(a) * 25, heading: 0 });
    m.tanks.push(spot);
    const hp = hq.hp;
    assert.equal(orderLaunch(m, 0, at).ok, true);
    until(m, () => c.aboard === 0 && !m.drones.length, 12);
    near(hp - hq.hp, B.hqDamage, 0.01, `gap ${gap}`);
  }
});

test('an enemy building the side has seen may be aimed at without seeing it now', () => {
  const { m, c } = setup({ hq: true });
  const hq = hqOf(m, 1);
  Object.assign(c, { x: hq.x + (X > hq.x ? NEAR + 1 : -NEAR - 1), z: hq.z });
  hq.seen = [false, true];
  assert.equal(visibleTo(m, 0, hq.x, hq.z), false);
  assert.equal(orderLaunch(m, 0, { x: hq.x, z: hq.z }).reason, 'seen');
  assert.equal(orderLaunch(m, 0, { target: hq.id }).reason, 'invalid');
  hq.seen = [true, true];
  assert.equal(orderLaunch(m, 0, { target: hq.id }).ok, true);
});

test('single pines within treeRadius of the explosion fall, those further off and those in a wood stand', () => {
  const { m, c } = setup(), ids = fellableIds(level);
  const pine = level.props.find((p) => ids.has(p.id) && level.props.some((q) => q !== p && ids.has(q.id) && Math.hypot(q.x - p.x, q.z - p.z) > B.treeRadius + 1 && Math.hypot(q.x - p.x, q.z - p.z) < 16));
  assert.ok(pine, 'a lone pine with another beyond the radius');
  const x = pine.x - 1, z = pine.z;
  Object.assign(c, { x, z, hp: 1 });
  kill(m, c);
  const down = [...m.fallen], at = (p) => Math.hypot(p.x - x, p.z - z) - (p.radius ?? 0);
  for (const p of level.props) if (ids.has(p.id) && at(p) <= B.treeRadius) assert.ok(down.includes(p.id), `pine ${p.id}`);
  for (const id of down) assert.ok(ids.has(id) && at(level.props.find((p) => p.id === id)) <= B.treeRadius);
  assert.ok(down.includes(pine.id));
});

/** Side 0's truck without its drone, its rail down, with money for `n` drones and 5 more. */
function empty(m, c, n = 1) { c.aboard = 0; c.deploy = 0; c.unfold = 0; m.money[0] = n * B.droneCost + 5; }

test('after the launch it lowers its rail and stays where it is, and takes orders', () => {
  const { m, c, add } = setup({ hq: true });
  eye(add, NEAR);
  orderLaunch(m, 0, { x: X + NEAR, z: Z });
  until(m, () => c.aboard === 0);
  const at = [c.x, c.z];
  run(m, 20);
  assert.deepEqual([c.x, c.z, c.path, c.deploy], [...at, null, 0]);
  orderMove(m, 0, [c.id], X + 10, Z + 10);
  run(m, 10);
  near(Math.hypot(c.x - X - 10, c.z - Z - 10), 0, 3, 'it drives where it is sent');
});

test('a new drone: bought anywhere, paid at once, aboard after loadTime s; then the rail comes up', () => {
  const { m, c } = setup();
  empty(m, c);
  assert.deepEqual(orderLoad(m, 0, c.id), { ok: true });
  near(m.money[0], 5, 1e-6);
  assert.equal(matchBusy(m), true, 'the match does not sleep while it loads');
  const ev = [];
  near(until(m, () => c.aboard === 1, 40, ev), B.loadTime, 0.1);
  assert.deepEqual(ev.filter((e) => e.type === 'bombLoaded').map((e) => e.id), [c.id]);
  near(until(m, () => c.deploy === 2), B.openTime, 0.1);
});

test('it loads on while it drives, bought standing or driving; the rail waits until it stands', () => {
  const { m, c } = setup();
  empty(m, c);
  orderMove(m, 0, [c.id], X + 60, Z);
  run(m, 2);
  assert.ok(c.speed > 0);
  assert.equal(orderLoad(m, 0, c.id).ok, true);
  let s = 0;
  for (let i = 0; c.aboard === 0 && i < 40 / SIM_DT; i++) { if (i % 90 === 0) orderMove(m, 0, [c.id], X + (i % 180 ? 60 : 0), Z); stepMatch(m); m.events.length = 0; s += SIM_DT; }
  near(s, B.loadTime, 0.1);
  assert.ok(c.path && c.speed > 0 && c.deploy === 0, 'it still drives');
  until(m, () => c.deploy === 2, 40);
  assert.equal(c.path, null);
});

test('refused: no money, one aboard, a launch still waiting, one loading, a foreign, dead or other unit, after the match', () => {
  const { m, c, mine, add } = setup({ own: [['light', 0, 20]] }), no = (reason) => ({ ok: false, reason });
  eye(add, NEAR);
  m.money[0] = 1e6;
  assert.deepEqual(orderLoad(m, 0, c.id), no('loaded'));
  orderLaunch(m, 0, { x: X + NEAR, z: Z });
  assert.deepEqual(orderLoad(m, 0, c.id), no('loaded'), 'its own launch still waits');
  c.launch = null;
  empty(m, c, 3);
  for (const id of [mine[0].id, 99999]) assert.deepEqual(orderLoad(m, 0, id), no('invalid'));
  assert.deepEqual(orderLoad(m, 1, c.id), no('invalid'));
  m.money[0] = B.droneCost - 1;
  assert.deepEqual(orderLoad(m, 0, c.id), no('money'));
  m.money[0] = 2 * B.droneCost;
  assert.equal(orderLoad(m, 0, c.id).ok, true);
  assert.deepEqual(orderLoad(m, 0, c.id), no('loaded'), 'one at a time');
  near(m.money[0], B.droneCost, 1e-6, 'a refusal costs nothing');
  c.load = 0; c.hp = 0;
  assert.deepEqual(orderLoad(m, 0, c.id), no('invalid'));
  c.hp = 100; m.result = { winner: 0 };
  assert.deepEqual(orderLoad(m, 0, c.id), no('ended'));
});

test('a truck that is destroyed while it loads: the money is gone, and no big explosion', () => {
  const { m, c } = setup();
  empty(m, c);
  orderLoad(m, 0, c.id);
  run(m, 5);
  assert.equal(kill(m, c).some((e) => e.type === 'bombBlast'), false);
  near(m.money[0], 5, 1e-6);
});

test('the wire: an enemy beside a truck that buys and loads gets the same bytes as beside one that does not, until the drone is aboard', () => {
  const bytes = (buys) => {
    const { m, c, add } = setup();
    empty(m, c, 2);
    add(1)(['airdefence', -20, 0]);
    const memory = createFogMemory(1), out = [];
    orderMove(m, 0, [c.id], X + 12, Z);
    if (buys) assert.equal(orderLoad(m, 0, c.id).ok, true);
    for (let i = 0; i < (B.loadTime - 0.5) / SIM_DT; i++) { stepMatch(m); memory.update(m); const ev = m.events.splice(0); if (i % 30 === 0) out.push(JSON.stringify(encodeSnap(m, ev, 0, 1, memory)), JSON.stringify(encodeFull(m, 1, null, null, memory))); }
    return { out, m, c };
  };
  const a = bytes(true), b = bytes(false);
  assert.deepEqual(a.out, b.out);
  run(a.m, 1);
  assert.equal(decodeFull(wire(encodeFull(a.m, 1))).tanks.find((t) => t.id === a.c.id).aboard, 1, 'then its look shows it');
});

test('a loaded truck that is destroyed explodes, on its own side too; a chain goes one a step, the lowest id first; an empty one does not', () => {
  const { m, c, mine, foes } = setup({ own: [['bomber', 0, 9], ['bomber', 0, -9]], enemy: [['light', 9, 0]] });
  mine[0].hp = 20; mine[1].hp = 20;
  c.hp = 1; foes[0].reload = 0;
  const steps = [];
  for (let i = 0; i < 90; i++) { stepMatch(m); steps.push(m.events.filter((e) => e.type === 'bombBlast').map((e) => Math.round(e.z - Z))); m.events.length = 0; }
  assert.deepEqual(steps.filter((s) => s.length), [[0], [9], [-9]]);
  assert.ok(foes[0].hp <= 0 || foes[0].hp < RULES.light.hp);
  const two = setup();
  two.c.aboard = 0;
  assert.equal(kill(two.m, two.c).some((e) => e.type === 'bombBlast'), false);
});

test('shot down: three hits; it falls on in its direction for fallTime s and explodes with full force on whoever is there', () => {
  const { m, mine, add } = setup({ own: [['heavy', 40, 0]] });
  eye(add, 80, 30);
  orderLaunch(m, 0, { x: X + 80, z: Z });
  run(m, 3);
  const d = m.drones[0];
  hitDrone(m, d, 0); hitDrone(m, d, 0);
  assert.equal(d.phase, 'fly');
  hitDrone(m, d, 0);
  assert.equal(d.phase, 'fall');
  const at = d.x, ev = [];
  near(until(m, () => !m.drones.length, 3, ev), B.fallTime, 0.1);
  near(ev.find((e) => e.type === 'bombBlast').x, at + B.flySpeed * B.fallTime, 0.5);
  assert.ok(mine[0].hp < RULES.heavy.hp - 200, 'its own Bison stood there');
});

test('a Hare hits it once a burst, a Gecko once a beam and two may share it, a Mantis twice a rocket', () => {
  const time = (enemy, prep = () => {}) => {
    const { m, foes, add } = setup({ enemy });
    eye(add, 90, 30);
    prep(foes);
    orderLaunch(m, 0, { x: X + 90, z: Z });
    const ev = [], s = until(m, () => m.drones.length === 0 && ev.some((e) => e.type === 'droneLaunch'), 12, ev);
    return { s, hits: ev.filter((e) => e.type === 'droneHit').length, down: ev.some((e) => e.type === 'droneDown'), rockets: ev.filter((e) => e.type === 'intercept').length };
  };
  const one = time([['laser', 45, 10]]), two = time([['laser', 45, 10], ['laser', 45, -10]]);
  assert.ok(two.down && two.s < one.s, JSON.stringify([one, two]));
  assert.equal(two.hits, B.hits - 1);
  const mantis = time([['airdefence', 60, 30]], ([a]) => { a.deploy = 2; a.unfold = 1; a.rockets = 4; });
  assert.ok(mantis.rockets >= 2, JSON.stringify(mantis));
  const none = time([]);
  assert.equal(none.hits, 0);
});

test('a beam that goes up at the drone passes over a unit that stands in the line below it (#373)', () => {
  const { m, foes, add } = setup({ enemy: [['laser', 45, -15]] });
  eye(add, 90, 30);
  orderLaunch(m, 0, { x: X + 90, z: Z });
  until(m, () => m.drones[0] && foes[0].beam);
  const d = m.drones[0], g = foes[0];
  assert.equal(g.beam.target, d.id);
  const block = add(0)(['airdefence', (g.x + d.x) / 2 - X, (g.z + d.z) / 2 - Z]);
  run(m, 0.5);
  assert.equal(g.beam.target, d.id);
  assert.equal(block.hp, RULES.airdefence.hp);
});

test('a second Mantis rocket goes when the first misses, and none more than it needs while they fly', () => {
  const { m, foes, add } = setup({ enemy: [['airdefence', 60, 30]] });
  Object.assign(foes[0], { deploy: 2, unfold: 1, rockets: 4 });
  eye(add, 90, 30);
  m.rng = () => 0.999; // every rocket misses
  orderLaunch(m, 0, { x: X + 90, z: Z });
  const ev = [];
  let most = 0;
  until(m, () => { most = Math.max(most, m.drones[0]?.inbound ?? 0); return m.time > 1 && !m.drones.length; }, 12, ev);
  assert.ok(ev.filter((e) => e.type === 'intercept').length >= 3);
  assert.ok(most <= Math.ceil(B.hits / B.mantisHits), String(most));
  assert.equal(ev.some((e) => e.type === 'droneHit'), false);
});

test('the enemy is shown it where it sees the ground, always in its last 6 s, never by that warning in its first 20 m', () => {
  const { m, add } = setup();
  eye(add, 90, 30);
  orderLaunch(m, 0, { x: X + 90, z: Z });
  run(m, 1);
  const d = m.drones[0];
  assert.equal(shownTo(m, 1, d), false);
  assert.equal(shownTo(m, 0, d) && shownTo(m, null, d), true);
  until(m, () => d.t0 + d.flight - m.time < B.warnTime - 0.05);
  assert.equal(shownTo(m, 1, d), true);
  const short = setup();
  eye(short.add, NEAR, 30);
  orderLaunch(short.m, 0, { x: X + NEAR, z: Z });
  run(short.m, 1.8);
  assert.equal(shownTo(short.m, 1, short.m.drones[0]), false, 'under 20 m flown');
  run(short.m, 0.4);
  assert.equal(shownTo(short.m, 1, short.m.drones[0]), true);
});

test('events: nothing of the truck reaches the enemy', () => {
  const { m, c, add } = setup();
  eye(add, NEAR);
  orderLaunch(m, 0, { x: X + NEAR, z: Z });
  const told = [];
  for (let i = 0; i < (NEAR / B.flySpeed + 2) / SIM_DT; i++) {
    stepMatch(m);
    for (const e of m.events) if (eventVisibleTo(m, 1, e)) told.push(maskEvent(m, 1, e));
    m.events.length = 0;
  }
  assert.ok(told.some((e) => e.type === 'bombBlast'), 'it was shown the drone: it sees the explosion');
  assert.equal(told.some((e) => e.type === 'droneLaunch'), false);
  for (const e of told) assert.ok(!Object.values(e).includes(c.id), JSON.stringify(e));
});

const wire = (msg) => JSON.parse(JSON.stringify(msg));

test('who did it: the own side is told of its truck that is gone (its explosion, its drone in flight), the enemy never', () => {
  const told = (ev, m, side, id) => { const e = ev.find((k) => k.type === 'destroyed' && k.id === id); return wire(encodeSnap(m, [e], 0, side)).events.find((k) => k.type === 'destroyed'); };
  // A loaded truck shot to pieces takes a unit of each side with it.
  const { m, c, mine, foes } = setup({ own: [['light', -7, 6]], enemy: [['light', -7, -6]] });
  // (An own Mantis looks on from outside the blast.)
  m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'airdefence', x: X - 30, z: Z, heading: 0 }));
  mine[0].hp = foes[0].hp = 20;
  const ev = kill(m, c);
  for (const t of [mine[0], foes[0]]) {
    assert.equal(ev.find((e) => e.type === 'destroyed' && e.id === t.id).by, c.id);
    assert.equal(told(ev, m, 0, t.id).by, c.id, `its own side, of the ${t.side ? 'enemy' : 'own'} unit`);
    const foe = told(ev, m, 1, t.id);
    if (foe) assert.equal(JSON.stringify(foe).includes(String(c.id)), false);
  }
  // A drone whose truck died in flight.
  const s = setup({ enemy: [['light', NEAR, 0]] });
  s.foes[0].hp = 5;
  eye(s.add, NEAR);
  orderLaunch(s.m, 0, { x: X + NEAR, z: Z });
  const out = [];
  until(s.m, () => s.m.drones.length > 0, 5, out);
  s.m.tanks.splice(s.m.tanks.indexOf(s.c), 1);
  until(s.m, () => !s.m.drones.length, 12, out);
  run(s.m, 0.1, out);
  assert.equal(told(out, s.m, 0, s.foes[0].id).by, s.c.id);
  const foe = told(out, s.m, 1, s.foes[0].id);
  assert.equal('by' in foe, false);
  assert.deepEqual(Object.keys(foe).sort(), ['heading', 'id', 'kind', 'side', 'type', 'x', 'z']);
});

test('who did it: a building its blast brings down, the truck gone', () => {
  const { m, c, add } = setup({ hq: true });
  eye(add, NEAR);
  const hq = hqOf(m, 1);
  hq.hp = 1; c.x = hq.x; c.z = hq.z + NEAR + 10;
  add(0)(['airdefence', hq.x - X, hq.z + 40 - Z]);
  m.drones ??= [];
  assert.equal(orderLaunch(m, 0, { x: hq.x, z: hq.z }).ok, true);
  const out = [];
  until(m, () => m.drones.length > 0, 5, out);
  m.tanks.splice(m.tanks.indexOf(c), 1);
  until(m, () => hq.ruin, 14, out);
  const e = out.find((k) => k.type === 'destroyed' && k.id === hq.id), live = { ...m, result: null };
  assert.equal(maskEvent(live, 0, e).by, c.id);
  assert.equal('by' in maskEvent(live, 1, e), false);
});

test('a rocket that lands after the drone left a side\'s sight tells that side nothing of where it is; its own side hears all', () => {
  for (const [hits, type] of [[B.hits, 'droneHit'], [1, 'droneDown']]) {
    const { m, add } = setup();
    eye(add, 90, 30);
    orderLaunch(m, 0, { x: X + 90, z: Z });
    run(m, 1);
    const d = m.drones[0];
    d.hits = hits;
    assert.equal(shownTo(m, 1, d), false);
    m.events.length = 0;
    hitDrone(m, d, 9999, type === 'droneHit' ? 1 : B.mantisHits);
    const e = m.events.find((k) => k.type === type);
    assert.equal(eventVisibleTo(m, 1, e), false, type);
    assert.equal(eventVisibleTo(m, 0, e) && eventVisibleTo(m, null, e), true);
    assert.equal(JSON.stringify(wire(encodeSnap(m, [e], 0, 1)).events), '[]');
    // And one it is shown.
    const s = setup({ enemy: [['heavy', 40, 20]] });
    eye(s.add, 90, 30);
    orderLaunch(s.m, 0, { x: X + 90, z: Z });
    until(s.m, () => s.m.drones.length && shownTo(s.m, 1, s.m.drones[0]), 8);
    s.m.drones[0].hits = hits; s.m.events.length = 0;
    hitDrone(s.m, s.m.drones[0], 9999, type === 'droneHit' ? 1 : B.mantisHits);
    assert.equal(eventVisibleTo(s.m, 1, s.m.events.find((k) => k.type === type)), true);
  }
});

test('the wire: a side that is shown the drone gets the hits it can still take, 0 while it falls; also after a reconnect', () => {
  const { m, add } = setup({ enemy: [['heavy', 70, 15]] });
  eye(add, 90, 30);
  orderLaunch(m, 0, { x: X + 90, z: Z });
  until(m, () => m.drones.length && shownTo(m, 1, m.drones[0]), 8);
  const d = m.drones[0], seen = (side) => decodeFull(wire(encodeFull(m, side))).drones[0];
  assert.deepEqual([seen(0).hits, seen(1).hits], [B.hits, B.hits]);
  hitDrone(m, d, 9999, 1);
  assert.deepEqual([seen(0).hits, seen(1).hits, seen(1).aim], [B.hits - 1, B.hits - 1, null]);
  assert.deepEqual(seen(0).aim, { x: X + 90, z: Z });
  hitDrone(m, d, 9999, B.hits);
  assert.equal(d.phase, 'fall');
  assert.deepEqual([seen(0).hits, seen(1).hits], [0, 0]);
  assert.ok(d.to.x < X + 89, 'it comes down short of the target');
  assert.deepEqual(seen(0).aim, { x: X + 90, z: Z }, 'the mark stays where it was sent');
  const view = createOnlineView();
  view.applyFull(wire(encodeFull(m, 1)), 1);
  assert.equal(view.frame(1.2).drones[0].hits, 0);
});

test('the wire: the enemy gets the drone only as shown to it, and its bytes never name the truck, its place, the target or the route', () => {
  const { m, c, foes, add } = setup({ enemy: [['heavy', 80, 0], ['heavy', 85, -24]] });
  eye(add, 80, 30);
  const memory = createFogMemory(1);
  assert.equal(orderLaunch(m, 0, { x: X + 80, z: Z, bend: { x: X + 40, z: Z - 20 } }).ok, true);
  const p = m.tanks[0].launch, texts = [];
  let first = null, hits = 0;
  for (let i = 0; i < 11 / SIM_DT; i++) {
    stepMatch(m); memory.update(m);
    const events = m.events.splice(0), snap = wire(encodeSnap(m, events, 0, 1, memory)), full = wire(encodeFull(m, 1, null, null, memory));
    hits += snap.events.filter((e) => e.type === 'hit').length;
    for (const msg of [snap, full]) {
      assert.equal(msg.tanks.some((t) => t[0] === c.id), false, 'the truck');
      assert.equal((msg.ghosts ?? []).some((t) => t[0] === c.id), false);
      assert.deepEqual(Object.keys(msg.routes ?? {}).map(Number).filter((id) => !foes.some((f) => f.id === id)), []);
      for (const d of msg.drones ?? []) { first ??= [d[2], d[4]]; assert.equal(d.length, 9, 'its kind and its hits, no target'); }
    }
    for (const e of snap.events) texts.push(e);
  }
  assert.ok(first && Math.hypot(first[0] - X, first[1] - Z) >= B.hideRun - 1, `first shown at ${first}`);
  assert.ok(hits > 0, 'the Bison was hit');
  assert.ok(p.x === X + 80);
  const scan = (v, path) => {
    if (typeof v === 'number') assert.notEqual(v, c.id, `the truck's id at ${path}`);
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) scan(v[k], `${path}.${k}`);
  };
  for (const e of texts) { scan(e, e.type); assert.ok(!(Math.abs((e.x ?? 1e9) - X) < 5 && Math.abs((e.z ?? 1e9) - Z) < 5), `an event at the truck: ${JSON.stringify(e)}`); }
});

test('the wire: the own side sees all of it after a reconnect: rail, drone aboard, the waiting launch, the loading, the target of its drone', () => {
  const { m, c, add } = setup({ down: true });
  eye(add, NEAR);
  orderLaunch(m, 0, { x: X + NEAR, z: Z, bend: { x: X + 30, z: Z + 15 } });
  run(m, 1);
  let full = decodeFull(wire(encodeFull(m, 0)));
  const t = () => full.tanks.find((k) => k.id === c.id);
  assert.deepEqual([t().aboard, t().deploy], [1, 1]);
  assert.deepEqual(full.routes[c.id].launch, { x: X + NEAR, z: Z, bend: { x: X + 30, z: Z + 15 } });
  run(m, 3);
  full = decodeFull(wire(encodeFull(m, 0)));
  assert.equal(t().aboard, 0);
  assert.deepEqual([full.drones[0].kind, full.drones[0].aim, full.routes[c.id].launch, full.routes[c.id].load], ['bomber', { x: X + NEAR, z: Z }, null, 0]);
  c.load = 4;
  const sent = (load) => { c.load = load; return encodeFull(m, 0).routes[c.id].load; };
  assert.deepEqual([4, 3.98, 3.01, 0.02, 0].map(sent), [4, 4, 4, 1, 0], 'whole seconds: not a new route with every snap');
  c.load = 4;
  // An enemy beside the truck sees it empty, and not that it loads.
  add(1)(['airdefence', -15, 0]);
  const foe = decodeSnap(wire(encodeSnap(m, [], 0, 1)));
  assert.equal(foe.tanks.find((k) => k.id === c.id).aboard, 0);
  assert.equal(JSON.stringify(foe).includes('load'), false);
});

test('fog memory: a truck out of sight stays loaded or empty as last seen', () => {
  const { m, c, add } = setup();
  const scout = add(1)(['airdefence', -20, 0]), memory = createFogMemory(1);
  run(m, 0.1); memory.update(m);
  scout.x -= 80;
  c.aboard = 0;
  for (let i = 0; i < 30; i++) { stepMatch(m); memory.update(m); }
  const g = decodeFull(wire(encodeFull(m, 1, null, null, memory))).ghosts.find((k) => k.id === c.id);
  assert.equal(g?.aboard, 1);
});

test('the wire: the orders launch and load, checked', () => {
  const p = (o) => parseClientMessage(JSON.stringify(o));
  assert.deepEqual(p({ type: 'launch', x: 1, z: 2, bend: { x: 3, z: 4, q: 1 }, ids: [5] }), { type: 'launch', x: 1, z: 2, bend: { x: 3, z: 4 }, ids: [5] });
  assert.deepEqual(p({ type: 'launch', target: 7 }), { type: 'launch', target: 7 });
  assert.deepEqual(p({ type: 'load', id: 7 }), { type: 'load', id: 7 });
  for (const bad of [{ type: 'launch' }, { type: 'launch', x: 1, z: 'a' }, { type: 'launch', x: 1, z: 2, bend: { x: 1 } }, { type: 'launch', x: 1, z: 2, bend: 3 }, { type: 'launch', target: 1.5 }, { type: 'load' }, { type: 'load', id: '3' }]) assert.equal(p(bad), null, JSON.stringify(bad));
});

test('the match sleeps with a Condor whose rail is up, and is awake while anything of it still changes', () => {
  const { m, c, add } = setup();
  eye(add, NEAR).deploy = 2;
  run(m, 5);
  assert.equal(matchBusy(m), false);
  orderLaunch(m, 0, { x: X + NEAR, z: Z });
  assert.equal(matchBusy(m), true);
  run(m, 1);
  assert.equal(matchBusy(m), true, 'a drone in the air');
  run(m, 9);
  assert.equal(matchBusy(m), false);
  assert.equal(c.deploy, 0);
});

test('the price of a drone is a money path of the published rules', () => {
  assert.equal(isMoneyPath('bomber.droneCost'), true);
  assert.equal(isMoneyPath('bomber.bombDamage'), false);
});

test('deterministic', () => {
  const once = () => {
    const { m, add } = setup({ seed: 5, enemy: [['buggy', 40, 5], ['airdefence', 60, 20]] });
    eye(add, 85);
    orderLaunch(m, 0, { x: X + 85, z: Z, bend: { x: X + 40, z: Z - 20 } });
    return JSON.stringify(run(m, 14)) + JSON.stringify(m.tanks.map((t) => [t.x, t.z, t.hp]));
  };
  assert.equal(once(), once());
});
