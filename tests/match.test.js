import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid, regionAt, speedAt } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { fixtureLevel, richLevel } from './helpers/level_fixture.js';

// ---------------------------------------------------------------------------
// Helpers

/** The default fixture: open grass, bay base at (90.4, 141), massif base at (389.6, 141). */
const flatLevel = fixtureLevel();

/** Hills, mud, rock, trees and a sea channel at x = 260 with one bridge, 14 m wide, at z = 100. */
const bridgeLevel = richLevel();
const BRIDGE = { x: 260, z: 100 };

const radius = (t) => RULES[t.kind].bodyRadius;

/** The base of a side: the bay base for side 0, the massif base for side 1. */
function baseOf(level, side) {
  return level.bases.find((b) => b.kind === (side === 0 ? 'bay' : 'massif')) ?? level.bases[side];
}

/** A sandbox match on `level` with the tanks `specs` ({side, kind, x, z, heading?}) in place of the starting ones. */
function matchWith(level, specs) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  return m;
}

/** Every pair of live tanks is at least the sum of their body radii apart. */
function assertApart(m, where = '') {
  const live = m.tanks.filter((t) => t.hp > 0);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j], d = Math.hypot(a.x - b.x, a.z - b.z);
    assert.ok(d >= radius(a) + radius(b) - 1e-9, `${where}: tanks ${a.id} and ${b.id} ${d.toFixed(3)} m apart`);
  }
}

function run(m, seconds) {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) stepMatch(m);
}

// ---------------------------------------------------------------------------
// Start

test('duel start places 3 light + 2 heavy per side on drivable ground near their base', () => {
  for (const level of [flatLevel, bridgeLevel]) {
    const nav = buildNavGrid(level);
    const m = createMatch(level, nav, { mode: 'duel', seed: 3 });
    assert.equal(m.level, level); assert.equal(m.nav, nav); assert.equal(m.mode, 'duel'); assert.equal(m.time, 0);
    assert.deepEqual(m.wrecks, []); assert.deepEqual(m.shells, []); assert.deepEqual(m.craters, []);
    assert.deepEqual(m.capture, { owner: null, progress: 0 }); assert.equal(m.result, null);
    assert.deepEqual(m.events, []); assert.equal(typeof m.rng, 'function'); assert.equal(m.tracks.count, 0);
    assert.equal(m.tanks.length, 10);
    const ids = new Set(m.tanks.map((t) => t.id));
    assert.equal(ids.size, 10);
    assert.ok(m.tanks.every((t) => t.id < m.nextId));
    const centre = { x: (level.bases[0].x + level.bases[1].x) / 2, z: (level.bases[0].z + level.bases[1].z) / 2 };
    for (const side of [0, 1]) {
      const base = baseOf(level, side), mine = m.tanks.filter((t) => t.side === side);
      assert.equal(mine.filter((t) => t.kind === 'light').length, RULES.duelStart.light);
      assert.equal(mine.filter((t) => t.kind === 'heavy').length, RULES.duelStart.heavy);
      for (const t of mine) {
        const where = `${level.name} side ${side} tank ${t.id} at (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`;
        assert.ok(speedAt(nav, t.x, t.z) > 0, `${where}: not drivable`);
        assert.equal(regionAt(nav, t.x, t.z), regionAt(nav, base.x, base.z), `${where}: not in the base's region`);
        assert.ok(Math.hypot(t.x - base.x, t.z - base.z) <= 30, `${where}: too far from its base`);
        assert.ok((t.x - base.x) * (centre.x - base.x) + (t.z - base.z) * (centre.z - base.z) > 0, `${where}: not in front of its base`);
        const face = Math.atan2(centre.z - t.z, centre.x - t.x);
        assert.ok(Math.abs(Math.atan2(Math.sin(t.heading - face), Math.cos(t.heading - face))) < 1e-9, `${where}: not facing the centre`);
        assert.equal(t.turret, t.heading);
        assert.equal(t.hp, RULES[t.kind].hp); assert.equal(t.speed, 0); assert.equal(t.path, null);
      }
    }
    assertApart(m, level.name);
    const sandbox = createMatch(level, nav, { mode: 'sandbox', seed: 3 });
    assert.equal(sandbox.mode, 'sandbox');
    assert.deepEqual(sandbox.tanks, m.tanks);
  }
});

// ---------------------------------------------------------------------------
// Avoidance

test('tanks never overlap', () => {
  // Eight tanks from four sides, light and heavy, both sides, all ordered to one point:
  // once each on its own (eight orders to the same point) and once as one group of side 0.
  const P = { x: 240, z: 141 };
  const at = [[200, 136], [200, 146], [280, 136], [280, 146], [235, 181], [245, 181], [235, 101], [245, 101]];
  for (const grouped of [false, true]) {
    const m = matchWith(flatLevel, at.map(([x, z], i) => ({ side: grouped ? 0 : i % 2, kind: i % 3 ? 'light' : 'heavy', x, z })));
    assertApart(m, 'start');
    if (grouped) assert.equal(orderMove(m, 0, m.tanks.map((t) => t.id), P.x, P.z).ok, true);
    else for (const t of m.tanks) assert.deepEqual(orderMove(m, t.side, [t.id], P.x, P.z), { ok: true, dests: { [t.id]: P } });
    for (let i = 0; i < 60 * 30; i++) {
      stepMatch(m);
      assertApart(m, `${grouped ? 'group' : 'single orders'}, step ${i}`);
    }
    for (const t of m.tanks) {
      const d = Math.hypot(t.x - P.x, t.z - P.z);
      assert.ok(t.path === null && t.speed === 0, `${grouped ? 'group' : 'single orders'}: tank ${t.id} still driving, ${d.toFixed(1)} m out`);
      assert.ok(d <= 20, `${grouped ? 'group' : 'single orders'}: tank ${t.id} stopped ${d.toFixed(1)} m from the point`);
    }
  }
});

test('group slots are distinct', () => {
  const home = baseOf(flatLevel, 0);
  // In the open, and next to the deep pocket of sea 45 m south of the bay base.
  for (const P of [{ x: 240, z: 141 }, { x: home.x, z: home.z - 27 }]) {
    const m = matchWith(flatLevel, Array.from({ length: 8 }, (_, i) => ({ side: 0, kind: i % 2 ? 'light' : 'heavy', x: 150 + (i % 4) * 7, z: 130 + Math.floor(i / 4) * 7 })));
    const r = orderMove(m, 0, m.tanks.map((t) => t.id), P.x, P.z);
    assert.equal(r.ok, true);
    const dests = Object.values(r.dests);
    assert.equal(dests.length, 8);
    const region = regionAt(m.nav, m.tanks[0].x, m.tanks[0].z);
    for (let i = 0; i < dests.length; i++) {
      assert.ok(speedAt(m.nav, dests[i].x, dests[i].z) > 0, 'slot on drivable ground');
      assert.equal(regionAt(m.nav, dests[i].x, dests[i].z), region, 'slot in the tanks\' region');
      assert.ok(Math.hypot(dests[i].x - P.x, dests[i].z - P.z) <= 25, 'slot near the point');
      let nearest = Infinity;
      for (let j = 0; j < dests.length; j++) {
        if (j === i) continue;
        const d = Math.hypot(dests[i].x - dests[j].x, dests[i].z - dests[j].z);
        assert.ok(d >= 6, `slots ${i} and ${j} ${d.toFixed(2)} m apart`);
        nearest = Math.min(nearest, d);
      }
      assert.ok(nearest <= 9, `slot ${i}: nearest other slot ${nearest.toFixed(1)} m away (about 7 m)`);
    }
    for (const t of m.tanks) assert.deepEqual(t.dest, r.dests[t.id]);
  }
});

test('choke point does not deadlock', () => {
  // Eight tanks in a block west of a bridge, ordered as one group to a point east of it:
  // over richLevel's bridge (14 m wide, two abreast) and over a bridge only 4 m wide on the
  // drivable grid, where they must cross single file.
  const narrowLevel = fixtureLevel({ channel: { x: 240, bridge: { z: 141, width: 6 } } });
  const cases = [
    { name: 'richLevel bridge', level: bridgeLevel, x0: 190, z0: 108.5, chokeX: BRIDGE.x, dest: { x: BRIDGE.x + 58, z: BRIDGE.z + 4 } },
    { name: 'single-file bridge', level: narrowLevel, x0: 170, z0: 141, chokeX: 240, dest: { x: 310, z: 141 } },
  ];
  for (const c of cases) {
    const at = [];
    for (let i = 0; i < 8; i++) at.push({ side: 0, kind: i % 2 ? 'light' : 'heavy', x: c.x0 + (i % 4) * 7, z: c.z0 + Math.floor(i / 4) * 7 });
    const m = matchWith(c.level, at);
    for (const t of m.tanks) assert.ok(speedAt(m.nav, t.x, t.z) > 0);
    assertApart(m, `${c.name}: start`);
    if (c.level === narrowLevel) {
      let wide = 0;
      for (let z = 120; z <= 160; z += 0.5) if (speedAt(m.nav, c.chokeX, z) > 0) wide += 0.5;
      assert.ok(wide <= 5, `${c.name}: ${wide} m drivable across`); // two tanks (3.4 m and more each) cannot pass
    }
    const r = orderMove(m, 0, m.tanks.map((t) => t.id), c.dest.x, c.dest.z);
    assert.equal(r.ok, true);
    assert.equal(Object.keys(r.dests).length, 8);
    const still = new Map(m.tanks.map((t) => [t.id, 0])), longest = new Map(m.tanks.map((t) => [t.id, 0]));
    let crossed = 0;
    for (let i = 0; i < 120 * 30; i++) {
      const west = m.tanks.filter((t) => t.x < c.chokeX).length;
      stepMatch(m);
      crossed += west - m.tanks.filter((t) => t.x < c.chokeX).length;
      assertApart(m, `${c.name}: step ${i}`);
      for (const t of m.tanks) {
        assert.ok(speedAt(m.nav, t.x, t.z) > 0, `${c.name}: tank ${t.id} off drivable ground`);
        const n = t.speed === 0 && t.path ? still.get(t.id) + 1 : 0;
        still.set(t.id, n); longest.set(t.id, Math.max(longest.get(t.id), n));
      }
    }
    assert.equal(crossed, 8, `${c.name}: every tank crossed the bridge`);
    for (const t of m.tanks) {
      const dest = r.dests[t.id], d = Math.hypot(t.x - dest.x, t.z - dest.z);
      const arrived = t.path === null && d < 0.3;
      assert.ok(arrived || d <= 25, `${c.name}: tank ${t.id} ${d.toFixed(1)} m from its slot`);
      assert.ok(longest.get(t.id) <= 10 * 30, `${c.name}: tank ${t.id} stood with a path for ${(longest.get(t.id) * SIM_DT).toFixed(1)} s`);
    }
    console.log(`# choke, ${c.name}: ${m.tanks.filter((t) => Math.hypot(t.x - r.dests[t.id].x, t.z - r.dests[t.id].z) < 0.3).length} of 8 on their slots; longest stand with a path ${(Math.max(...longest.values()) * SIM_DT).toFixed(1)} s`);
  }
});

test('two groups crossing the bridge in opposite directions: no overlap, no endless wait, most arrive', () => {
  // Eight tanks each way. Head on, tanks keep to one side, so the streams mostly form two
  // lanes; a tank squeezed in the middle gives up its order after 8 s rather than wait.
  const at = [];
  for (let i = 0; i < 8; i++) at.push({ side: 0, kind: i % 2 ? 'light' : 'heavy', x: 190 + (i % 4) * 7, z: 108.5 + Math.floor(i / 4) * 7 });
  for (let i = 0; i < 8; i++) at.push({ side: 1, kind: i % 2 ? 'light' : 'heavy', x: 330 - (i % 4) * 7, z: 96.5 + Math.floor(i / 4) * 7 });
  const m = matchWith(bridgeLevel, at);
  assertApart(m, 'start');
  const ids = (side) => m.tanks.filter((t) => t.side === side).map((t) => t.id);
  const east = orderMove(m, 0, ids(0), BRIDGE.x + 58, BRIDGE.z + 4), west = orderMove(m, 1, ids(1), BRIDGE.x - 60, BRIDGE.z + 12);
  assert.equal(east.ok && west.ok, true);
  const still = new Map();
  for (let i = 0; i < 120 * 30; i++) {
    stepMatch(m);
    assertApart(m, `step ${i}`);
    for (const t of m.tanks) {
      assert.ok(speedAt(m.nav, t.x, t.z) > 0, `tank ${t.id} off drivable ground`);
      const n = t.speed === 0 && t.path ? (still.get(t.id) ?? 0) + 1 : 0;
      still.set(t.id, n);
      assert.ok(n <= 10 * 30, `tank ${t.id} stands with a path for over 10 s`);
    }
  }
  assert.ok(m.tanks.every((t) => t.path === null), 'every tank has stopped');
  const dests = { ...east.dests, ...west.dests };
  const arrived = m.tanks.filter((t) => Math.hypot(t.x - dests[t.id].x, t.z - dests[t.id].z) < 0.3).length;
  assert.ok(arrived >= 12, `${arrived} of 16 arrived`);
  console.log(`# opposing groups on the bridge: ${arrived} of 16 arrived`);
});

test('an idle friendly tank in the way does not stop a moving one', () => {
  const m = matchWith(flatLevel, [
    { side: 0, kind: 'heavy', x: 240, z: 141 }, // idle, right on the mover's line
    { side: 0, kind: 'light', x: 210, z: 141 },
  ]);
  const [idle, mover] = m.tanks, goal = { x: 270, z: 141 };
  assert.equal(orderMove(m, 0, [mover.id], goal.x, goal.z).ok, true);
  for (let i = 0; i < 30 * 30 && mover.path; i++) { stepMatch(m); assertApart(m, `step ${i}`); }
  assert.equal(mover.path, null);
  assert.ok(Math.hypot(mover.x - goal.x, mover.z - goal.z) < 0.3, 'the mover arrives');
  assert.equal(idle.path, null);
});

// ---------------------------------------------------------------------------
// Orders and events

test('orders for the other side\'s or unknown ids are ignored', () => {
  const m = createMatch(flatLevel, buildNavGrid(flatLevel), { mode: 'duel', seed: 1 });
  const mine = m.tanks.filter((t) => t.side === 0), theirs = m.tanks.filter((t) => t.side === 1);
  const P = { x: 240, z: 141 };
  assert.equal(orderMove(m, 0, [theirs[0].id], P.x, P.z).ok, false);
  assert.equal(orderMove(m, 0, [9999, -1, '1', null, undefined, 1.5], P.x, P.z).ok, false);
  assert.equal(orderMove(m, 0, [], P.x, P.z).ok, false);
  assert.equal(orderMove(m, 0, 'all', P.x, P.z).ok, false);
  assert.deepEqual(orderMove(m, 0, [mine[0].id], NaN, P.z), { ok: false, reason: 'blocked' });
  assert.deepEqual(orderMove(m, 0, [theirs[0].id], P.x, P.z), { ok: false, reason: 'no tanks' });
  mine[1].hp = 0; // a dead tank takes no orders
  assert.equal(orderMove(m, 0, [mine[1].id], P.x, P.z).ok, false);
  assert.ok(m.tanks.every((t) => t.path === null), 'no tank got a route');
  const r = orderMove(m, 0, [theirs[1].id, mine[0].id, 9999, mine[1].id, mine[0].id], P.x, P.z);
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.dests), [String(mine[0].id)]);
  assert.ok(theirs.every((t) => t.path === null));
  assert.equal(mine[1].path, null);
});

test('drainEvents returns the events and empties the list', () => {
  const m = createMatch(flatLevel, buildNavGrid(flatLevel), { mode: 'sandbox', seed: 1 });
  m.events.push({ type: 'test', n: 1 }, { type: 'test', n: 2 });
  assert.deepEqual(drainEvents(m), [{ type: 'test', n: 1 }, { type: 'test', n: 2 }]);
  assert.deepEqual(m.events, []);
  assert.deepEqual(drainEvents(m), []);
});

test('the same seed and orders give exactly the same match', () => {
  const play = () => {
    const level = bridgeLevel;
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 42 });
    const ids = (side) => m.tanks.filter((t) => t.side === side).map((t) => t.id);
    orderMove(m, 0, ids(0), BRIDGE.x - 30, BRIDGE.z); orderMove(m, 1, ids(1), BRIDGE.x + 30, BRIDGE.z);
    run(m, 15);
    orderMove(m, 0, ids(0).slice(0, 2), BRIDGE.x + 30, BRIDGE.z);
    run(m, 15);
    return m;
  };
  const a = play(), b = play();
  assert.deepEqual(a.tanks, b.tanks);
  assert.equal(a.time, b.time);
  assert.equal(a.tracks.count, b.tracks.count);
  assert.deepEqual(a.tracks.data.subarray(0, a.tracks.count * 4), b.tracks.data.subarray(0, b.tracks.count * 4));
  assert.ok(a.tracks.count > 0, 'every tank stamps into the one track log');
  assert.equal(a.rng(), b.rng());
});
